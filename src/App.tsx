import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Palette, RefreshCw, ShieldOff } from 'lucide-react';
import {
  ActiveRouteMode,
  AndroidPermissionRecord,
  AndroidResourceKey,
  DEFAULT_ENDPOINTS,
  EMPTY_SNAPSHOT,
  EndpointOverrides,
  InboundActivityEntry,
  InboundBridgeConfig,
  InboundBridgeSession,
  InboundCommandEvent,
  InstanceProfile,
  LocalAppearanceState,
  ModelRefreshServiceState,
  NavSection,
  OdysseusTask,
  QueuedMutation,
  RemotePermissionPolicy,
  ServerRelayConfig,
  SyncLogEntry,
  WorkspaceSnapshot,
} from './types/odysseus';
import { loadOwnerSettings, saveOwnerSettings } from './firebase';
import {
  fetchRelayConfig,
  odysseusRequest,
  setOutboundKillswitch,
  syncWorkspaceSnapshot,
} from './services/odysseusClient';
import {
  applyVisualConfigToDocument,
  DEFAULT_VISUAL_CONFIG,
  extractRemoteOdysseusTheme,
} from './services/themeEngine';
import {
  computeNextRefreshIso,
  formatRefreshIntervalLabel,
  INITIAL_MODEL_REFRESH_STATE,
  isDailyRefreshDue,
  rankFreeModels,
  runModelDiscoveryRefresh,
} from './services/modelRefreshService';
import {
  ANDROID_RESOURCES,
  clearGrantedLocalFiles,
  createInitialPermissionRecords,
  detectDeviceEnvironment,
  executeLocalPhoneResource,
  probeAndroidOsPermissions,
  requestAndroidOsPermission,
} from './services/androidPermissions';
import {
  openBridgeEventStream,
  registerInboundBridge,
  respondToInboundCommand,
  rotateInboundPcToken,
  syncBridgeCapabilities,
  triggerServerBridgeKillswitch,
  unregisterInboundBridge,
} from './services/inboundBridgeClient';
import { Sidebar } from './components/Sidebar';
import { MobileBottomNav } from './components/MobileBottomNav';
import { ConnectionModal } from './components/ConnectionModal';
import { InboundApprovalModal } from './components/InboundApprovalModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { OverviewView } from './components/views/OverviewView';
import { ChatView } from './components/views/ChatView';
import { TasksView } from './components/views/TasksView';
import { ModelsView } from './components/views/ModelsView';
import { SkillsMemoryView } from './components/views/SkillsMemoryView';
import { DocumentsNotesView } from './components/views/DocumentsNotesView';
import { DeviceBridgeView } from './components/views/DeviceBridgeView';
import { ConfigApiView, ConfigTabId } from './components/views/ConfigApiView';

const STORAGE_PROFILES_KEY = 'odysseus_remote_profiles_v1';
const STORAGE_ACTIVE_ID_KEY = 'odysseus_remote_active_id_v1';
const STORAGE_SNAPSHOT_KEY = 'odysseus_remote_snapshot_v1';
const STORAGE_QUEUE_KEY = 'odysseus_remote_queue_v1';
const STORAGE_APPEARANCE_KEY = 'odysseus_otf_appearance_v1';
const STORAGE_MODEL_SERVICE_KEY = 'odysseus_otf_model_refresh_v1';
const STORAGE_BRIDGE_CONFIG_KEY = 'odysseus_otf_bridge_config_v1';
const STORAGE_REMOTE_POLICIES_KEY = 'odysseus_otf_remote_policies_v1';
const STORAGE_SETTINGS_UPDATED_KEY = 'odysseus_otf_settings_updated_v1';

const DEFAULT_PROFILES: InstanceProfile[] = [
  {
    id: 'local-pc',
    name: 'My PC (Localhost 7011)',
    baseUrl: 'http://localhost:7011',
    transport: 'direct',
    authMode: 'token',
    useServerDefault: false,
    syncIntervalSec: 30,
    endpoints: { ...DEFAULT_ENDPOINTS },
  },
];

const DEFAULT_APPEARANCE: LocalAppearanceState = {
  mode: 'mirror_pc',
  override: { ...DEFAULT_VISUAL_CONFIG },
};

const SECTION_TITLES: Record<NavSection, string> = {
  overview: 'Overview',
  chat: 'Chat & Agents',
  tasks: 'Tasks & Scheduler',
  models: 'Models & Cookbook',
  skills: 'Skills & Memory',
  documents: 'Documents & Notes',
  bridge: 'Phone Bridge',
  config: 'Config & Appearance',
};

const RESOURCE_TO_LOCAL_ACTION: Record<AndroidResourceKey, string> = {
  geolocation: 'device.location',
  camera: 'device.camera_snapshot',
  microphone: 'device.microphone_sample',
  notifications: 'device.notify',
  clipboard: 'device.clipboard_read',
  storage: 'device.files_list',
  sensors: 'device.sensors',
};

function safeReadStorage<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

interface AppProps {
  ownerEmail?: string;
  onSignOut?: () => Promise<void>;
}

