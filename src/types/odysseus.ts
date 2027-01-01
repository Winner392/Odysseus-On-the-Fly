export type TransportMode = 'direct' | 'relay' | 'sandbox';
export type AuthMode = 'token' | 'cookie' | 'none';
export type ActiveRouteMode =
  | 'direct_http'
  | 'direct_https'
  | 'tunnel_failover'
  | 'relay'
  | 'sandbox';

export type NavSection =
  | 'overview'
  | 'chat'
  | 'tasks'
  | 'models'
  | 'skills'
  | 'documents'
  | 'bridge'
  | 'config';

export type OdysseusThemePresetId =
  | 'dark'
  | 'midnight'
  | 'claude'
  | 'gpt'
  | 'eclipse'
  | 'terminal'
  | 'light'
  | 'paper'
  | 'lavender';

export type UiDensity = 'compact' | 'standard' | 'comfortable';

export interface OdysseusVisualConfig {
  preset: OdysseusThemePresetId;
  accentHex?: string;
  uiScale: number; // e.g., 0.9, 0.95, 1.0, 1.05, 1.1
  density: UiDensity;
  sourceLabel?: string;
  customVars?: Partial<{
    bg: string;
    surface: string;
    surfaceMuted: string;
    border: string;
    fg: string;
    fgMuted: string;
  }>;
}

export interface LocalAppearanceState {
  mode: 'mirror_pc' | 'local_override';
  override: OdysseusVisualConfig;
}

export interface EndpointOverrides {
  health: string;
  authStatus: string;
  authLogin: string;
  settings: string;
  models: string;
  cookbook: string;
  sessions: string;
  chatStream: string;
  openAiChat: string;
  tasks: string;
  todos: string;
  skills: string;
  documents: string;
  notes: string;
  memory: string;
  mcpServers: string;
  prefs: string;
  tokens: string;
}

export const DEFAULT_ENDPOINTS: EndpointOverrides = {
  health: '/api/health',
  authStatus: '/api/auth/status',
  authLogin: '/api/auth/login',
  settings: '/api/auth/settings',
  models: '/api/models',
  cookbook: '/api/cookbook',
  sessions: '/api/sessions',
  chatStream: '/api/chat_stream',
  openAiChat: '/v1/chat/completions',
  tasks: '/api/tasks',
  todos: '/api/todos',
  skills: '/api/skills',
  documents: '/api/documents',
  notes: '/api/notes',
  memory: '/api/memory',
  mcpServers: '/api/mcp/servers',
  prefs: '/api/prefs',
  tokens: '/api/tokens',
};

export interface InstanceProfile {
  id: string;
  name: string;
  baseUrl: string;
  transport: TransportMode;
  authMode?: AuthMode;
  fallbackTunnelUrl?: string;
  autoFailover?: boolean;
  useServerDefault?: boolean;
  syncIntervalSec: number;
  endpoints: EndpointOverrides;
}

export interface CloudSyncedSettingsPayload {
  activeProfileId: string;
  profiles: InstanceProfile[];
  appearance: LocalAppearanceState;
  modelRefreshPrefs: {
    enabled: boolean;
    autoApplyDefaults: boolean;
    intervalHours: number;
  };
  bridgePrefs: {
    deviceName: string;
    mcpEnabled: boolean;
    commandTimeoutSec: number;
    defaultPolicyOnGrant: RemotePermissionPolicy;
  };
  updatedAtIso?: string | null;
}

export interface OdysseusMessage {
  id: string;
  role: 'user' | 'assistant' | 'system' | 'tool';
  content: string;
  timestamp: string;
  model?: string;
}

export interface OdysseusSession {
  id: string;
  title: string;
  model: string;
  messageCount: number;
  updatedAt: string;
  messages?: OdysseusMessage[];
}

export interface OdysseusTask {
  id: string;
  name: string;
  prompt: string;
  schedule: string;
  enabled: boolean;
  status: 'idle' | 'running' | 'completed' | 'failed';
  lastRunAt: string | null;
  lastOutput?: string;
  model?: string;
}

export interface OdysseusModel {
  id: string;
  name: string;
  provider: string;
  backend: 'local' | 'cloud';
  isFree?: boolean;
  pricingLabel?: string;
  parameterBillions?: number;
  supportsTools?: boolean;
  supportsReasoning?: boolean;
  isEmbedding?: boolean;
  size?: string;
  quantization?: string;
  contextLength?: number;
  status: 'loaded' | 'available' | 'downloading';
}

export interface RankedModelPick {
  modelId: string;
  modelName: string;
  score: number;
  reason: string;
  costTier: 'Free (Local)' | 'Free (Cloud)';
}

export interface ModelRefreshServiceState {
  enabled: boolean;
  autoApplyDefaults: boolean;
  intervalHours: number;
  lastRefreshedAt: string | null;
  nextScheduledAt: string | null;
  pendingOnNextConnect: boolean;
  status: 'idle' | 'refreshing' | 'deferred_until_connect' | 'ready' | 'error';
  lastError: string | null;
  bestFreeChat: RankedModelPick | null;
  bestFreeAgent: RankedModelPick | null;
  totalModelsScanned: number;
  freeModelsFound: number;
}

