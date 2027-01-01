import React, { useEffect, useState } from 'react';
import {
  Check,
  Cloud,
  Copy,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldOff,
  Smartphone,
} from 'lucide-react';
import {
  DEFAULT_ENDPOINTS,
  EndpointOverrides,
  InboundBridgeConfig,
  InboundBridgeSession,
  InstanceProfile,
  LocalAppearanceState,
  ModelRefreshServiceState,
  OdysseusPref,
  OdysseusThemePresetId,
  OdysseusTokenInfo,
  OdysseusVisualConfig,
  RemotePermissionPolicy,
  UiDensity,
} from '../../types/odysseus';
import {
  ACCENT_SWATCHES,
  ODYSSEUS_THEME_PRESETS,
} from '../../services/themeEngine';
import {
  formatRefreshIntervalLabel,
  MODEL_REFRESH_INTERVAL_PRESETS,
} from '../../services/modelRefreshService';
import { odysseusRequest, RequestResult } from '../../services/odysseusClient';
import { formatRelativeTime } from '../../utils/format';

export type ConfigTabId =
  | 'appearance'
  | 'background'
  | 'inbound'
  | 'prefs'
  | 'endpoints'
  | 'inspector';

interface ConfigApiViewProps {
  profile: InstanceProfile;
  token: string;
  prefs: OdysseusPref[];
  tokens: OdysseusTokenInfo[];
  initialTab?: ConfigTabId;
  appearance: LocalAppearanceState;
  remoteVisualConfig: OdysseusVisualConfig | null;
  activeVisualConfig: OdysseusVisualConfig;
  modelRefreshState: ModelRefreshServiceState;
  killswitchActive: boolean;
  bridgeConfig: InboundBridgeConfig;
  bridgeSession: InboundBridgeSession | null;
  bridgeStreamState: 'offline' | 'connecting' | 'live' | 'error';
  onUpdateAppearance: (next: LocalAppearanceState) => void;
  onResetAppearanceToPc: () => void;
  onToggleModelRefreshEnabled: () => void;
  onToggleAutoApplyDefaults: () => void;
  onChangeModelRefreshInterval: (hours: number) => void;
  onRefreshModelsNow: () => void;
  onToggleBridgeEnabled: () => void;
  onUpdateBridgeConfig: (patch: Partial<InboundBridgeConfig>) => void;
  onRotateInboundToken: () => Promise<void>;
  onOpenPhoneBridge: () => void;
  onActivateKillswitch: () => void;
  onDisarmKillswitch: () => void;
  onSavePref: (key: string, value: unknown) => Promise<void>;
  onSaveEndpoints: (endpoints: EndpointOverrides) => void;
  cloudSyncStatus: 'idle' | 'syncing' | 'synced' | 'error';
  cloudSyncedAt: string | null;
  onSyncCloudNow: () => Promise<void>;
}

const PRESET_ORDER: OdysseusThemePresetId[] = [
  'dark',
  'midnight',
  'claude',
  'gpt',
  'eclipse',
  'terminal',
  'light',
  'paper',
  'lavender',
];

const SCALE_OPTIONS = [
  { label: '90%', value: 0.9 },
  { label: '95%', value: 0.95 },
  { label: '100%', value: 1 },
  { label: '105%', value: 1.05 },
  { label: '110%', value: 1.1 },
];