export default function App({ ownerEmail, onSignOut }: AppProps) {
  const deviceEnv = useMemo(() => detectDeviceEnvironment(), []);

  const [profiles, setProfiles] = useState<InstanceProfile[]>(() =>
    safeReadStorage<InstanceProfile[]>(STORAGE_PROFILES_KEY, DEFAULT_PROFILES)
  );
  const [activeProfileId, setActiveProfileId] = useState<string>(() => {
    try {
      return window.localStorage.getItem(STORAGE_ACTIVE_ID_KEY) || DEFAULT_PROFILES[0].id;
    } catch {
      return DEFAULT_PROFILES[0].id;
    }
  });

  // Bearer token stays strictly in React memory — never written to localStorage/sessionStorage
  const [sessionToken, setSessionToken] = useState<string>('');
  const [relayConfig, setRelayConfig] = useState<ServerRelayConfig>({
    hasServerDefault: false,
    defaultOrigin: null,
    hasServerToken: false,
  });

  const [snapshot, setSnapshot] = useState<WorkspaceSnapshot>(() =>
    safeReadStorage<WorkspaceSnapshot>(STORAGE_SNAPSHOT_KEY, EMPTY_SNAPSHOT)
  );
  const [queuedMutations, setQueuedMutations] = useState<QueuedMutation[]>(() =>
    safeReadStorage<QueuedMutation[]>(STORAGE_QUEUE_KEY, [])
  );
  const [syncLogs, setSyncLogs] = useState<SyncLogEntry[]>([]);

  // Local appearance state (mirrors PC Odysseus config by default; local overrides never mutate PC)
  const [appearance, setAppearance] = useState<LocalAppearanceState>(() =>
    safeReadStorage<LocalAppearanceState>(STORAGE_APPEARANCE_KEY, DEFAULT_APPEARANCE)
  );

  // Configurable free-model background refresh service state
  const [modelRefreshState, setModelRefreshState] = useState<ModelRefreshServiceState>(() =>
    safeReadStorage<ModelRefreshServiceState>(
      STORAGE_MODEL_SERVICE_KEY,
      INITIAL_MODEL_REFRESH_STATE
    )
  );

  // Emergency Killswitch state
  const [killswitchActive, setKillswitchActive] = useState<boolean>(false);

  // Inbound Odysseus PC -> Phone Bridge config & live session (secrets kept strictly in memory)
  const [bridgeConfig, setBridgeConfig] = useState<InboundBridgeConfig>(() => {
    const saved = safeReadStorage<Partial<InboundBridgeConfig>>(STORAGE_BRIDGE_CONFIG_KEY, {});
    return {
      enabled: Boolean(saved.enabled),
      deviceName: saved.deviceName || deviceEnv.suggestedDeviceName,
      mcpEnabled: saved.mcpEnabled !== false,
      commandTimeoutSec:
        typeof saved.commandTimeoutSec === 'number' && saved.commandTimeoutSec >= 5
          ? saved.commandTimeoutSec
          : 35,
      defaultPolicyOnGrant: saved.defaultPolicyOnGrant || 'deny',
    };
  });
  const [bridgeSession, setBridgeSession] = useState<InboundBridgeSession | null>(null);
  const [bridgeStreamState, setBridgeStreamState] = useState<
    'offline' | 'connecting' | 'live' | 'error'
  >('offline');
  const [bridgeError, setBridgeError] = useState<string | null>(null);

  // Android OS permissions & per-resource Remote PC policies
  const [androidPermissions, setAndroidPermissions] = useState<
    Record<AndroidResourceKey, AndroidPermissionRecord>
  >(() => {
    const savedPolicies = safeReadStorage<Partial<Record<AndroidResourceKey, RemotePermissionPolicy>>>(
      STORAGE_REMOTE_POLICIES_KEY,
      {}
    );
    return createInitialPermissionRecords(savedPolicies);
  });

  const [pendingInboundApproval, setPendingInboundApproval] = useState<InboundCommandEvent | null>(
    null
  );
  const [inboundActivityLog, setInboundActivityLog] = useState<InboundActivityEntry[]>([]);

  const [connectionState, setConnectionState] = useState<
    'disconnected' | 'connected' | 'syncing' | 'error' | 'sandbox'
  >('disconnected');
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [activeRoute, setActiveRoute] = useState<ActiveRouteMode>('direct_http');

  // Firestore cross-device settings sync state (non-secret preferences only)
  const [cloudSyncStatus, setCloudSyncStatus] = useState<'idle' | 'syncing' | 'synced' | 'error'>(
    'idle'
  );
  const [cloudSyncedAt, setCloudSyncedAt] = useState<string | null>(null);
  const cloudHydratedRef = useRef(false);
  const suppressNextCloudSaveRef = useRef(false);
  const cloudSaveTimerRef = useRef<number | null>(null);
  const activeRouteRef = useRef<ActiveRouteMode>('direct_http');
  activeRouteRef.current = activeRoute;

  const [activeSection, setActiveSection] = useState<NavSection>('overview');
  const [configInitialTab, setConfigInitialTab] = useState<ConfigTabId>('appearance');
  const [preferredChatModel, setPreferredChatModel] = useState<string>('');
  const [preferredChatMode, setPreferredChatMode] = useState<'chat' | 'agent'>('chat');
  const [connectModalOpen, setConnectModalOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toast, setToast] = useState<{ text: string; tone: 'info' | 'error' } | null>(null);

  const modelRefreshRef = useRef(modelRefreshState);
  modelRefreshRef.current = modelRefreshState;
  const connectionStateRef = useRef(connectionState);
  connectionStateRef.current = connectionState;
  const killswitchRef = useRef(killswitchActive);
  killswitchRef.current = killswitchActive;
  const bridgeConfigRef = useRef(bridgeConfig);
  bridgeConfigRef.current = bridgeConfig;
  const bridgeSessionRef = useRef(bridgeSession);
  bridgeSessionRef.current = bridgeSession;
  const androidPermissionsRef = useRef(androidPermissions);
  androidPermissionsRef.current = androidPermissions;
  const activeSectionRef = useRef(activeSection);
  activeSectionRef.current = activeSection;
  const streamCleanupRef = useRef<(() => void) | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);

  const activeProfile =
    profiles.find((p) => p.id === activeProfileId) || profiles[0] || DEFAULT_PROFILES[0];

  // Derive visual config from synced PC Odysseus settings + prefs
  const remoteVisualConfig = useMemo(
    () => extractRemoteOdysseusTheme(snapshot.settings, snapshot.prefs),
    [snapshot.settings, snapshot.prefs]
  );

  const activeVisualConfig = useMemo(() => {
    if (appearance.mode === 'local_override') {
      return appearance.override;
    }
    return remoteVisualConfig || DEFAULT_VISUAL_CONFIG;
  }, [appearance, remoteVisualConfig]);

  // Apply Odysseus CSS variables & dark class to document root
  useEffect(() => {
    applyVisualConfigToDocument(activeVisualConfig);
  }, [activeVisualConfig]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_APPEARANCE_KEY, JSON.stringify(appearance));
    } catch {
      // Ignore
    }
  }, [appearance]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_MODEL_SERVICE_KEY, JSON.stringify(modelRefreshState));
    } catch {
      // Ignore
    }
  }, [modelRefreshState]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_PROFILES_KEY, JSON.stringify(profiles));
      window.localStorage.setItem(STORAGE_ACTIVE_ID_KEY, activeProfileId);
    } catch {
      // Ignore
    }
  }, [profiles, activeProfileId]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_QUEUE_KEY, JSON.stringify(queuedMutations));
    } catch {
      // Ignore
    }
  }, [queuedMutations]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_BRIDGE_CONFIG_KEY, JSON.stringify(bridgeConfig));
    } catch {
      // Ignore
    }
  }, [bridgeConfig]);

  useEffect(() => {
    try {
      const policyMap: Partial<Record<AndroidResourceKey, RemotePermissionPolicy>> = {};
      for (const res of ANDROID_RESOURCES) {
        policyMap[res.key] = androidPermissions[res.key]?.remotePolicy || 'deny';
      }
      window.localStorage.setItem(STORAGE_REMOTE_POLICIES_KEY, JSON.stringify(policyMap));
    } catch {
      // Ignore
    }
  }, [androidPermissions]);

  const showToast = useCallback((text: string, tone: 'info' | 'error' = 'info') => {
    setToast({ text, tone });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 3400);
  }, []);

  const pushSettingsToCloud = useCallback(
    async (opts: { notify?: boolean } = {}) => {
      setCloudSyncStatus('syncing');
      try {
        const savedIso = await saveOwnerSettings({
          activeProfileId,
          profiles,
          appearance,
          modelRefreshPrefs: {
            enabled: modelRefreshState.enabled,
            autoApplyDefaults: modelRefreshState.autoApplyDefaults,
            intervalHours: modelRefreshState.intervalHours,
          },
          bridgePrefs: {
            deviceName: bridgeConfig.deviceName,
            mcpEnabled: bridgeConfig.mcpEnabled,
            commandTimeoutSec: bridgeConfig.commandTimeoutSec,
            defaultPolicyOnGrant: bridgeConfig.defaultPolicyOnGrant,
          },
        });
        if (savedIso) {
          setCloudSyncedAt(savedIso);
          setCloudSyncStatus('synced');
          try {
            window.localStorage.setItem(STORAGE_SETTINGS_UPDATED_KEY, savedIso);
          } catch {
            // Ignore
          }
          if (opts.notify) {
            showToast('Preferences synced to cloud');
          }
        } else {
          setCloudSyncStatus('idle');
        }
      } catch {
        setCloudSyncStatus('error');
        if (opts.notify) {
          showToast('Cloud sync failed — local preferences preserved', 'error');
        }
      }
    },
    [
      activeProfileId,
      profiles,
      appearance,
      modelRefreshState.enabled,
      modelRefreshState.autoApplyDefaults,
      modelRefreshState.intervalHours,
      bridgeConfig.deviceName,
      bridgeConfig.mcpEnabled,
      bridgeConfig.commandTimeoutSec,
      bridgeConfig.defaultPolicyOnGrant,
      showToast,
    ]
  );

  // Hydrate owner's non-secret profiles & settings from Firestore on startup
  useEffect(() => {
    let active = true;
    setCloudSyncStatus('syncing');

    void loadOwnerSettings()
      .then((cloud) => {
        if (!active) return;
        if (!cloud) {
          cloudHydratedRef.current = true;
          setCloudSyncStatus('idle');
          return;
        }

        let localUpdatedMs = 0;
        try {
          const raw = window.localStorage.getItem(STORAGE_SETTINGS_UPDATED_KEY);
          if (raw) localUpdatedMs = Date.parse(raw) || 0;
        } catch {
          // Ignore
        }
        const cloudUpdatedMs = cloud.updatedAtIso ? Date.parse(cloud.updatedAtIso) || 0 : 0;

        if (cloud.profiles.length > 0 && (localUpdatedMs === 0 || cloudUpdatedMs > localUpdatedMs)) {
          suppressNextCloudSaveRef.current = true;
          setProfiles(cloud.profiles);
          if (cloud.profiles.some((p) => p.id === cloud.activeProfileId)) {
            setActiveProfileId(cloud.activeProfileId);
          }
          if (cloud.appearance && cloud.appearance.mode) {
            setAppearance({
              mode: cloud.appearance.mode === 'local_override' ? 'local_override' : 'mirror_pc',
              override: {
                ...DEFAULT_VISUAL_CONFIG,
                ...(cloud.appearance.override || {}),
              },
            });
          }
          if (cloud.modelRefreshPrefs) {
            setModelRefreshState((prev) => ({
              ...prev,
              enabled: Boolean(cloud.modelRefreshPrefs.enabled),
              autoApplyDefaults: Boolean(cloud.modelRefreshPrefs.autoApplyDefaults),
              intervalHours:
                typeof cloud.modelRefreshPrefs.intervalHours === 'number'
                  ? cloud.modelRefreshPrefs.intervalHours
                  : prev.intervalHours,
            }));
          }
          if (cloud.bridgePrefs) {
            setBridgeConfig((prev) => ({
              ...prev,
              deviceName: cloud.bridgePrefs.deviceName || prev.deviceName,
              mcpEnabled:
                typeof cloud.bridgePrefs.mcpEnabled === 'boolean'
                  ? cloud.bridgePrefs.mcpEnabled
                  : prev.mcpEnabled,
              commandTimeoutSec:
                typeof cloud.bridgePrefs.commandTimeoutSec === 'number'
                  ? cloud.bridgePrefs.commandTimeoutSec
                  : prev.commandTimeoutSec,
              defaultPolicyOnGrant:
                cloud.bridgePrefs.defaultPolicyOnGrant || prev.defaultPolicyOnGrant,
            }));
          }
          if (cloud.updatedAtIso) {
            try {
              window.localStorage.setItem(STORAGE_SETTINGS_UPDATED_KEY, cloud.updatedAtIso);
            } catch {
              // Ignore
            }
          }
        }

        setCloudSyncedAt(cloud.updatedAtIso ?? null);
        setCloudSyncStatus('synced');
        cloudHydratedRef.current = true;
      })
      .catch(() => {
        if (!active) return;
        setCloudSyncStatus('error');
        cloudHydratedRef.current = true;
      });

    return () => {
      active = false;
    };
  }, []);

  // Debounced auto-save of non-secret settings to Firestore when modified
  useEffect(() => {
    if (!cloudHydratedRef.current) return;
    if (suppressNextCloudSaveRef.current) {
      suppressNextCloudSaveRef.current = false;
      return;
    }

    try {
      window.localStorage.setItem(STORAGE_SETTINGS_UPDATED_KEY, new Date().toISOString());
    } catch {
      // Ignore
    }

    if (cloudSaveTimerRef.current !== null) {
      window.clearTimeout(cloudSaveTimerRef.current);
    }
    cloudSaveTimerRef.current = window.setTimeout(() => {
      void pushSettingsToCloud({ notify: false });
    }, 1200);

    return () => {
      if (cloudSaveTimerRef.current !== null) {
        window.clearTimeout(cloudSaveTimerRef.current);
        cloudSaveTimerRef.current = null;
      }
    };
  }, [pushSettingsToCloud]);

  const appendLog = useCallback((entry: Omit<SyncLogEntry, 'id' | 'timestamp'>) => {
    setSyncLogs((prev) => [
      {
        ...entry,
        id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
      },
      ...prev.slice(0, 39),
    ]);
  }, []);

  const appendInboundActivity = useCallback(
    (entry: Omit<InboundActivityEntry, 'id' | 'timestamp'>) => {
      setInboundActivityLog((prev) => [
        {
          ...entry,
          id: `inb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: new Date().toISOString(),
        },
        ...prev.slice(0, 39),
      ]);
    },
    []
  );

  // Probe live Android OS permissions on mount and whenever the user returns from Android Settings
  const refreshAndroidOsPermissions = useCallback(async () => {
    const probed = await probeAndroidOsPermissions(androidPermissionsRef.current);
    setAndroidPermissions(probed);
    if (bridgeSessionRef.current && !killswitchRef.current) {
      void syncBridgeCapabilities(bridgeSessionRef.current, bridgeConfigRef.current, probed);
    }
  }, []);

  useEffect(() => {
    void refreshAndroidOsPermissions();
    const onFocus = () => {
      if (document.visibilityState === 'visible') {
        void refreshAndroidOsPermissions();
      }
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [refreshAndroidOsPermissions]);

  // Execute an approved or non-hardware inbound command from Odysseus PC
  const executeInboundCommand = useCallback(
    async (session: InboundBridgeSession, command: InboundCommandEvent) => {
      if (killswitchRef.current) {
        await respondToInboundCommand(session, {
          commandId: command.commandId,
          ok: false,
          status: 503,
          code: 'KILLSWITCH_ENGAGED',
          error: 'Emergency Killswitch is active on device.',
        });
        appendInboundActivity({
          action: command.action,
          requester: command.requester,
          resource: command.requiredResource,
          outcome: 'blocked_killswitch',
          detail: 'Blocked by Emergency Killswitch',
        });
        return;
      }

      if (command.action === 'app.ping') {
        await respondToInboundCommand(session, {
          commandId: command.commandId,
          ok: true,
          status: 200,
          data: {
            app: 'Odysseus On-the-Fly',
            deviceName: bridgeConfigRef.current.deviceName,
            platform: deviceEnv.platform,
            activeSection: activeSectionRef.current,
            pcConnected:
              connectionStateRef.current === 'connected' ||
              connectionStateRef.current === 'sandbox',
            online: navigator.onLine,
            respondedAt: new Date().toISOString(),
          },
        });
        appendInboundActivity({
          action: command.action,
          requester: command.requester,
          resource: null,
          outcome: 'allowed',
          detail: 'Returned live app & device health status',
        });
        return;
      }

      if (command.action === 'app.navigate') {
        const target = String(command.params.section || '');
        const validSections: NavSection[] = [
          'overview',
          'chat',
          'tasks',
          'models',
          'skills',
          'documents',
          'bridge',
          'config',
        ];
        if (!validSections.includes(target as NavSection)) {
          await respondToInboundCommand(session, {
            commandId: command.commandId,
            ok: false,
            status: 400,
            code: 'INVALID_SECTION',
            error: `Invalid section "${target}".`,
          });
          return;
        }
        setActiveSection(target as NavSection);
        showToast(`${command.requester} opened ${SECTION_TITLES[target as NavSection]}`);
        await respondToInboundCommand(session, {
          commandId: command.commandId,
          ok: true,
          status: 200,
          data: { navigatedTo: target },
        });
        appendInboundActivity({
          action: command.action,
          requester: command.requester,
          resource: null,
          outcome: 'allowed',
          detail: `Navigated to ${target}`,
        });
        return;
      }

      if (command.action === 'app.open_chat') {
        const mode = command.params.mode === 'agent' ? 'agent' : 'chat';
        setPreferredChatMode(mode);
        setActiveSection('chat');
        showToast(`${command.requester} handed off to Chat & Agents`);
        await respondToInboundCommand(session, {
          commandId: command.commandId,
          ok: true,
          status: 200,
          data: { opened: 'chat', mode },
        });
        appendInboundActivity({
          action: command.action,
          requester: command.requester,
          resource: null,
          outcome: 'allowed',
          detail: `Opened Chat & Agents (${mode})`,
        });
        return;
      }

      if (command.requiredResource) {
        const currentPerms = androidPermissionsRef.current;
        const perm = currentPerms[command.requiredResource];
        if (!perm || perm.osState !== 'granted') {
          await respondToInboundCommand(session, {
            commandId: command.commandId,
            ok: false,
            status: 403,
            code: 'ANDROID_OS_PERMISSION_REQUIRED',
            error: `Android OS permission for ${command.requiredResource} is not granted.`,
          });
          appendInboundActivity({
            action: command.action,
            requester: command.requester,
            resource: command.requiredResource,
            outcome: 'denied',
            detail: 'Android OS permission not granted',
          });
          return;
        }

        const result = await executeLocalPhoneResource(
          command.requiredResource,
          currentPerms,
          command.action,
          command.params
        );
        await respondToInboundCommand(session, {
          commandId: command.commandId,
          ok: result.ok,
          status: result.ok ? 200 : 403,
          data: result.data,
          error: result.error,
          code: result.code,
        });
        appendInboundActivity({
          action: command.action,
          requester: command.requester,
          resource: command.requiredResource,
          outcome: result.ok ? 'allowed' : 'error',
          detail: result.ok ? `Executed ${command.requiredResource} read` : result.error || 'Failed',
        });
      }
    },
    [appendInboundActivity, deviceEnv.platform, showToast]
  );

  // Inbound SSE event handler with strict Android OS + Remote Policy gating
  const handleIncomingPcCommand = useCallback(
    (command: InboundCommandEvent) => {
      const session = bridgeSessionRef.current;
      if (!session) return;

      if (killswitchRef.current) {
        void respondToInboundCommand(session, {
          commandId: command.commandId,
          ok: false,
          status: 503,
          code: 'KILLSWITCH_ENGAGED',
          error: 'Emergency Killswitch is active.',
        });
        return;
      }

      if (command.requiredResource) {
        const perm = androidPermissionsRef.current[command.requiredResource];
        if (!perm || perm.osState !== 'granted') {
          void respondToInboundCommand(session, {
            commandId: command.commandId,
            ok: false,
            status: 403,
            code: 'ANDROID_OS_PERMISSION_REQUIRED',
            error: `Android permission for ${command.requiredResource} must be granted on the phone first.`,
          });
          appendInboundActivity({
            action: command.action,
            requester: command.requester,
            resource: command.requiredResource,
            outcome: 'denied',
            detail: 'Blocked: Android permission not granted',
          });
          return;
        }
        if (perm.remotePolicy === 'deny') {
          void respondToInboundCommand(session, {
            commandId: command.commandId,
            ok: false,
            status: 403,
            code: 'REMOTE_ACCESS_DENIED_BY_DEVICE',
            error: `Remote PC access to ${command.requiredResource} is set to Deny.`,
          });
          appendInboundActivity({
            action: command.action,
            requester: command.requester,
            resource: command.requiredResource,
            outcome: 'denied',
            detail: 'Blocked by device remote policy (Deny)',
          });
          return;
        }
        if (perm.remotePolicy === 'ask' || command.requiresConfirmation) {
          setPendingInboundApproval(command);
          return;
        }
      }

      void executeInboundCommand(session, command);
    },
    [appendInboundActivity, executeInboundCommand]
  );

  // Manage live inbound bridge registration & authenticated SSE stream lifecycle
  useEffect(() => {
    const clearTimersAndStream = () => {
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (streamCleanupRef.current) {
        streamCleanupRef.current();
        streamCleanupRef.current = null;
      }
    };

    if (killswitchActive || !bridgeConfig.enabled) {
      clearTimersAndStream();
      setBridgeStreamState('offline');
      setBridgeError(null);
      if (bridgeSessionRef.current && !killswitchActive) {
        const old = bridgeSessionRef.current;
        setBridgeSession(null);
        void unregisterInboundBridge(old);
      }
      return;
    }

    let cancelled = false;

    const connectBridge = async () => {
      if (cancelled || killswitchRef.current) return;
      setBridgeStreamState('connecting');
      setBridgeError(null);

      let activeSess = bridgeSessionRef.current;
      if (!activeSess) {
        const reg = await registerInboundBridge(
          bridgeConfigRef.current,
          androidPermissionsRef.current
        );
        if (cancelled || killswitchRef.current) return;
        if (!reg.ok || !reg.session) {
          setBridgeStreamState('error');
          setBridgeError(reg.error || 'Could not start inbound endpoint.');
          reconnectTimerRef.current = window.setTimeout(() => void connectBridge(), 5000);
          return;
        }
        activeSess = reg.session;
        setBridgeSession(activeSess);
      }

      streamCleanupRef.current = openBridgeEventStream(activeSess, {
        onConnected: () => {
          if (cancelled) return;
          setBridgeStreamState('live');
          setBridgeError(null);
        },
        onCommand: (cmd) => {
          if (cancelled) return;
          handleIncomingPcCommand(cmd);
        },
        onDisconnected: (reason) => {
          if (cancelled || killswitchRef.current || !bridgeConfigRef.current.enabled) return;
          setBridgeStreamState('connecting');
          setBridgeError(reason || 'Reconnecting inbound stream…');
          // Clear session if server rejected (401/expired) so it re-registers cleanly
          if (reason?.includes('401')) {
            setBridgeSession(null);
          }
          reconnectTimerRef.current = window.setTimeout(() => void connectBridge(), 3500);
        },
      });
    };

    void connectBridge();

    return () => {
      cancelled = true;
      clearTimersAndStream();
    };
  }, [bridgeConfig.enabled, killswitchActive, handleIncomingPcCommand]);

  // Sync device settings & permissions to the server whenever they change while live
  useEffect(() => {
    if (!bridgeSession || !bridgeConfig.enabled || killswitchActive) return;
    void syncBridgeCapabilities(bridgeSession, bridgeConfig, androidPermissions);
  }, [
    bridgeSession,
    bridgeConfig.deviceName,
    bridgeConfig.mcpEnabled,
    bridgeConfig.commandTimeoutSec,
    bridgeConfig.enabled,
    androidPermissions,
    killswitchActive,
  ]);

  /**
   * Executes the configurable model discovery & free-model ranking task.
   */
  const triggerModelRefresh = useCallback(
    async (
      targetProfile: InstanceProfile = activeProfile,
      tokenOverride?: string,
      opts: { force?: boolean; allowWhenNotYetConnected?: boolean } = {}
    ) => {
      if (killswitchRef.current) {
        if (opts.force) {
          showToast('Emergency Killswitch is active — disarm before refreshing models', 'error');
        }
        return;
      }

      const currentState = modelRefreshRef.current;
      const isRunning =
        opts.allowWhenNotYetConnected ||
        connectionStateRef.current === 'connected' ||
        connectionStateRef.current === 'sandbox';

      if (!isRunning) {
        setModelRefreshState((prev) => ({
          ...prev,
          pendingOnNextConnect: true,
          status: 'deferred_until_connect',
          lastError: null,
        }));
        appendLog({
          action: 'Model Check Deferred',
          endpoint: '/api/models',
          status: 'queued',
          detail: 'No running Odysseus connection detected — will check on next connect',
        });
        if (opts.force) {
          showToast('No Odysseus connection detected — queued to run on next connect');
        }
        return;
      }

      setModelRefreshState((prev) => ({
        ...prev,
        status: 'refreshing',
        lastError: null,
      }));

      const res = await runModelDiscoveryRefresh(targetProfile, tokenOverride ?? sessionToken);
      const nowIso = new Date().toISOString();

      if (!res.ok) {
        setModelRefreshState((prev) => ({
          ...prev,
          pendingOnNextConnect: true,
          status: 'deferred_until_connect',
          lastError: res.error || 'Model discovery failed — will retry on next connect.',
        }));
        appendLog({
          action: 'Model Check Failed',
          endpoint: '/api/models',
          status: 'error',
          detail: res.error || 'Unreachable',
          latencyMs: res.latencyMs,
        });
        if (opts.force) {
          showToast(res.error || 'Model refresh failed — will retry on next connect', 'error');
        }
        return;
      }

      setSnapshot((prev) => ({
        ...prev,
        models: res.models.length > 0 ? res.models : prev.models,
      }));

      const nextIso = computeNextRefreshIso(nowIso, currentState.intervalHours);
      setModelRefreshState((prev) => ({
        ...prev,
        lastRefreshedAt: nowIso,
        nextScheduledAt: nextIso,
        pendingOnNextConnect: false,
        status: 'ready',
        lastError: null,
        bestFreeChat: res.bestFreeChat,
        bestFreeAgent: res.bestFreeAgent,
        totalModelsScanned: res.models.length,
        freeModelsFound: res.freeModelsFound,
      }));

      appendLog({
        action: 'Free-Model Refresh',
        endpoint: '/api/models + /api/cookbook',
        status: 'ok',
        detail: `Scanned ${res.models.length} models (${res.freeModelsFound} free)`,
        latencyMs: res.latencyMs,
      });

      if (opts.force) {
        showToast(
          res.bestFreeChat
            ? `Models refreshed · Chat: ${res.bestFreeChat.modelName}`
            : 'Models refreshed'
        );
      }
    },
    [activeProfile, sessionToken, appendLog, showToast]
  );

  const runSync = useCallback(
    async (targetProfile: InstanceProfile = activeProfile, tokenOverride?: string) => {
      if (killswitchRef.current) {
        showToast('Emergency Killswitch is active — disarm before syncing', 'error');
        return;
      }

      const effectiveToken = tokenOverride ?? sessionToken;
      setConnectionState('syncing');
      setConnectionError(null);

      const started = performance.now();
      const result = await syncWorkspaceSnapshot(targetProfile, effectiveToken);
      const elapsed = Math.round(performance.now() - started);

      if (killswitchRef.current) {
        setConnectionState('disconnected');
        return;
      }

      if (result.reachable) {
        setSnapshot(result.snapshot);
        const prevRoute = activeRouteRef.current;
        setActiveRoute(result.activeRoute);
        if (result.activeRoute === 'tunnel_failover' && prevRoute !== 'tunnel_failover') {
          showToast('Direct LAN unreachable — switched to HTTPS tunnel failover');
        }
        if (targetProfile.transport !== 'sandbox') {
          try {
            window.localStorage.setItem(STORAGE_SNAPSHOT_KEY, JSON.stringify(result.snapshot));
          } catch {
            // Ignore
          }
        }
        const nextConnState = targetProfile.transport === 'sandbox' ? 'sandbox' : 'connected';
        setConnectionState(nextConnState);
        connectionStateRef.current = nextConnState;

        if (result.summaryError) {
          setConnectionError(result.summaryError);
        }
        appendLog({
          action: 'Full Workspace Sync',
          endpoint: `${result.snapshot.moduleReports.filter((m) => m.status === 'ok').length}/${result.snapshot.moduleReports.length} routes`,
          status: 'ok',
          detail:
            result.activeRoute === 'tunnel_failover'
              ? 'Snapshot synchronized via HTTPS tunnel failover'
              : 'Snapshot synchronized',
          latencyMs: elapsed,
        });

        if (isDailyRefreshDue(modelRefreshRef.current)) {
          void triggerModelRefresh(targetProfile, effectiveToken, {
            allowWhenNotYetConnected: true,
          });
        } else if (result.snapshot.models.length > 0 && !modelRefreshRef.current.bestFreeChat) {
          const ranked = rankFreeModels(result.snapshot.models);
          setModelRefreshState((prev) => ({
            ...prev,
            bestFreeChat: ranked.bestFreeChat,
            bestFreeAgent: ranked.bestFreeAgent,
            totalModelsScanned: result.snapshot.models.length,
            freeModelsFound: ranked.freeEligible.length,
          }));
        }
      } else {
        setSnapshot((prev) => ({
          ...prev,
          moduleReports: result.snapshot.moduleReports,
        }));
        setConnectionState('error');
        connectionStateRef.current = 'error';
        setConnectionError(result.summaryError || 'Could not reach Odysseus instance.');
        if (isDailyRefreshDue(modelRefreshRef.current)) {
          setModelRefreshState((prev) => ({
            ...prev,
            pendingOnNextConnect: true,
            status: 'deferred_until_connect',
          }));
        }
        appendLog({
          action: 'Workspace Sync Failed',
          endpoint: targetProfile.baseUrl || 'instance',
          status: 'error',
          detail: result.summaryError || 'Unreachable',
          latencyMs: elapsed,
        });
      }
    },
    [activeProfile, sessionToken, appendLog, triggerModelRefresh, showToast]
  );

  // Background configurable model-refresh scheduler + wake-from-sleep / online listener
  useEffect(() => {
    const checkSchedule = () => {
      if (killswitchRef.current) return;
      const current = modelRefreshRef.current;
      if (!current.enabled || current.intervalHours <= 0) return;
      if (!isDailyRefreshDue(current)) return;

      const isLive =
        connectionStateRef.current === 'connected' || connectionStateRef.current === 'sandbox';
      if (isLive) {
        void triggerModelRefresh(activeProfile, sessionToken);
      } else if (!current.pendingOnNextConnect || current.status !== 'deferred_until_connect') {
        setModelRefreshState((prev) => ({
          ...prev,
          pendingOnNextConnect: true,
          status: 'deferred_until_connect',
        }));
      }
    };

    checkSchedule();
    const timer = window.setInterval(checkSchedule, 60 * 1000);
    const onWake = () => {
      if (document.visibilityState === 'visible') checkSchedule();
    };
    window.addEventListener('online', checkSchedule);
    document.addEventListener('visibilitychange', onWake);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', checkSchedule);
      document.removeEventListener('visibilitychange', onWake);
    };
  }, [activeProfile, sessionToken, triggerModelRefresh]);

  // Check if backend server .env has ODYSSEUS_URL configured on startup
  useEffect(() => {
    void fetchRelayConfig().then((cfg) => {
      setRelayConfig(cfg);
      if (cfg.hasServerDefault && cfg.defaultOrigin && !killswitchRef.current) {
        const envProfile: InstanceProfile = {
          id: 'server-env-default',
          name: 'Server Configured PC',
          baseUrl: cfg.defaultOrigin,
          transport: 'relay',
          useServerDefault: true,
          syncIntervalSec: 30,
          endpoints: { ...DEFAULT_ENDPOINTS },
        };
        setProfiles((prev) =>
          prev.some((p) => p.id === envProfile.id) ? prev : [envProfile, ...prev]
        );
        setActiveProfileId(envProfile.id);
        void runSync(envProfile, '');
      }
    });
  }, []);

  // Auto-sync interval when connected
  useEffect(() => {
    if (
      killswitchActive ||
      activeProfile.syncIntervalSec <= 0 ||
      (connectionState !== 'connected' && connectionState !== 'sandbox')
    ) {
      return;
    }
    const id = window.setInterval(() => {
      void runSync(activeProfile, sessionToken);
    }, activeProfile.syncIntervalSec * 1000);
    return () => window.clearInterval(id);
  }, [activeProfile, connectionState, sessionToken, runSync, killswitchActive]);

  // -------------------------------------------------------------------------
  // Emergency Killswitch: Instantly terminates ALL inbound & outbound connections
  // -------------------------------------------------------------------------
  const handleActivateKillswitch = useCallback(() => {
    // 1. Immediately engage outbound network abort & block
    setOutboundKillswitch(true);
    killswitchRef.current = true;
    setKillswitchActive(true);

    // 2. Abort live inbound SSE stream & timers immediately
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (streamCleanupRef.current) {
      streamCleanupRef.current();
      streamCleanupRef.current = null;
    }

    // 3. Reject any pending approval dialog and notify server to wipe session + kill pending PC calls
    setPendingInboundApproval(null);
    const activeSess = bridgeSessionRef.current;
    setBridgeSession(null);
    setBridgeStreamState('offline');
    setBridgeError('Terminated by Emergency Killswitch');
    if (activeSess) {
      void triggerServerBridgeKillswitch(activeSess);
    }

    // 4. Wipe all in-memory credentials, disconnect outbound PC state, and revoke remote policies
    setSessionToken('');
    setConnectionState('disconnected');
    connectionStateRef.current = 'disconnected';
    setConnectionError('All remote connections terminated by Emergency Killswitch.');
    setBridgeConfig((prev) => ({ ...prev, enabled: false }));
    clearGrantedLocalFiles();
    setAndroidPermissions((prev) => {
      const locked = { ...prev };
      for (const res of ANDROID_RESOURCES) {
        locked[res.key] = {
          ...locked[res.key],
          osState: res.key === 'storage' ? 'prompt' : locked[res.key].osState,
          remotePolicy: 'deny',
          updatedAt: new Date().toISOString(),
        };
      }
      return locked;
    });

    appendLog({
      action: 'Emergency Killswitch Activated',
      endpoint: 'all inbound & outbound',
      status: 'error',
      detail: 'Terminated all remote connections, wiped tokens, and locked remote policies',
    });
    appendInboundActivity({
      action: 'system.killswitch',
      requester: 'Local Device',
      resource: null,
      outcome: 'blocked_killswitch',
      detail: 'All inbound & outbound connections terminated immediately',
    });
    showToast('Killswitch activated — all remote connections terminated', 'error');
  }, [appendInboundActivity, appendLog, showToast]);

  const handleDisarmKillswitch = useCallback(() => {
    setOutboundKillswitch(false);
    killswitchRef.current = false;
    setKillswitchActive(false);
    setBridgeError(null);
    setConnectionError(null);
    showToast('Killswitch disarmed — reconnect manually when ready');
  }, [showToast]);

  const handleOwnerSignOut = useCallback(async () => {
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (streamCleanupRef.current) {
      streamCleanupRef.current();
      streamCleanupRef.current = null;
    }
    const activeSess = bridgeSessionRef.current;
    setBridgeSession(null);
    setBridgeStreamState('offline');
    if (activeSess) {
      await unregisterInboundBridge(activeSess);
    }
    setSessionToken('');
    if (onSignOut) {
      await onSignOut();
    }
  }, [onSignOut]);

  const handleSaveAndConnect = async (
    updatedProfile: InstanceProfile,
    newToken: string,
    allProfiles: InstanceProfile[]
  ) => {
    if (killswitchRef.current) {
      showToast('Disarm the Emergency Killswitch before connecting to your PC', 'error');
      return;
    }
    setProfiles(allProfiles);
    setActiveProfileId(updatedProfile.id);
    setSessionToken(newToken);
    await runSync(updatedProfile, newToken);
    showToast(
      updatedProfile.transport === 'sandbox'
        ? 'Local Simulator active — theme & models synced'
        : `Sync requested for ${updatedProfile.name}`
    );
  };

  const handleLaunchSimulator = async () => {
    if (killswitchRef.current) {
      showToast('Disarm the Emergency Killswitch first', 'error');
      return;
    }
    const simProfile: InstanceProfile = {
      id: 'local-simulator',
      name: 'Odysseus Local Simulator',
      baseUrl: 'http://localhost:7011',
      transport: 'sandbox',
      useServerDefault: false,
      syncIntervalSec: 0,
      endpoints: { ...DEFAULT_ENDPOINTS },
    };
    setProfiles((prev) =>
      prev.some((p) => p.id === simProfile.id) ? prev : [...prev, simProfile]
    );
    setActiveProfileId(simProfile.id);
    await runSync(simProfile, '');
    showToast('Local Simulator active — mirrored PC theme and ran model scan');
  };

  const executeOrQueueMutation = async (
    label: string,
    method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    path: string,
    body?: unknown
  ): Promise<boolean> => {
    if (killswitchRef.current) {
      showToast('Emergency Killswitch is active — remote changes are blocked', 'error');
      return false;
    }
    const isLive = connectionState === 'connected' || connectionState === 'sandbox';
    if (!isLive) {
      const queued: QueuedMutation = {
        id: `q-${Date.now().toString(36)}`,
        label,
        method,
        path,
        body,
        createdAt: new Date().toISOString(),
      };
      setQueuedMutations((prev) => [...prev, queued]);
      appendLog({
        action: label,
        endpoint: path,
        status: 'queued',
        detail: 'Queued while PC is offline',
      });
      showToast(`PC offline — "${label}" queued for next sync`);
      return false;
    }

    const res = await odysseusRequest(activeProfile, sessionToken, path, { method, body });
    if (res.usedRoute) {
      setActiveRoute(res.usedRoute);
    }
    appendLog({
      action: label,
      endpoint: path,
      status: res.ok ? 'ok' : 'error',
      detail: res.error || `HTTP ${res.status}`,
      latencyMs: res.latencyMs,
    });

    if (!res.ok) {
      showToast(res.error || `${label} failed`, 'error');
      return false;
    }
    showToast(label);
    await runSync(activeProfile, sessionToken);
    return true;
  };

  const handleFlushQueue = async () => {
    if (killswitchRef.current) {
      showToast('Disarm the Emergency Killswitch before pushing queued changes', 'error');
      return;
    }
    if (queuedMutations.length === 0) return;
    const remaining: QueuedMutation[] = [];
    let pushed = 0;

    for (const item of queuedMutations) {
      const res = await odysseusRequest(activeProfile, sessionToken, item.path, {
        method: item.method,
        body: item.body,
      });
      if (res.ok) {
        pushed += 1;
        appendLog({
          action: `Flushed: ${item.label}`,
          endpoint: item.path,
          status: 'ok',
          detail: `HTTP ${res.status}`,
          latencyMs: res.latencyMs,
        });
      } else {
        remaining.push(item);
        appendLog({
          action: `Flush Failed: ${item.label}`,
          endpoint: item.path,
          status: 'error',
          detail: res.error || `HTTP ${res.status}`,
          latencyMs: res.latencyMs,
        });
      }
    }

    setQueuedMutations(remaining);
    if (pushed > 0) {
      showToast(`Pushed ${pushed} queued change${pushed > 1 ? 's' : ''} to Odysseus`);
      await runSync(activeProfile, sessionToken);
    } else {
      showToast('Unable to flush queue — verify connection to your PC', 'error');
    }
  };

  const openAppearancePanel = () => {
    setConfigInitialTab('appearance');
    setActiveSection('config');
  };

  const openBackgroundSettingsPanel = () => {
    setConfigInitialTab('background');
    setActiveSection('config');
  };

  const openInboundSettingsPanel = () => {
    setConfigInitialTab('inbound');
    setActiveSection('config');
  };

  const handleToggleBridgeEnabled = () => {
    if (killswitchRef.current) {
      showToast('Disarm the Emergency Killswitch before enabling the inbound endpoint', 'error');
      return;
    }
    setBridgeConfig((prev) => {
      const nextEnabled = !prev.enabled;
      showToast(nextEnabled ? 'Inbound PC endpoint enabled' : 'Inbound PC endpoint disabled');
      return { ...prev, enabled: nextEnabled };
    });
  };

  const handleUpdateBridgeConfig = (patch: Partial<InboundBridgeConfig>) => {
    setBridgeConfig((prev) => ({ ...prev, ...patch }));
  };

  const handleRotateInboundToken = async () => {
    if (!bridgeSession) return;
    const res = await rotateInboundPcToken(bridgeSession);
    if (!res.ok || !res.pcToken) {
      showToast(res.error || 'Token rotation failed', 'error');
      return;
    }
    setBridgeSession((prev) =>
      prev
        ? {
            ...prev,
            pcToken: res.pcToken!,
            pcTokenPrefix: res.pcTokenPrefix || prev.pcTokenPrefix,
          }
        : null
    );
    showToast('Inbound PC Bearer token rotated — update your Odysseus PC config');
  };

  const handleRequestAndroidPermission = async (key: AndroidResourceKey) => {
    const result = await requestAndroidOsPermission(key);
    const now = new Date().toISOString();
    setAndroidPermissions((prev) => {
      const current = prev[key];
      const nextPolicy: RemotePermissionPolicy =
        result.osState === 'granted'
          ? current.remotePolicy === 'deny'
            ? bridgeConfigRef.current.defaultPolicyOnGrant
            : current.remotePolicy
          : 'deny';
      return {
        ...prev,
        [key]: {
          ...current,
          osState: result.osState,
          remotePolicy: nextPolicy,
          updatedAt: now,
          lastError: result.error || null,
        },
      };
    });
    if (result.osState === 'granted') {
      showToast(result.detail || `Android permission granted for ${key}`);
    } else if (result.error) {
      showToast(result.error, 'error');
    }
  };

  const handleUpdateRemotePolicy = (key: AndroidResourceKey, policy: RemotePermissionPolicy) => {
    setAndroidPermissions((prev) => {
      const rec = prev[key];
      if (rec.osState !== 'granted' && policy !== 'deny') {
        showToast('Grant the Android OS permission first before allowing remote PC access', 'error');
        return prev;
      }
      return {
        ...prev,
        [key]: {
          ...rec,
          remotePolicy: policy,
          updatedAt: new Date().toISOString(),
        },
      };
    });
  };

  const handleRevokeAllRemotePolicies = () => {
    setAndroidPermissions((prev) => {
      const next = { ...prev };
      const now = new Date().toISOString();
      for (const res of ANDROID_RESOURCES) {
        next[res.key] = { ...next[res.key], remotePolicy: 'deny', updatedAt: now };
      }
      return next;
    });
    showToast('All remote PC phone resource policies locked to Deny');
  };

  const handleTestLocalResource = async (
    key: AndroidResourceKey
  ): Promise<{ ok: boolean; summary: string }> => {
    const action = RESOURCE_TO_LOCAL_ACTION[key];
    const params =
      key === 'notifications'
        ? { title: 'Odysseus On-the-Fly', body: 'Android local notification permission verified.' }
        : {};
    const res = await executeLocalPhoneResource(key, androidPermissionsRef.current, action, params);
    if (!res.ok) {
      return { ok: false, summary: res.error || 'Android permission required.' };
    }
    const preview =
      key === 'camera'
        ? 'Captured camera frame locally'
        : JSON.stringify(res.data).slice(0, 140);
    return { ok: true, summary: preview };
  };

  const handleToggleModelRefreshEnabled = () => {
    const prev = modelRefreshRef.current;
    const nextEnabled = !prev.enabled;
    const isLive =
      !killswitchRef.current &&
      (connectionStateRef.current === 'connected' || connectionStateRef.current === 'sandbox');

    if (!nextEnabled) {
      setModelRefreshState({
        ...prev,
        enabled: false,
        pendingOnNextConnect: false,
        nextScheduledAt: null,
        status: 'idle',
      });
      showToast('Background model refresh service disabled');
      return;
    }

    const nextScheduledAt =
      prev.intervalHours > 0 && prev.lastRefreshedAt
        ? computeNextRefreshIso(prev.lastRefreshedAt, prev.intervalHours)
        : null;
    const candidate: ModelRefreshServiceState = {
      ...prev,
      enabled: true,
      nextScheduledAt,
      pendingOnNextConnect: prev.intervalHours > 0 && !prev.lastRefreshedAt,
      status: prev.intervalHours > 0 ? (isLive ? 'ready' : 'deferred_until_connect') : 'idle',
    };
    setModelRefreshState(candidate);
    showToast(
      prev.intervalHours > 0
        ? `Background service enabled (${formatRefreshIntervalLabel(prev.intervalHours)})`
        : 'Background service enabled (manual only)'
    );
    if (isLive && isDailyRefreshDue(candidate)) {
      void triggerModelRefresh(activeProfile, sessionToken);
    }
  };

  const handleChangeModelRefreshInterval = (hours: number) => {
    const prev = modelRefreshRef.current;
    const isLive =
      !killswitchRef.current &&
      (connectionStateRef.current === 'connected' || connectionStateRef.current === 'sandbox');

    if (hours <= 0) {
      setModelRefreshState({
        ...prev,
        intervalHours: 0,
        nextScheduledAt: null,
        pendingOnNextConnect: false,
        status: prev.status === 'deferred_until_connect' ? 'idle' : prev.status,
      });
      showToast('Model refresh schedule set to Never (manual only)');
      return;
    }

    const nextScheduledAt = prev.lastRefreshedAt
      ? computeNextRefreshIso(prev.lastRefreshedAt, hours)
      : null;
    const candidate: ModelRefreshServiceState = {
      ...prev,
      intervalHours: hours,
      nextScheduledAt,
      pendingOnNextConnect: prev.enabled && !prev.lastRefreshedAt,
      status: !prev.enabled
        ? 'idle'
        : isLive
          ? 'ready'
          : !prev.lastRefreshedAt
            ? 'deferred_until_connect'
            : prev.status,
    };
    setModelRefreshState(candidate);
    showToast(`Model refresh interval set to ${formatRefreshIntervalLabel(hours)}`);

    if (prev.enabled && isLive && isDailyRefreshDue(candidate)) {
      void triggerModelRefresh(activeProfile, sessionToken);
    }
  };

  const ep = { ...DEFAULT_ENDPOINTS, ...activeProfile.endpoints };
  const isConnected =
    !killswitchActive && (connectionState === 'connected' || connectionState === 'sandbox');

  const densityPadding =
    activeVisualConfig.density === 'compact'
      ? 'px-3 sm:px-5 py-4'
      : activeVisualConfig.density === 'comfortable'
        ? 'px-5 sm:px-8 lg:px-10 py-8'
        : 'px-4 sm:px-6 lg:px-8 py-6';

  return (
    <div className="min-h-screen flex ody-canvas">
      <Sidebar
        activeSection={activeSection}
        onSelectSection={(sec) => {
          if (sec === 'config') setConfigInitialTab('appearance');
          setActiveSection(sec);
        }}
        connectionState={connectionState}
        activeRoute={activeRoute}
        killswitchActive={killswitchActive}
        bridgeLive={bridgeStreamState === 'live'}
        activeProfile={activeProfile}
        lastSyncedAt={snapshot.syncedAt}
        queuedCount={queuedMutations.length}
        counts={{
          sessions: snapshot.sessions.length,
          tasks: snapshot.tasks.length,
          models: snapshot.models.length,
          skills: snapshot.skills.length,
          documents: snapshot.documents.length,
        }}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onOpenConnect={() => setConnectModalOpen(true)}
        ownerEmail={ownerEmail}
        onSignOut={onSignOut ? () => void handleOwnerSignOut() : undefined}
      />

      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar Contract: Breadcrumb on left, concise single-line actions + Emergency Killswitch on right */}
        <header className="h-14 sticky top-0 z-30 ody-surface border-b ody-border px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <svg
              width="20"
              height="20"
              viewBox="0 0 32 32"
              fill="none"
              className="lg:hidden ody-accent-text shrink-0"
              aria-hidden="true"
            >
              <path d="M16 4L16 22L6 22Z" fill="currentColor" />
              <path d="M16 8L16 22L24 22Z" fill="currentColor" opacity="0.6" />
              <path
                d="M4 24Q10 20 16 24Q22 28 28 24"
                stroke="currentColor"
                strokeWidth="2.5"
                fill="none"
                strokeLinecap="round"
              />
            </svg>
            <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs min-w-0">
              <span className="ody-text-muted hidden sm:inline whitespace-nowrap">
                {activeProfile.name}
              </span>
              <span className="ody-text-muted opacity-50 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <span className="font-semibold truncate whitespace-nowrap">
                {SECTION_TITLES[activeSection]}
              </span>
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={openAppearancePanel}
              className="p-2 rounded-lg ody-text-muted hover:bg-black/5 dark:hover:bg-white/10 transition-colors focus-visible:outline-2"
              aria-label="Customize app appearance"
              title={
                appearance.mode === 'local_override'
                  ? 'Local appearance override active (PC unchanged)'
                  : 'Mirroring PC Odysseus theme — click to customize locally'
              }
            >
              <Palette className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => void runSync()}
              disabled={connectionState === 'syncing' || killswitchActive}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium ody-surface-muted border ody-border rounded-lg hover:brightness-95 dark:hover:brightness-110 transition-all whitespace-nowrap shrink-0 disabled:opacity-45"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${connectionState === 'syncing' ? 'animate-spin' : ''}`}
              />
              Sync Now
            </button>
            <button
              type="button"
              disabled={killswitchActive}
              onClick={() => setConnectModalOpen(true)}
              className="px-3 py-1.5 text-xs font-semibold ody-accent-bg rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-45"
            >
              {isConnected ? 'Instance' : 'Connect PC'}
            </button>
            <button
              type="button"
              onClick={killswitchActive ? handleDisarmKillswitch : handleActivateKillswitch}
              title={
                killswitchActive
                  ? 'Killswitch engaged — click to disarm'
                  : 'Emergency Killswitch: instantly terminate all inbound and outbound remote connections'
              }
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                killswitchActive
                  ? 'border border-red-500/60 bg-red-500/15 text-red-600 dark:text-red-400 hover:bg-red-500/25'
                  : 'bg-red-600 text-white hover:bg-red-700'
              }`}
            >
              <ShieldOff className="w-3.5 h-3.5 shrink-0" />
              {killswitchActive ? 'Disarm' : 'Killswitch'}
            </button>
          </div>
        </header>

        {/* Global Killswitch Active Banner */}
        {killswitchActive && (
          <div className="bg-red-600 text-white px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 font-medium">
              <ShieldOff className="w-4 h-4 shrink-0" />
              <span>
                Emergency Killswitch Active — All inbound & outbound remote connections are
                terminated, session tokens cleared, and remote Android permissions locked to Deny.
              </span>
            </div>
            <button
              type="button"
              onClick={handleDisarmKillswitch}
              className="px-3 py-1 rounded-md bg-white/15 hover:bg-white/25 font-semibold whitespace-nowrap"
            >
              Disarm Killswitch
            </button>
          </div>
        )}

        {/* Main Content Viewport (extra bottom clearance on mobile for fixed MobileBottomNav) */}
        <main className={`flex-1 w-full max-w-[1320px] mx-auto ${densityPadding} pb-24 lg:pb-8`}>
          {activeSection === 'overview' && (
            <OverviewView
              profile={activeProfile}
              activeRoute={activeRoute}
              connectionState={connectionState}
              connectionError={connectionError}
              snapshot={snapshot}
              modelRefreshState={modelRefreshState}
              appearance={appearance}
              remoteVisualConfig={remoteVisualConfig}
              activeVisualConfig={activeVisualConfig}
              queuedMutations={queuedMutations}
              syncLogs={syncLogs}
              onOpenConnect={() => setConnectModalOpen(true)}
              onSyncNow={() => void runSync()}
              onRefreshModelsNow={() =>
                void triggerModelRefresh(activeProfile, sessionToken, { force: true })
              }
              onLaunchSimulator={() => void handleLaunchSimulator()}
              onFlushQueue={() => void handleFlushQueue()}
              onDiscardMutation={(id) =>
                setQueuedMutations((prev) => prev.filter((item) => item.id !== id))
              }
              onNavigate={setActiveSection}
              onOpenAppearance={openAppearancePanel}
              onOpenBackgroundSettings={openBackgroundSettingsPanel}
            />
          )}

          {activeSection === 'chat' && (
            <ChatView
              profile={activeProfile}
              token={sessionToken}
              sessions={snapshot.sessions}
              models={snapshot.models}
              preferredModel={preferredChatModel}
              preferredTaskMode={preferredChatMode}
              modelRefreshState={modelRefreshState}
              connected={isConnected}
              onOpenConnect={() => setConnectModalOpen(true)}
              onDeleteSession={async (id) => {
                await executeOrQueueMutation(
                  'Delete Chat Session',
                  'DELETE',
                  `${ep.sessions}/${id}`
                );
              }}
              onRefreshSync={() => runSync()}
            />
          )}

          {activeSection === 'tasks' && (
            <TasksView
              tasks={snapshot.tasks}
              models={snapshot.models}
              defaultAgentModelId={
                modelRefreshState.autoApplyDefaults
                  ? modelRefreshState.bestFreeAgent?.modelId || null
                  : null
              }
              connected={isConnected}
              onOpenConnect={() => setConnectModalOpen(true)}
              onCreateTask={async (task) => {
                await executeOrQueueMutation(`Create Task: ${task.name}`, 'POST', ep.tasks, task);
              }}
              onRunTask={async (taskId) => {
                await executeOrQueueMutation(
                  'Run Scheduled Task',
                  'POST',
                  `${ep.tasks}/${taskId}/run`
                );
              }}
              onToggleTask={async (task: OdysseusTask) => {
                await executeOrQueueMutation(
                  `${task.enabled ? 'Pause' : 'Enable'} Task: ${task.name}`,
                  'PUT',
                  `${ep.tasks}/${task.id}`,
                  { ...task, enabled: !task.enabled }
                );
              }}
              onDeleteTask={async (taskId) => {
                await executeOrQueueMutation('Delete Task', 'DELETE', `${ep.tasks}/${taskId}`);
              }}
            />
          )}

          {activeSection === 'models' && (
            <ModelsView
              models={snapshot.models}
              defaultModel={String(snapshot.settings.default_model || '')}
              connected={isConnected}
              refreshState={modelRefreshState}
              onOpenConnect={() => setConnectModalOpen(true)}
              onRefreshNow={() =>
                void triggerModelRefresh(activeProfile, sessionToken, { force: true })
              }
              onToggleServiceEnabled={handleToggleModelRefreshEnabled}
              onToggleAutoApply={() =>
                setModelRefreshState((prev) => ({
                  ...prev,
                  autoApplyDefaults: !prev.autoApplyDefaults,
                }))
              }
              onChangeRefreshInterval={handleChangeModelRefreshInterval}
              onOpenBackgroundSettings={openBackgroundSettingsPanel}
              onUseModelInChat={(modelId, mode) => {
                setPreferredChatMode(mode);
                setPreferredChatModel(modelId);
                setActiveSection('chat');
              }}
            />
          )}

          {activeSection === 'skills' && (
            <SkillsMemoryView
              skills={snapshot.skills}
              memory={snapshot.memory}
              mcpServers={snapshot.mcpServers}
              connected={isConnected}
              onOpenConnect={() => setConnectModalOpen(true)}
              onCreateSkill={async (skill) => {
                await executeOrQueueMutation(
                  `Publish Skill: ${skill.name}`,
                  'POST',
                  ep.skills,
                  skill
                );
              }}
            />
          )}

          {activeSection === 'documents' && (
            <DocumentsNotesView
              documents={snapshot.documents}
              notes={snapshot.notes}
              connected={isConnected}
              onOpenConnect={() => setConnectModalOpen(true)}
              onCreateDocument={async (doc) => {
                await executeOrQueueMutation(
                  `Create Document: ${doc.title}`,
                  'POST',
                  ep.documents,
                  doc
                );
              }}
              onUpdateDocument={async (id, title, content) => {
                await executeOrQueueMutation(
                  `Save Document: ${title}`,
                  'PUT',
                  `${ep.documents}/${id}`,
                  { title, content }
                );
              }}
              onCreateNote={async (note) => {
                await executeOrQueueMutation(`Create Note: ${note.title}`, 'POST', ep.notes, note);
              }}
            />
          )}

          {activeSection === 'bridge' && (
            <DeviceBridgeView
              killswitchActive={killswitchActive}
              bridgeConfig={bridgeConfig}
              bridgeSession={bridgeSession}
              bridgeStreamState={bridgeStreamState}
              bridgeError={bridgeError}
              permissions={androidPermissions}
              activityLog={inboundActivityLog}
              onToggleBridgeEnabled={handleToggleBridgeEnabled}
              onRotatePcToken={handleRotateInboundToken}
              onRequestAndroidPermission={handleRequestAndroidPermission}
              onRefreshAndroidPermissions={refreshAndroidOsPermissions}
              onUpdateRemotePolicy={handleUpdateRemotePolicy}
              onRevokeAllRemotePolicies={handleRevokeAllRemotePolicies}
              onTestLocalResource={handleTestLocalResource}
              onOpenInboundSettings={openInboundSettingsPanel}
              onActivateKillswitch={handleActivateKillswitch}
              onDisarmKillswitch={handleDisarmKillswitch}
            />
          )}

          {activeSection === 'config' && (
            <ConfigApiView
              profile={activeProfile}
              token={sessionToken}
              prefs={snapshot.prefs}
              tokens={snapshot.tokens}
              initialTab={configInitialTab}
              appearance={appearance}
              remoteVisualConfig={remoteVisualConfig}
              activeVisualConfig={activeVisualConfig}
              modelRefreshState={modelRefreshState}
              killswitchActive={killswitchActive}
              bridgeConfig={bridgeConfig}
              bridgeSession={bridgeSession}
              bridgeStreamState={bridgeStreamState}
              onUpdateAppearance={(next) => {
                setAppearance(next);
                showToast('Local appearance updated (PC Odysseus unchanged)');
              }}
              onResetAppearanceToPc={() => {
                setAppearance({
                  mode: 'mirror_pc',
                  override: remoteVisualConfig || { ...DEFAULT_VISUAL_CONFIG },
                });
                showToast('Appearance reset to mirror your PC Odysseus config');
              }}
              onToggleModelRefreshEnabled={handleToggleModelRefreshEnabled}
              onToggleAutoApplyDefaults={() =>
                setModelRefreshState((prev) => ({
                  ...prev,
                  autoApplyDefaults: !prev.autoApplyDefaults,
                }))
              }
              onChangeModelRefreshInterval={handleChangeModelRefreshInterval}
              onRefreshModelsNow={() =>
                void triggerModelRefresh(activeProfile, sessionToken, { force: true })
              }
              onToggleBridgeEnabled={handleToggleBridgeEnabled}
              onUpdateBridgeConfig={handleUpdateBridgeConfig}
              onRotateInboundToken={handleRotateInboundToken}
              onOpenPhoneBridge={() => setActiveSection('bridge')}
              onActivateKillswitch={handleActivateKillswitch}
              onDisarmKillswitch={handleDisarmKillswitch}
              onSavePref={async (key, value) => {
                await executeOrQueueMutation(
                  `Update Preference: ${key}`,
                  'PUT',
                  `${ep.prefs}/${encodeURIComponent(key)}`,
                  { value }
                );
              }}
              onSaveEndpoints={(nextEndpoints: EndpointOverrides) => {
                setProfiles((prev) =>
                  prev.map((p) =>
                    p.id === activeProfile.id ? { ...p, endpoints: nextEndpoints } : p
                  )
                );
                showToast('Endpoint route map updated');
              }}
              cloudSyncStatus={cloudSyncStatus}
              cloudSyncedAt={cloudSyncedAt}
              onSyncCloudNow={() => pushSettingsToCloud({ notify: true })}
            />
          )}
        </main>
      </div>

      {/* Mobile Thumb-Zone Bottom Tab Bar & More Sheet (< lg) */}
      <MobileBottomNav
        activeSection={activeSection}
        onSelectSection={(sec) => {
          if (sec === 'config') setConfigInitialTab('appearance');
          setActiveSection(sec);
        }}
        connectionState={connectionState}
        activeRoute={activeRoute}
        killswitchActive={killswitchActive}
        bridgeLive={bridgeStreamState === 'live'}
        activeProfile={activeProfile}
        lastSyncedAt={snapshot.syncedAt}
        queuedCount={queuedMutations.length}
        counts={{
          sessions: snapshot.sessions.length,
          tasks: snapshot.tasks.length,
          models: snapshot.models.length,
          skills: snapshot.skills.length,
          documents: snapshot.documents.length,
        }}
        onOpenConnect={() => setConnectModalOpen(true)}
        ownerEmail={ownerEmail}
        onSignOut={onSignOut ? () => void handleOwnerSignOut() : undefined}
      />

      {/* On-Device Inbound PC Approval Modal */}
      {pendingInboundApproval && bridgeSession && (
        <InboundApprovalModal
          command={pendingInboundApproval}
          permissionRecord={
            pendingInboundApproval.requiredResource
              ? androidPermissions[pendingInboundApproval.requiredResource]
              : null
          }
          onApprove={() => {
            const cmd = pendingInboundApproval;
            setPendingInboundApproval(null);
            void executeInboundCommand(bridgeSession, cmd);
          }}
          onDeny={() => {
            const cmd = pendingInboundApproval;
            setPendingInboundApproval(null);
            void respondToInboundCommand(bridgeSession, {
              commandId: cmd.commandId,
              ok: false,
              status: 403,
              code: 'USER_DENIED_ON_DEVICE',
              error: 'Request was denied by the user on the phone.',
            });
            appendInboundActivity({
              action: cmd.action,
              requester: cmd.requester,
              resource: cmd.requiredResource,
              outcome: 'denied',
              detail: 'Denied by user on-device prompt',
            });
          }}
        />
      )}

      {/* Connection Modal */}
      {connectModalOpen && (
        <ConnectionModal
          open={connectModalOpen}
          onClose={() => setConnectModalOpen(false)}
          profiles={profiles}
          activeProfileId={activeProfile.id}
          token={sessionToken}
          relayConfig={relayConfig}
          onSaveAndConnect={handleSaveAndConnect}
          onLaunchSimulator={() => void handleLaunchSimulator()}
        />
      )}

      {/* Offline Connectivity Indicator (PWA) */}
      <OfflineIndicator />

      {/* Toast Feedback */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-20 lg:bottom-5 right-4 lg:right-5 z-50 px-4 py-2.5 rounded-lg text-xs font-medium shadow-lg border transition-opacity duration-150 ${
            toast.tone === 'error'
              ? 'bg-red-600 text-white border-red-700'
              : 'ody-accent-bg border-black/10'
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}