export interface OdysseusSkill {
  id: string;
  name: string;
  description: string;
  content: string;
  updatedAt: string;
  scope?: string;
}

export interface OdysseusDocument {
  id: string;
  title: string;
  format: 'markdown' | 'html' | 'csv' | 'text';
  content: string;
  updatedAt: string;
  wordCount: number;
}

export interface OdysseusNote {
  id: string;
  title: string;
  body: string;
  pinned?: boolean;
  updatedAt: string;
}

export interface OdysseusMemoryEntry {
  id: string;
  namespace: string;
  content: string;
  createdAt: string;
}

export interface OdysseusMcpServer {
  id: string;
  name: string;
  command: string;
  transport: string;
  enabled: boolean;
  toolCount: number;
  status: 'connected' | 'disconnected' | 'error';
}

export interface OdysseusPref {
  key: string;
  value: unknown;
  category: string;
}

export interface OdysseusTokenInfo {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  scopes: string[];
}

export interface SyncModuleReport {
  key: string;
  label: string;
  endpoint: string;
  status: 'ok' | 'unavailable' | 'auth_required' | 'error' | 'idle';
  httpStatus?: number;
  itemCount: number;
  latencyMs?: number;
  message?: string;
  syncedAt: string | null;
}

export interface QueuedMutation {
  id: string;
  label: string;
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  body?: unknown;
  createdAt: string;
}

export interface SyncLogEntry {
  id: string;
  timestamp: string;
  action: string;
  endpoint: string;
  status: 'ok' | 'error' | 'queued';
  detail: string;
  latencyMs?: number;
}

export interface WorkspaceSnapshot {
  syncedAt: string | null;
  settings: Record<string, unknown>;
  models: OdysseusModel[];
  sessions: OdysseusSession[];
  tasks: OdysseusTask[];
  skills: OdysseusSkill[];
  documents: OdysseusDocument[];
  notes: OdysseusNote[];
  memory: OdysseusMemoryEntry[];
  mcpServers: OdysseusMcpServer[];
  prefs: OdysseusPref[];
  tokens: OdysseusTokenInfo[];
  moduleReports: SyncModuleReport[];
}

export const EMPTY_SNAPSHOT: WorkspaceSnapshot = {
  syncedAt: null,
  settings: {},
  models: [],
  sessions: [],
  tasks: [],
  skills: [],
  documents: [],
  notes: [],
  memory: [],
  mcpServers: [],
  prefs: [],
  tokens: [],
  moduleReports: [],
};

export interface ServerRelayConfig {
  hasServerDefault: boolean;
  defaultOrigin: string | null;
  hasServerToken: boolean;
}

export type AndroidResourceKey =
  | 'geolocation'
  | 'camera'
  | 'microphone'
  | 'notifications'
  | 'clipboard'
  | 'storage'
  | 'sensors';

export type AndroidOsState = 'granted' | 'prompt' | 'denied' | 'unsupported';
export type RemotePermissionPolicy = 'deny' | 'ask' | 'allow';

export interface AndroidPermissionRecord {
  key: AndroidResourceKey;
  label: string;
  androidPermission: string;
  description: string;
  osState: AndroidOsState;
  remotePolicy: RemotePermissionPolicy;
  updatedAt: string;
  lastError?: string | null;
}

export type InboundAction =
  | 'app.ping'
  | 'app.navigate'
  | 'app.open_chat'
  | 'device.location'
  | 'device.camera_snapshot'
  | 'device.microphone_sample'
  | 'device.clipboard_read'
  | 'device.clipboard_write'
  | 'device.sensors'
  | 'device.files_list'
  | 'device.notify';

export interface InboundBridgeConfig {
  enabled: boolean;
  deviceName: string;
  mcpEnabled: boolean;
  commandTimeoutSec: number;
  defaultPolicyOnGrant: RemotePermissionPolicy;
}

export interface InboundBridgeSession {
  deviceId: string;
  deviceSecret: string;
  pcToken: string;
  pcTokenPrefix: string;
  hasStaticServerToken: boolean;
  endpoints: {
    baseUrl: string;
    status: string;
    permissions: string;
    command: string;
    mcp: string;
  };
}

export interface InboundCommandEvent {
  commandId: string;
  action: InboundAction;
  requiredResource: AndroidResourceKey | null;
  requiresConfirmation: boolean;
  requester: string;
  params: Record<string, unknown>;
  requestedAt: string;
}

export interface InboundActivityEntry {
  id: string;
  timestamp: string;
  action: string;
  requester: string;
  resource: AndroidResourceKey | null;
  outcome: 'allowed' | 'denied' | 'error' | 'blocked_killswitch';
  detail: string;
}