export function ConfigApiView({
  profile,
  token,
  prefs,
  tokens,
  initialTab = 'appearance',
  appearance,
  remoteVisualConfig,
  activeVisualConfig,
  modelRefreshState,
  killswitchActive,
  bridgeConfig,
  bridgeSession,
  bridgeStreamState,
  onUpdateAppearance,
  onResetAppearanceToPc,
  onToggleModelRefreshEnabled,
  onToggleAutoApplyDefaults,
  onChangeModelRefreshInterval,
  onRefreshModelsNow,
  onToggleBridgeEnabled,
  onUpdateBridgeConfig,
  onRotateInboundToken,
  onOpenPhoneBridge,
  onActivateKillswitch,
  onDisarmKillswitch,
  onSavePref,
  onSaveEndpoints,
  cloudSyncStatus,
  cloudSyncedAt,
  onSyncCloudNow,
}: ConfigApiViewProps) {
  const [tab, setTab] = useState<ConfigTabId>(initialTab);
  const [editedPrefs, setEditedPrefs] = useState<Record<string, string>>({});
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [copiedEndpoint, setCopiedEndpoint] = useState(false);

  const [endpoints, setEndpoints] = useState<EndpointOverrides>({
    ...DEFAULT_ENDPOINTS,
    ...profile.endpoints,
  });
  const [endpointsSaved, setEndpointsSaved] = useState(false);

  // Raw API Inspector state
  const [reqMethod, setReqMethod] = useState<'GET' | 'POST' | 'PUT' | 'DELETE'>('GET');
  const [reqPath, setReqPath] = useState('/api/auth/settings');
  const [reqBody, setReqBody] = useState('{}');
  const [inspecting, setInspecting] = useState(false);
  const [inspectResult, setInspectResult] = useState<RequestResult | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const applyLocalOverridePatch = (patch: Partial<OdysseusVisualConfig>) => {
    const base: OdysseusVisualConfig =
      appearance.mode === 'local_override' ? appearance.override : activeVisualConfig;
    onUpdateAppearance({
      mode: 'local_override',
      override: {
        ...base,
        ...patch,
        sourceLabel: 'Local On-the-Fly override',
      },
    });
  };

  const handleSaveBooleanPref = async (pref: OdysseusPref) => {
    setSavingKey(pref.key);
    await onSavePref(pref.key, !Boolean(pref.value));
    setSavingKey(null);
  };

  const handleSaveTextPref = async (pref: OdysseusPref) => {
    const raw = editedPrefs[pref.key] ?? String(pref.value ?? '');
    let parsed: unknown = raw;
    if (typeof pref.value === 'number' && !Number.isNaN(Number(raw))) {
      parsed = Number(raw);
    }
    setSavingKey(pref.key);
    await onSavePref(pref.key, parsed);
    setSavingKey(null);
  };

  const handleRunInspector = async (e: React.FormEvent) => {
    e.preventDefault();
    setInspecting(true);
    let parsedBody: unknown = undefined;
    if (reqMethod !== 'GET' && reqMethod !== 'DELETE' && reqBody.trim()) {
      try {
        parsedBody = JSON.parse(reqBody);
      } catch {
        setInspectResult({
          ok: false,
          status: 0,
          data: null,
          latencyMs: 0,
          error: 'Request body must be valid JSON.',
        });
        setInspecting(false);
        return;
      }
    }
    const result = await odysseusRequest(profile, token, reqPath.trim(), {
      method: reqMethod,
      body: parsedBody,
    });
    setInspectResult(result);
    setInspecting(false);
  };

  const remotePresetDef = remoteVisualConfig
    ? ODYSSEUS_THEME_PRESETS[remoteVisualConfig.preset]
    : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold">
            Configuration, Appearance & API
          </h1>
          <p className="text-xs ody-text-muted mt-1">
            Mirror or locally customize Odysseus visuals without changing your PC, edit remote{' '}
            <span className="font-mono">/api/prefs</span>, or inspect FastAPI routes.
          </p>
        </div>

        <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg ody-surface-muted border ody-border self-start">
          {(
            [
              { id: 'appearance', label: 'Appearance' },
              { id: 'background', label: 'Background Service' },
              { id: 'inbound', label: 'Inbound Endpoint' },
              { id: 'prefs', label: 'PC Preferences' },
              { id: 'endpoints', label: 'Routes & Tokens' },
              { id: 'inspector', label: 'API Inspector' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                tab === t.id ? 'ody-surface font-semibold shadow-xs' : 'ody-text-muted'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* TAB: INBOUND ENDPOINT & KILLSWITCH */}
      {tab === 'inbound' && (
        <div className="space-y-5">
          <section className="rounded-xl ody-surface border ody-border overflow-hidden">
            <div className="px-5 py-4 border-b ody-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-sm font-bold">
                  Odysseus PC Inbound Endpoint Configuration
                </h2>
                <p className="text-xs ody-text-muted mt-0.5">
                  Control whether your Odysseus PC can connect back to this app, configure MCP
                  exposure and timeouts, and manage Android permission defaults.
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenPhoneBridge}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold ody-surface-muted border ody-border rounded-lg hover:brightness-95 dark:hover:brightness-110 whitespace-nowrap self-start sm:self-auto"
              >
                <Smartphone className="w-3.5 h-3.5" />
                Android Permissions
              </button>
            </div>

            <div className="divide-y ody-border">
              {/* Master Toggle */}
              <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold">Inbound PC Endpoint</div>
                  <p className="text-xs ody-text-muted mt-0.5">
                    Exposes authenticated <span className="font-mono">/api/inbound/*</span> routes
                    so Odysseus PC can query app status or request permitted Android phone
                    resources.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  disabled={killswitchActive}
                  aria-checked={bridgeConfig.enabled && !killswitchActive}
                  onClick={onToggleBridgeEnabled}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap self-start sm:self-auto disabled:opacity-45 ${
                    bridgeConfig.enabled && !killswitchActive
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                      : 'ody-border ody-surface-muted ody-text-muted'
                  }`}
                >
                  {killswitchActive
                    ? 'Blocked (Killswitch)'
                    : bridgeConfig.enabled
                      ? bridgeStreamState === 'live'
                        ? 'Enabled · Live'
                        : 'Enabled'
                      : 'Disabled'}
                </button>
              </div>

              {/* Device Name */}
              <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold">Device Display Name</div>
                  <p className="text-xs ody-text-muted mt-0.5">
                    Identifier reported to your Odysseus PC on{' '}
                    <span className="font-mono">/api/inbound/status</span>.
                  </p>
                </div>
                <input
                  type="text"
                  value={bridgeConfig.deviceName}
                  onChange={(e) => onUpdateBridgeConfig({ deviceName: e.target.value })}
                  placeholder="Android Phone"
                  maxLength={64}
                  className="w-full sm:w-64 px-3 py-1.5 text-xs rounded-lg ody-surface-muted border ody-border focus:outline-none"
                />
              </div>

              {/* MCP Endpoint Toggle */}
              <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold">MCP JSON-RPC Endpoint (/api/inbound/mcp)</div>
                  <p className="text-xs ody-text-muted mt-0.5">
                    Allow Odysseus PC agents to discover and invoke permitted phone actions via MCP{' '}
                    <span className="font-mono">tools/list</span> and{' '}
                    <span className="font-mono">tools/call</span>.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={bridgeConfig.mcpEnabled}
                  onClick={() => onUpdateBridgeConfig({ mcpEnabled: !bridgeConfig.mcpEnabled })}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap self-start sm:self-auto ${
                    bridgeConfig.mcpEnabled
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                      : 'ody-border ody-surface-muted ody-text-muted'
                  }`}
                >
                  {bridgeConfig.mcpEnabled ? 'Enabled' : 'Disabled'}
                </button>
              </div>

              {/* Command Approval Timeout */}
              <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold">Approval & Command Timeout</div>
                  <p className="text-xs ody-text-muted mt-0.5">
                    Maximum time the server waits for this phone to approve or complete an inbound
                    command.
                  </p>
                </div>
                <div className="inline-flex items-center gap-1 p-1 rounded-lg ody-surface-muted border ody-border self-start sm:self-auto">
                  {[10, 20, 35, 60].map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => onUpdateBridgeConfig({ commandTimeoutSec: sec })}
                      className={`px-2.5 py-1 text-xs font-mono tabular-nums rounded-md transition-colors whitespace-nowrap ${
                        bridgeConfig.commandTimeoutSec === sec
                          ? 'ody-surface font-semibold shadow-xs'
                          : 'ody-text-muted'
                      }`}
                    >
                      {sec}s
                    </button>
                  ))}
                </div>
              </div>

              {/* Default Remote Policy After Android Grant */}
              <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold">
                    Default Remote PC Policy After Android Grant
                  </div>
                  <p className="text-xs ody-text-muted mt-0.5">
                    Policy applied automatically when you grant a new Android OS permission on this
                    phone.
                  </p>
                </div>
                <select
                  value={bridgeConfig.defaultPolicyOnGrant}
                  onChange={(e) =>
                    onUpdateBridgeConfig({
                      defaultPolicyOnGrant: e.target.value as RemotePermissionPolicy,
                    })
                  }
                  className="px-3 py-1.5 text-xs rounded-lg ody-surface-muted border ody-border self-start sm:self-auto"
                >
                  <option value="deny">Keep Remote Denied (safest)</option>
                  <option value="ask">Ask every time on phone</option>
                  <option value="allow">Allow remote PC immediately</option>
                </select>
              </div>

              {/* Active Endpoint URL & Token Rotation */}
              {bridgeSession && bridgeConfig.enabled && !killswitchActive && (
                <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold">Active Command Endpoint</div>
                    <div className="font-mono text-xs ody-text-muted truncate mt-0.5">
                      {bridgeSession.endpoints.command}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(bridgeSession.endpoints.command);
                          setCopiedEndpoint(true);
                          window.setTimeout(() => setCopiedEndpoint(false), 1800);
                        } catch {
                          // Ignore
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium ody-surface-muted border ody-border rounded-lg whitespace-nowrap"
                    >
                      {copiedEndpoint ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      {copiedEndpoint ? 'Copied' : 'Copy URL'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void onRotateInboundToken()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium ody-surface-muted border ody-border rounded-lg whitespace-nowrap"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Rotate Token
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Emergency Killswitch Section */}
          <section className="rounded-xl border border-red-500/35 bg-red-500/5 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <ShieldOff className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
              <div className="text-xs">
                <div className="font-display text-sm font-bold text-red-600 dark:text-red-400">
                  Emergency Connection Killswitch
                </div>
                <p className="ody-text-muted mt-1 leading-relaxed">
                  Instantly terminates all outbound connections to your Odysseus PC and all inbound
                  connections to this phone, wipes in-memory session tokens, aborts active streams,
                  and locks every remote Android resource permission to Deny.
                </p>
              </div>
            </div>
            {killswitchActive ? (
              <button
                type="button"
                onClick={onDisarmKillswitch}
                className="px-4 py-2 text-xs font-semibold rounded-lg border border-red-500/50 text-red-600 dark:text-red-400 hover:bg-red-500/10 whitespace-nowrap self-start sm:self-auto"
              >
                Disarm Killswitch
              </button>
            ) : (
              <button
                type="button"
                onClick={onActivateKillswitch}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700 whitespace-nowrap self-start sm:self-auto"
              >
                <ShieldOff className="w-3.5 h-3.5" />
                Activate Killswitch
              </button>
            )}
          </section>
        </div>
      )}

      {/* TAB: BACKGROUND MODEL SERVICE */}
      {tab === 'background' && (
        <div className="space-y-5">
          <section className="rounded-xl ody-surface border ody-border overflow-hidden">
            <div className="px-5 py-4 border-b ody-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-sm font-bold">
                  Model Discovery & Auto-Default Service
                </h2>
                <p className="text-xs ody-text-muted mt-0.5">
                  Automatically refreshes available Odysseus models on your chosen cadence and picks
                  the strongest free models for Chat and Agentic tasks.
                </p>
              </div>
              <button
                type="button"
                onClick={onRefreshModelsNow}
                disabled={modelRefreshState.status === 'refreshing'}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold ody-accent-bg rounded-lg whitespace-nowrap self-start sm:self-auto disabled:opacity-55"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${modelRefreshState.status === 'refreshing' ? 'animate-spin' : ''}`}
                />
                {modelRefreshState.status === 'refreshing' ? 'Refreshing…' : 'Refresh Models Now'}
              </button>
            </div>

            <div className="divide-y ody-border">
              {/* Master Enable/Disable Switch */}
              <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold">Background Refresh Service</div>
                  <p className="text-xs ody-text-muted mt-0.5">
                    When enabled, Odysseus On-the-Fly checks for updated models on schedule and
                    defers automatically to the next successful connection if your PC is offline.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={modelRefreshState.enabled}
                  onClick={onToggleModelRefreshEnabled}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap self-start sm:self-auto ${
                    modelRefreshState.enabled
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                      : 'ody-border ody-surface-muted ody-text-muted'
                  }`}
                >
                  {modelRefreshState.enabled ? 'Enabled' : 'Disabled'}
                </button>
              </div>

              {/* Interval Preset Grid */}
              <div className="px-5 py-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold">Refresh Interval</div>
                    <p className="text-xs ody-text-muted mt-0.5">
                      Choose how often available models are scanned — from once per hour up to never
                      (manual only).
                    </p>
                  </div>
                  <span className="font-mono text-xs ody-accent-text whitespace-nowrap">
                    {modelRefreshState.enabled
                      ? formatRefreshIntervalLabel(modelRefreshState.intervalHours)
                      : 'Service disabled'}
                  </span>
                </div>

                <div
                  className={`grid grid-cols-2 sm:grid-cols-4 gap-2 ${
                    !modelRefreshState.enabled ? 'opacity-50 pointer-events-none' : ''
                  }`}
                >
                  {MODEL_REFRESH_INTERVAL_PRESETS.map((preset) => {
                    const selected = modelRefreshState.intervalHours === preset.hours;
                    return (
                      <button
                        key={preset.hours}
                        type="button"
                        onClick={() => onChangeModelRefreshInterval(preset.hours)}
                        className={`px-3 py-2.5 rounded-lg border text-left transition-all ${
                          selected
                            ? 'border-[var(--ody-accent)] ody-accent-soft font-semibold'
                            : 'ody-border ody-surface-muted hover:brightness-95 dark:hover:brightness-110'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs whitespace-nowrap">{preset.label}</span>
                          {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Auto-Default Free Models Switch */}
              <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold">
                    Auto-Default Chat & Agentic Models to Best Free Model
                  </div>
                  <p className="text-xs ody-text-muted mt-0.5">
                    Ranks local and zero-cost cloud models after every scan and automatically sets
                    the strongest free model as default for Chat and Agentic workflows.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={modelRefreshState.autoApplyDefaults}
                  onClick={onToggleAutoApplyDefaults}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap self-start sm:self-auto ${
                    modelRefreshState.autoApplyDefaults
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                      : 'ody-border ody-surface-muted ody-text-muted'
                  }`}
                >
                  {modelRefreshState.autoApplyDefaults ? 'Enabled' : 'Disabled'}
                </button>
              </div>
            </div>
          </section>

          {/* Live Schedule & Selection Status */}
          <section className="rounded-xl ody-surface border ody-border p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pb-4 border-b ody-border text-xs">
              <div>
                <div className="ody-text-muted">Service State</div>
                <div className="mt-1 font-semibold">
                  {!modelRefreshState.enabled
                    ? 'Disabled'
                    : modelRefreshState.intervalHours <= 0
                      ? 'Manual only (Never)'
                      : modelRefreshState.status === 'refreshing'
                        ? 'Refreshing…'
                        : modelRefreshState.status === 'deferred_until_connect'
                          ? 'Deferred until next PC connection'
                          : 'Scheduled & Active'}
                </div>
              </div>
              <div>
                <div className="ody-text-muted">Last Model Scan</div>
                <div className="mt-1 font-mono tabular-nums">
                  {formatRelativeTime(modelRefreshState.lastRefreshedAt)}
                  {modelRefreshState.totalModelsScanned > 0
                    ? ` (${modelRefreshState.freeModelsFound}/${modelRefreshState.totalModelsScanned} free)`
                    : ''}
                </div>
              </div>
              <div>
                <div className="ody-text-muted">Next Scheduled Scan</div>
                <div className="mt-1 font-mono tabular-nums">
                  {!modelRefreshState.enabled || modelRefreshState.intervalHours <= 0
                    ? 'Manual only'
                    : modelRefreshState.nextScheduledAt
                      ? new Date(modelRefreshState.nextScheduledAt).toLocaleString([], {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })
                      : 'On next successful connection'}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="p-3.5 rounded-lg ody-surface-muted border ody-border">
                <div className="ody-text-muted text-[11px]">Current Free Chat Default</div>
                <div className="mt-1 font-mono font-semibold">
                  {modelRefreshState.bestFreeChat?.modelName || 'Not yet selected'}
                </div>
                <div className="mt-0.5 text-[11px] ody-text-muted">
                  {modelRefreshState.bestFreeChat?.reason || 'Connect to Odysseus to scan models.'}
                </div>
              </div>
              <div className="p-3.5 rounded-lg ody-surface-muted border ody-border">
                <div className="ody-text-muted text-[11px]">Current Free Agentic Default</div>
                <div className="mt-1 font-mono font-semibold">
                  {modelRefreshState.bestFreeAgent?.modelName || 'Not yet selected'}
                </div>
                <div className="mt-0.5 text-[11px] ody-text-muted">
                  {modelRefreshState.bestFreeAgent?.reason || 'Connect to Odysseus to scan models.'}
                </div>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* TAB 0: LOCAL APPEARANCE & PC VISUAL MIRROR */}
      {tab === 'appearance' && (
        <div className="space-y-5">
          {/* Cross-Device Cloud Sync Strip */}
          <section className="rounded-xl ody-surface border ody-border px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <Cloud className="w-4 h-4 ody-accent-text shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="font-semibold">Cross-Device Cloud Sync</span>
                  <span aria-hidden="true" className="ody-text-muted">·</span>
                  <span
                    className={
                      cloudSyncStatus === 'error'
                        ? 'text-amber-600 dark:text-amber-400 font-medium'
                        : cloudSyncStatus === 'synced'
                          ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                          : 'ody-text-muted'
                    }
                  >
                    {cloudSyncStatus === 'syncing'
                      ? 'Syncing…'
                      : cloudSyncStatus === 'error'
                        ? 'Sync paused'
                        : cloudSyncedAt
                          ? `Synced ${formatRelativeTime(cloudSyncedAt)}`
                          : 'Ready'}
                  </span>
                </div>
                <p className="text-[11px] ody-text-muted mt-0.5 leading-relaxed">
                  Syncs PC profiles, failover URLs, appearance overrides, and refresh schedules
                  across your devices. API tokens and bridge secrets stay strictly in device memory.
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={cloudSyncStatus === 'syncing'}
              onClick={() => void onSyncCloudNow()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-medium ody-surface-muted border ody-border rounded-lg hover:brightness-95 dark:hover:brightness-110 whitespace-nowrap self-start sm:self-auto disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${cloudSyncStatus === 'syncing' ? 'animate-spin' : ''}`}
              />
              Sync Preferences Now
            </button>
          </section>

          {/* Source Mode Card */}
          <section className="rounded-xl ody-surface border ody-border p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b ody-border">
              <div>
                <h2 className="font-display text-sm font-bold">
                  Odysseus Visual Synchronization
                </h2>
                <p className="text-xs ody-text-muted mt-0.5">
                  Any customization below applies strictly to Odysseus On-the-Fly on this device
                  and never modifies your main PC’s Odysseus theme settings.
                </p>
              </div>
              {appearance.mode === 'local_override' && (
                <button
                  type="button"
                  onClick={onResetAppearanceToPc}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium ody-surface-muted border ody-border rounded-lg hover:brightness-95 dark:hover:brightness-110 whitespace-nowrap self-start sm:self-auto"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset to Match PC
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={onResetAppearanceToPc}
                className={`p-4 rounded-lg border text-left transition-all ${
                  appearance.mode === 'mirror_pc'
                    ? 'border-[var(--ody-accent)] ody-surface-muted'
                    : 'ody-border hover:bg-black/[0.02] dark:hover:bg-white/[0.03]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold">Mirror PC Odysseus Config</span>
                  {appearance.mode === 'mirror_pc' && (
                    <Check className="w-3.5 h-3.5 ody-accent-text shrink-0" />
                  )}
                </div>
                <p className="mt-1 text-[11px] ody-text-muted">
                  {remoteVisualConfig && remotePresetDef
                    ? `Detected from PC: ${remotePresetDef.label}${remoteVisualConfig.accentHex ? ` · ${remoteVisualConfig.accentHex}` : ''} · ${Math.round(remoteVisualConfig.uiScale * 100)}% scale`
                    : 'Automatically adopts your PC’s theme, accent color, and UI scale once connected.'}
                </p>
              </button>

              <button
                type="button"
                onClick={() =>
                  onUpdateAppearance({
                    mode: 'local_override',
                    override: { ...activeVisualConfig, sourceLabel: 'Local On-the-Fly override' },
                  })
                }
                className={`p-4 rounded-lg border text-left transition-all ${
                  appearance.mode === 'local_override'
                    ? 'border-[var(--ody-accent)] ody-surface-muted'
                    : 'ody-border hover:bg-black/[0.02] dark:hover:bg-white/[0.03]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold">Local On-the-Fly Override</span>
                  {appearance.mode === 'local_override' && (
                    <Check className="w-3.5 h-3.5 ody-accent-text shrink-0" />
                  )}
                </div>
                <p className="mt-1 text-[11px] ody-text-muted">
                  Customize preset, accent color, scale, and density locally without writing to your
                  PC’s <span className="font-mono">user_prefs.json</span>.
                </p>
              </button>
            </div>
          </section>

          {/* Preset Picker */}
          <section className="rounded-xl ody-surface border ody-border p-5 space-y-4">
            <div>
              <h2 className="font-display text-sm font-bold">Odysseus Theme Presets</h2>
              <p className="text-xs ody-text-muted mt-0.5">
                Selecting any preset activates a local override on this device only.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {PRESET_ORDER.map((presetId) => {
                const p = ODYSSEUS_THEME_PRESETS[presetId];
                const isActive = activeVisualConfig.preset === presetId;
                return (
                  <button
                    key={presetId}
                    type="button"
                    onClick={() =>
                      applyLocalOverridePatch({
                        preset: presetId,
                        accentHex: undefined,
                        customVars: undefined,
                      })
                    }
                    className={`p-3.5 rounded-lg border text-left transition-all ${
                      isActive
                        ? 'border-[var(--ody-accent)] ody-surface-muted'
                        : 'ody-border hover:bg-black/[0.02] dark:hover:bg-white/[0.03]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold">{p.label}</span>
                      <div className="flex items-center gap-1 shrink-0" aria-hidden="true">
                        <span
                          className="w-3.5 h-3.5 rounded-sm border border-black/15"
                          style={{ backgroundColor: p.bg }}
                        />
                        <span
                          className="w-3.5 h-3.5 rounded-sm border border-black/15"
                          style={{ backgroundColor: p.surface }}
                        />
                        <span
                          className="w-3.5 h-3.5 rounded-sm border border-black/15"
                          style={{ backgroundColor: p.accent }}
                        />
                      </div>
                    </div>
                    <p className="mt-1.5 text-[11px] ody-text-muted line-clamp-1">
                      {p.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Accent Color, Scale & Density */}
          <section className="rounded-xl ody-surface border ody-border p-5 grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-3">
              <div>
                <h3 className="font-display text-xs font-bold">Accent Color (Local)</h3>
                <p className="text-[11px] ody-text-muted mt-0.5">
                  Override the primary action accent locally while preserving preset contrast.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {ACCENT_SWATCHES.map((swatch) => {
                  const activeHex =
                    activeVisualConfig.accentHex ||
                    ODYSSEUS_THEME_PRESETS[activeVisualConfig.preset].accent;
                  const selected = activeHex.toLowerCase() === swatch.hex.toLowerCase();
                  return (
                    <button
                      key={swatch.hex}
                      type="button"
                      onClick={() => applyLocalOverridePatch({ accentHex: swatch.hex })}
                      className={`inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-xs transition-colors ${
                        selected ? 'border-[var(--ody-accent)] ody-surface-muted font-medium' : 'ody-border'
                      }`}
                    >
                      <span
                        className="w-3 h-3 rounded-full shrink-0"
                        style={{ backgroundColor: swatch.hex }}
                        aria-hidden="true"
                      />
                      <span className="whitespace-nowrap">{swatch.label}</span>
                    </button>
                  );
                })}
                <label className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg border ody-border text-xs cursor-pointer">
                  <input
                    type="color"
                    value={
                      activeVisualConfig.accentHex ||
                      ODYSSEUS_THEME_PRESETS[activeVisualConfig.preset].accent
                    }
                    onChange={(e) => applyLocalOverridePatch({ accentHex: e.target.value })}
                    className="w-4 h-4 bg-transparent border-0 cursor-pointer"
                  />
                  <span>Custom</span>
                </label>
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <h3 className="font-display text-xs font-bold mb-2">UI Scale</h3>
                <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg ody-surface-muted border ody-border">
                  {SCALE_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => applyLocalOverridePatch({ uiScale: opt.value })}
                      className={`px-2.5 py-1 text-xs font-mono tabular-nums rounded-md transition-colors ${
                        Math.abs(activeVisualConfig.uiScale - opt.value) < 0.01
                          ? 'ody-surface font-semibold shadow-xs'
                          : 'ody-text-muted'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <h3 className="font-display text-xs font-bold mb-2">Layout Density</h3>
                <div className="inline-flex items-center gap-1 p-1 rounded-lg ody-surface-muted border ody-border">
                  {(['compact', 'standard', 'comfortable'] as UiDensity[]).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => applyLocalOverridePatch({ density: d })}
                      className={`px-2.5 py-1 text-xs capitalize rounded-md transition-colors ${
                        activeVisualConfig.density === d
                          ? 'ody-surface font-semibold shadow-xs'
                          : 'ody-text-muted'
                      }`}
                    >
                      {d}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* TAB 1: PREFERENCES (REMOTE PC) */}
      {tab === 'prefs' && (
        <section className="rounded-xl ody-surface border ody-border overflow-hidden">
          <div className="px-5 py-3.5 border-b ody-border text-xs ody-text-muted">
            Editing values here writes directly to your PC’s Odysseus{' '}
            <span className="font-mono">/api/prefs/&#123;key&#125;</span>. To style only this app
            locally, use the <strong className="text-[var(--ody-fg)]">Appearance</strong> tab.
          </div>
          {prefs.length === 0 ? (
            <div className="p-10 text-center text-xs ody-text-muted">
              No live preferences loaded yet. Connect to your Odysseus PC and sync.
            </div>
          ) : (
            <div className="divide-y ody-border">
              {prefs.map((pref) => {
                const isBool = typeof pref.value === 'boolean';
                const currentText = editedPrefs[pref.key] ?? String(pref.value ?? '');
                const isDirty =
                  !isBool &&
                  editedPrefs[pref.key] !== undefined &&
                  editedPrefs[pref.key] !== String(pref.value ?? '');

                return (
                  <div
                    key={pref.key}
                    className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="font-mono text-xs font-medium">{pref.key}</div>
                      <div className="text-[11px] ody-text-muted mt-0.5">
                        PUT /api/prefs/{pref.key}
                      </div>
                    </div>

                    {isBool ? (
                      <button
                        type="button"
                        disabled={savingKey === pref.key}
                        onClick={() => handleSaveBooleanPref(pref)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap self-start sm:self-auto ${
                          pref.value
                            ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                            : 'ody-border ody-surface-muted ody-text-muted'
                        }`}
                      >
                        {savingKey === pref.key ? 'Updating…' : pref.value ? 'Enabled' : 'Disabled'}
                      </button>
                    ) : (
                      <div className="flex items-center gap-2 w-full sm:w-auto">
                        <input
                          type="text"
                          value={currentText}
                          onChange={(e) =>
                            setEditedPrefs((prev) => ({ ...prev, [pref.key]: e.target.value }))
                          }
                          className="flex-1 sm:w-60 px-2.5 py-1.5 font-mono text-xs rounded-lg ody-surface-muted border ody-border focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={!isDirty || savingKey === pref.key}
                          onClick={() => handleSaveTextPref(pref)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold ody-accent-bg disabled:opacity-40 rounded-lg whitespace-nowrap"
                        >
                          <Save className="w-3 h-3" />
                          Save
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB 2: ENDPOINT MAPPING & TOKENS */}
      {tab === 'endpoints' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <section className="xl:col-span-7 rounded-xl ody-surface border ody-border p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-sm font-bold">FastAPI Route Overrides</h2>
                <p className="text-xs ody-text-muted mt-0.5">
                  Customize endpoint paths if your local Odysseus commit uses modified routes.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEndpoints({ ...DEFAULT_ENDPOINTS })}
                className="inline-flex items-center gap-1 text-xs ody-text-muted hover:opacity-100 whitespace-nowrap"
              >
                <RotateCcw className="w-3 h-3" />
                Reset Defaults
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {(Object.keys(DEFAULT_ENDPOINTS) as Array<keyof EndpointOverrides>).map((key) => (
                <div key={key}>
                  <label className="block text-[11px] font-medium ody-text-muted mb-1">{key}</label>
                  <input
                    type="text"
                    value={endpoints[key]}
                    onChange={(e) => {
                      setEndpoints((prev) => ({ ...prev, [key]: e.target.value }));
                      setEndpointsSaved(false);
                    }}
                    className="w-full px-2.5 py-1.5 font-mono text-xs rounded-lg ody-surface-muted border ody-border focus:outline-none"
                  />
                </div>
              ))}
            </div>

            <div className="flex items-center justify-end gap-3 pt-2 border-t ody-border">
              {endpointsSaved && (
                <span className="text-xs text-emerald-600 dark:text-emerald-400">
                  Route map saved to profile
                </span>
              )}
              <button
                type="button"
                onClick={() => {
                  onSaveEndpoints(endpoints);
                  setEndpointsSaved(true);
                }}
                className="px-4 py-2 text-xs font-semibold ody-accent-bg rounded-lg"
              >
                Save Route Map
              </button>
            </div>
          </section>

          <section className="xl:col-span-5 rounded-xl ody-surface border ody-border overflow-hidden self-start">
            <div className="px-5 py-4 border-b ody-border">
              <h2 className="font-display text-sm font-bold">Synced API Tokens</h2>
              <p className="text-xs ody-text-muted mt-0.5">
                Inventory reported by <span className="font-mono">/api/tokens</span> (prefixes only)
              </p>
            </div>
            {tokens.length === 0 ? (
              <div className="p-6 text-xs ody-text-muted">
                No token records returned. Token management may require an admin session inside
                Odysseus.
              </div>
            ) : (
              <div className="divide-y ody-border">
                {tokens.map((tok) => (
                  <div key={tok.id} className="px-5 py-3.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">{tok.name}</span>
                      <span className="font-mono text-[11px] ody-text-muted">{tok.prefix}</span>
                    </div>
                    <div className="mt-1 text-[11px] ody-text-muted tabular-nums">
                      Scopes: {tok.scopes.join(', ')} · Last used {formatRelativeTime(tok.lastUsedAt)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 3: API INSPECTOR */}
      {tab === 'inspector' && (
        <section className="rounded-xl ody-surface border ody-border p-5 space-y-4">
          <form onSubmit={handleRunInspector} className="space-y-3">
            <div className="flex flex-col sm:flex-row gap-2.5">
              <select
                value={reqMethod}
                onChange={(e) =>
                  setReqMethod(e.target.value as 'GET' | 'POST' | 'PUT' | 'DELETE')
                }
                className="px-3 py-2 font-mono text-xs font-semibold rounded-lg ody-surface-muted border ody-border sm:w-28"
              >
                <option value="GET">GET</option>
                <option value="POST">POST</option>
                <option value="PUT">PUT</option>
                <option value="DELETE">DELETE</option>
              </select>
              <input
                type="text"
                value={reqPath}
                onChange={(e) => setReqPath(e.target.value)}
                placeholder="/api/auth/settings"
                className="flex-1 px-3 py-2 font-mono text-xs rounded-lg ody-surface-muted border ody-border focus:outline-none"
              />
              <button
                type="submit"
                disabled={inspecting}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold ody-accent-bg rounded-lg whitespace-nowrap disabled:opacity-50"
              >
                <Play className="w-3.5 h-3.5" />
                {inspecting ? 'Sending…' : 'Send Request'}
              </button>
            </div>

            {(reqMethod === 'POST' || reqMethod === 'PUT') && (
              <div>
                <label className="block text-[11px] font-medium ody-text-muted mb-1">
                  JSON Body
                </label>
                <textarea
                  rows={4}
                  value={reqBody}
                  onChange={(e) => setReqBody(e.target.value)}
                  className="w-full px-3 py-2 font-mono text-xs rounded-lg ody-surface-muted border ody-border focus:outline-none"
                />
              </div>
            )}
          </form>

          {inspectResult && (
            <div className="pt-4 border-t ody-border space-y-2">
              <div className="flex items-center gap-3 text-xs tabular-nums">
                <span
                  className={
                    inspectResult.ok
                      ? 'font-mono font-semibold text-emerald-600 dark:text-emerald-400'
                      : 'font-mono font-semibold text-red-600 dark:text-red-400'
                  }
                >
                  HTTP {inspectResult.status || 'ERR'}
                </span>
                <span className="ody-text-muted">·</span>
                <span className="font-mono ody-text-muted">{inspectResult.latencyMs} ms</span>
                {inspectResult.error && (
                  <>
                    <span className="ody-text-muted">·</span>
                    <span className="text-red-600 dark:text-red-400">{inspectResult.error}</span>
                  </>
                )}
              </div>
              <pre className="p-4 rounded-lg ody-surface-muted border ody-border font-mono text-xs overflow-x-auto max-h-96">
                {typeof inspectResult.data === 'string'
                  ? inspectResult.data
                  : JSON.stringify(inspectResult.data, null, 2)}
              </pre>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
