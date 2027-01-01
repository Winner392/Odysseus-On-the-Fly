import React, { useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  SlidersHorizontal,
  Smartphone,
} from 'lucide-react';
import {
  AndroidPermissionRecord,
  AndroidResourceKey,
  InboundActivityEntry,
  InboundBridgeConfig,
  InboundBridgeSession,
  RemotePermissionPolicy,
} from '../../types/odysseus';
import {
  ANDROID_RESOURCES,
  detectDeviceEnvironment,
  getGrantedLocalFiles,
} from '../../services/androidPermissions';
import { testInboundPcCommand } from '../../services/inboundBridgeClient';
import { formatRelativeTime } from '../../utils/format';

interface DeviceBridgeViewProps {
  killswitchActive: boolean;
  bridgeConfig: InboundBridgeConfig;
  bridgeSession: InboundBridgeSession | null;
  bridgeStreamState: 'offline' | 'connecting' | 'live' | 'error';
  bridgeError: string | null;
  permissions: Record<AndroidResourceKey, AndroidPermissionRecord>;
  activityLog: InboundActivityEntry[];
  onToggleBridgeEnabled: () => void;
  onRotatePcToken: () => Promise<void>;
  onRequestAndroidPermission: (key: AndroidResourceKey) => Promise<void>;
  onRefreshAndroidPermissions: () => Promise<void>;
  onUpdateRemotePolicy: (key: AndroidResourceKey, policy: RemotePermissionPolicy) => void;
  onRevokeAllRemotePolicies: () => void;
  onTestLocalResource: (key: AndroidResourceKey) => Promise<{ ok: boolean; summary: string }>;
  onOpenInboundSettings: () => void;
  onActivateKillswitch: () => void;
  onDisarmKillswitch: () => void;
}

const TEST_ACTIONS: Array<{ action: string; label: string }> = [
  { action: 'app.ping', label: 'app.ping (Health)' },
  { action: 'device.location', label: 'device.location (GPS)' },
  { action: 'device.sensors', label: 'device.sensors (Motion)' },
  { action: 'device.notify', label: 'device.notify (Notification)' },
  { action: 'device.clipboard_read', label: 'device.clipboard_read' },
  { action: 'device.files_list', label: 'device.files_list (SAF)' },
  { action: 'device.camera_snapshot', label: 'device.camera_snapshot' },
];

export function DeviceBridgeView({
  killswitchActive,
  bridgeConfig,
  bridgeSession,
  bridgeStreamState,
  bridgeError,
  permissions,
  activityLog,
  onToggleBridgeEnabled,
  onRotatePcToken,
  onRequestAndroidPermission,
  onRefreshAndroidPermissions,
  onUpdateRemotePolicy,
  onRevokeAllRemotePolicies,
  onTestLocalResource,
  onOpenInboundSettings,
  onActivateKillswitch,
  onDisarmKillswitch,
}: DeviceBridgeViewProps) {
  const env = detectDeviceEnvironment();
  const [showToken, setShowToken] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [grantingKey, setGrantingKey] = useState<AndroidResourceKey | null>(null);
  const [localTestOutput, setLocalTestOutput] = useState<Record<string, { ok: boolean; summary: string }>>({});
  const [testAction, setTestAction] = useState<string>('app.ping');
  const [runningSelfTest, setRunningSelfTest] = useState(false);
  const [selfTestResult, setSelfTestResult] = useState<{
    ok: boolean;
    status: number;
    data: unknown;
  } | null>(null);

  const grantedAndroidCount = ANDROID_RESOURCES.filter(
    (r) => permissions[r.key]?.osState === 'granted'
  ).length;
  const remoteEnabledCount = ANDROID_RESOURCES.filter(
    (r) =>
      permissions[r.key]?.osState === 'granted' && permissions[r.key]?.remotePolicy !== 'deny'
  ).length;

  const copyText = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // Ignore clipboard write failure
    }
  };

  const handleGrant = async (key: AndroidResourceKey) => {
    setGrantingKey(key);
    await onRequestAndroidPermission(key);
    setGrantingKey(null);
  };

  const handleRunSelfTest = async () => {
    if (!bridgeSession) return;
    setRunningSelfTest(true);
    const params =
      testAction === 'device.notify'
        ? { title: 'Odysseus PC Test', body: 'Inbound bridge permission check succeeded.' }
        : {};
    const res = await testInboundPcCommand(bridgeSession.pcToken, testAction, params);
    setSelfTestResult(res);
    setRunningSelfTest(false);
  };

  const curlSnippet = bridgeSession
    ? `curl -X POST "${bridgeSession.endpoints.command}" \\\n  -H "Authorization: Bearer ${showToken ? bridgeSession.pcToken : '<YOUR_ODF_TOKEN>'}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"action":"app.ping","requester":"Odysseus PC"}'`
    : '';

  const mcpSnippet = bridgeSession
    ? JSON.stringify(
        {
          name: 'odysseus-phone-bridge',
          transport: 'http',
          url: bridgeSession.endpoints.mcp,
          headers: {
            Authorization: `Bearer ${showToken ? bridgeSession.pcToken : '<YOUR_ODF_TOKEN>'}`,
          },
        },
        null,
        2
      )
    : '';

  const grantedFiles = getGrantedLocalFiles();

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold">
            Phone Bridge & Android Permissions
          </h1>
          <p className="text-xs ody-text-muted mt-1">
            Allow your Odysseus PC to connect back to this device while requiring explicit Android
            OS and remote access permissions for every local resource.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenInboundSettings}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium ody-surface-muted border ody-border rounded-lg hover:brightness-95 dark:hover:brightness-110 whitespace-nowrap"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Endpoint Settings
          </button>
          <button
            type="button"
            disabled={killswitchActive}
            onClick={onToggleBridgeEnabled}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap disabled:opacity-50 ${
              bridgeConfig.enabled && !killswitchActive
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                : 'ody-accent-bg border-transparent'
            }`}
          >
            {bridgeConfig.enabled && !killswitchActive
              ? 'Endpoint Active (Turn Off)'
              : 'Enable Inbound Endpoint'}
          </button>
        </div>
      </div>

      {/* Killswitch Notice if active */}
      {killswitchActive && (
        <section className="rounded-xl border border-red-500/40 bg-red-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <ShieldOff className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
            <div className="text-xs">
              <div className="font-semibold text-red-600 dark:text-red-400">
                Emergency Killswitch Engaged
              </div>
              <p className="ody-text-muted mt-0.5">
                All inbound and outbound remote connections have been terminated, tokens wiped, and
                remote resource policies locked to Deny.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onDisarmKillswitch}
            className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700 whitespace-nowrap self-start sm:self-auto"
          >
            Disarm Killswitch
          </button>
        </section>
      )}

      {/* Status KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl ody-surface border ody-border p-4">
          <div className="text-[11px] ody-text-muted">Inbound Endpoint</div>
          <div className="mt-1.5 font-display text-base font-bold">
            {killswitchActive
              ? 'Terminated'
              : !bridgeConfig.enabled
                ? 'Disabled'
                : bridgeStreamState === 'live'
                  ? 'Listening Live'
                  : bridgeStreamState === 'connecting'
                    ? 'Connecting…'
                    : 'Offline'}
          </div>
          <div className="mt-1 text-[11px] ody-text-muted truncate">
            {bridgeError || (bridgeConfig.mcpEnabled ? 'REST + MCP JSON-RPC' : 'REST Command API only')}
          </div>
        </div>

        <div className="rounded-xl ody-surface border ody-border p-4">
          <div className="text-[11px] ody-text-muted">Device Environment</div>
          <div className="mt-1.5 font-display text-base font-bold flex items-center gap-1.5">
            <Smartphone className="w-4 h-4 ody-accent-text shrink-0" />
            <span className="truncate">{bridgeConfig.deviceName || env.suggestedDeviceName}</span>
          </div>
          <div className="mt-1 text-[11px] ody-text-muted">
            {env.isAndroid ? 'Android Runtime' : env.platform.toUpperCase()} ·{' '}
            {env.isSecureContext ? 'HTTPS Secure Context' : 'HTTPS required for hardware'}
          </div>
        </div>

        <div className="rounded-xl ody-surface border ody-border p-4">
          <div className="text-[11px] ody-text-muted">Android OS Permissions</div>
          <div className="mt-1.5 font-display text-base font-bold tabular-nums">
            {grantedAndroidCount} / {ANDROID_RESOURCES.length} granted
          </div>
          <div className="mt-1 text-[11px] ody-text-muted">
            Required before local or remote access
          </div>
        </div>

        <div className="rounded-xl ody-surface border ody-border p-4">
          <div className="text-[11px] ody-text-muted">Remote PC Exposure</div>
          <div className="mt-1.5 font-display text-base font-bold tabular-nums">
            {remoteEnabledCount} resource{remoteEnabledCount === 1 ? '' : 's'} allowed
          </div>
          <div className="mt-1 text-[11px] ody-text-muted">
            All other resources locked to Deny
          </div>
        </div>
      </section>

      {/* Endpoint Credentials & Connection Details */}
      <section className="rounded-xl ody-surface border ody-border overflow-hidden">
        <div className="px-5 py-4 border-b ody-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-sm font-bold">
              Inbound Odysseus PC Connection Endpoint
            </h2>
            <p className="text-xs ody-text-muted mt-0.5">
              Point an Odysseus PC Skill, MCP tool, or HTTP client at these routes using your
              Bearer token.
            </p>
          </div>
          {bridgeSession && !killswitchActive && (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void onRotatePcToken()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium ody-surface-muted border ody-border rounded-lg hover:brightness-95 dark:hover:brightness-110 whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Rotate Token
              </button>
              <button
                type="button"
                onClick={onActivateKillswitch}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700 whitespace-nowrap"
              >
                <ShieldOff className="w-3.5 h-3.5" />
                Killswitch
              </button>
            </div>
          )}
        </div>

        {!bridgeSession || !bridgeConfig.enabled || killswitchActive ? (
          <div className="p-6 text-xs ody-text-muted flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              {killswitchActive
                ? 'Disarm the Emergency Killswitch first, then enable the inbound endpoint when you are ready for Odysseus PC to reconnect.'
                : 'The inbound PC endpoint is currently disabled. Enable it to generate a live session endpoint and Bearer token for your Odysseus PC.'}
            </div>
            {!killswitchActive && (
              <button
                type="button"
                onClick={onToggleBridgeEnabled}
                className="px-4 py-2 text-xs font-semibold ody-accent-bg rounded-lg whitespace-nowrap self-start sm:self-auto"
              >
                Enable Endpoint
              </button>
            )}
          </div>
        ) : (
          <div className="p-5 space-y-5">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
              <div className="space-y-2.5">
                {[
                  { id: 'cmd', label: 'POST Command Endpoint', url: bridgeSession.endpoints.command },
                  { id: 'mcp', label: 'POST MCP JSON-RPC Endpoint', url: bridgeSession.endpoints.mcp },
                  { id: 'status', label: 'GET Status & Capabilities', url: bridgeSession.endpoints.status },
                ].map((ep) => (
                  <div
                    key={ep.id}
                    className="p-3 rounded-lg ody-surface-muted border ody-border flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] ody-text-muted">{ep.label}</div>
                      <div className="font-mono text-xs truncate mt-0.5">{ep.url}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void copyText(ep.id, ep.url)}
                      className="p-1.5 rounded-md ody-surface border ody-border hover:brightness-95 shrink-0"
                      aria-label={`Copy ${ep.label}`}
                    >
                      {copiedId === ep.id ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                ))}
              </div>

              <div className="space-y-3">
                <div className="p-3.5 rounded-lg ody-surface-muted border ody-border space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] ody-text-muted">
                      Inbound PC Bearer Token (memory-only)
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setShowToken((v) => !v)}
                        className="p-1 rounded ody-text-muted hover:opacity-100"
                        aria-label={showToken ? 'Hide token' : 'Reveal token'}
                      >
                        {showToken ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => void copyText('token', bridgeSession.pcToken)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded ody-surface border ody-border text-[11px] font-medium whitespace-nowrap"
                      >
                        {copiedId === 'token' ? (
                          <Check className="w-3 h-3 text-emerald-500" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        Copy Token
                      </button>
                    </div>
                  </div>
                  <div className="font-mono text-xs break-all">
                    {showToken ? bridgeSession.pcToken : `${bridgeSession.pcTokenPrefix}••••••••••••••••••••••••`}
                  </div>
                  {bridgeSession.hasStaticServerToken && (
                    <div className="text-[11px] text-emerald-600 dark:text-emerald-400">
                      Server secret ODYSSEUS_INBOUND_TOKEN is also active.
                    </div>
                  )}
                </div>

                {/* Live Endpoint Round-Trip Verification */}
                <div className="p-3.5 rounded-lg ody-surface-muted border ody-border space-y-2.5">
                  <div className="text-[11px] font-semibold">
                    Verify Inbound Endpoint (Live Authenticated Call)
                  </div>
                  <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                    <select
                      value={testAction}
                      onChange={(e) => setTestAction(e.target.value)}
                      className="flex-1 min-w-0 px-2.5 py-1.5 font-mono text-xs rounded-lg ody-surface border ody-border"
                    >
                      {TEST_ACTIONS.map((item) => (
                        <option key={item.action} value={item.action}>
                          {item.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={runningSelfTest || bridgeStreamState !== 'live'}
                      onClick={() => void handleRunSelfTest()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold ody-accent-bg rounded-lg whitespace-nowrap disabled:opacity-50"
                    >
                      <Play className="w-3.5 h-3.5" />
                      {runningSelfTest ? 'Testing…' : 'Send PC Test'}
                    </button>
                  </div>
                  {selfTestResult && (
                    <div className="pt-2 border-t ody-border space-y-1.5">
                      <div
                        className={`font-mono text-[11px] font-semibold ${
                          selfTestResult.ok
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        HTTP {selfTestResult.status} · {selfTestResult.ok ? 'Allowed & Returned' : 'Blocked by Permission Gate'}
                      </div>
                      <pre className="p-2.5 rounded ody-surface border ody-border font-mono text-[11px] overflow-x-auto max-h-36">
                        {JSON.stringify(selfTestResult.data, null, 2)}
                      </pre>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Copyable Snippets */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2 border-t ody-border text-xs">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[11px] font-semibold ody-text-muted">
                    Quick Test from PC Terminal (curl)
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyText('curl', curlSnippet)}
                    className="inline-flex items-center gap-1 text-[11px] ody-accent-text hover:underline whitespace-nowrap"
                  >
                    {copiedId === 'curl' ? 'Copied' : 'Copy curl'}
                  </button>
                </div>
                <pre className="p-3 rounded-lg ody-surface-muted border ody-border font-mono text-[11px] overflow-x-auto">
                  {curlSnippet}
                </pre>
              </div>
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[11px] font-semibold ody-text-muted">
                    Odysseus PC MCP Tool Definition
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyText('mcp-json', mcpSnippet)}
                    className="inline-flex items-center gap-1 text-[11px] ody-accent-text hover:underline whitespace-nowrap"
                  >
                    {copiedId === 'mcp-json' ? 'Copied' : 'Copy MCP JSON'}
                  </button>
                </div>
                <pre className="p-3 rounded-lg ody-surface-muted border ody-border font-mono text-[11px] overflow-x-auto">
                  {mcpSnippet}
                </pre>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Android OS Permissions & Remote PC Policy Matrix */}
      <section className="rounded-xl ody-surface border ody-border overflow-hidden">
        <div className="px-5 py-4 border-b ody-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-sm font-bold flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 ody-accent-text" />
              Android Local Resource Permissions
            </h2>
            <p className="text-xs ody-text-muted mt-0.5">
              Android runtime permission must be granted on the phone first. Remote PC access
              defaults to Deny and is enforced by both the server and the phone.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void onRefreshAndroidPermissions()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium ody-surface-muted border ody-border rounded-lg hover:brightness-95 dark:hover:brightness-110 whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Re-check Android
            </button>
            <button
              type="button"
              onClick={onRevokeAllRemotePolicies}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-red-500/30 text-red-600 dark:text-red-400 hover:bg-red-500/10 whitespace-nowrap"
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              Lock All Remote to Deny
            </button>
          </div>
        </div>

        <div className="divide-y ody-border">
          {ANDROID_RESOURCES.map((meta) => {
            const rec = permissions[meta.key];
            const isGranted = rec?.osState === 'granted';
            const isDenied = rec?.osState === 'denied';
            const isUnsupported = rec?.osState === 'unsupported';
            const localRes = localTestOutput[meta.key];

            return (
              <div
                key={meta.key}
                className="px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold">{meta.label}</span>
                    <span className="font-mono text-[11px] ody-text-muted">
                      {meta.androidPermission}
                    </span>
                  </div>
                  <p className="text-xs ody-text-muted">{meta.description}</p>
                  {meta.key === 'storage' && grantedFiles.length > 0 && (
                    <div className="text-[11px] ody-accent-text font-mono">
                      Shared SAF files: {grantedFiles.map((f) => f.name).join(', ')}
                    </div>
                  )}
                  {rec?.lastError && (
                    <div className="text-[11px] text-amber-600 dark:text-amber-400">
                      {rec.lastError}
                    </div>
                  )}
                  {localRes && (
                    <div
                      className={`text-[11px] font-mono ${
                        localRes.ok
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {localRes.summary}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  {/* Layer 1: Android OS Grant */}
                  <div className="flex items-center gap-2">
                    <span
                      className={`text-[11px] font-medium whitespace-nowrap ${
                        isGranted
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : isDenied
                            ? 'text-red-600 dark:text-red-400'
                            : 'ody-text-muted'
                      }`}
                    >
                      {isGranted
                        ? 'Android Granted'
                        : isDenied
                          ? 'Denied in Android'
                          : isUnsupported
                            ? 'Unavailable'
                            : 'Not Granted'}
                    </span>
                    <button
                      type="button"
                      disabled={isUnsupported || grantingKey === meta.key}
                      onClick={() => void handleGrant(meta.key)}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg ody-surface-muted border ody-border hover:brightness-95 dark:hover:brightness-110 whitespace-nowrap disabled:opacity-45"
                    >
                      {grantingKey === meta.key
                        ? 'Requesting…'
                        : meta.key === 'storage'
                          ? isGranted
                            ? 'Change Files'
                            : 'Select Files'
                          : isGranted
                            ? 'Re-verify'
                            : 'Grant in Android'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await onTestLocalResource(meta.key);
                        setLocalTestOutput((prev) => ({ ...prev, [meta.key]: res }));
                      }}
                      className="px-2.5 py-1.5 text-xs font-medium rounded-lg border ody-border ody-text-muted hover:opacity-100 whitespace-nowrap"
                    >
                      Test Local
                    </button>
                  </div>

                  {/* Layer 2: Remote Odysseus PC Access Policy */}
                  <div className="flex items-center gap-1.5 pl-0 lg:pl-2 lg:border-l ody-border">
                    <label
                      htmlFor={`policy-${meta.key}`}
                      className="text-[11px] ody-text-muted whitespace-nowrap"
                    >
                      Remote PC:
                    </label>
                    <select
                      id={`policy-${meta.key}`}
                      disabled={!isGranted || killswitchActive}
                      value={isGranted ? rec.remotePolicy : 'deny'}
                      onChange={(e) =>
                        onUpdateRemotePolicy(meta.key, e.target.value as RemotePermissionPolicy)
                      }
                      className="px-2.5 py-1.5 text-xs rounded-lg ody-surface-muted border ody-border disabled:opacity-45"
                    >
                      <option value="deny">Deny</option>
                      <option value="ask">Ask every time</option>
                      <option value="allow">Allow (when granted)</option>
                    </select>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Recent Inbound PC Activity */}
      <section className="rounded-xl ody-surface border ody-border overflow-hidden">
        <div className="px-5 py-3.5 border-b ody-border flex items-center justify-between gap-2">
          <h2 className="font-display text-sm font-bold">Inbound PC Interaction Log</h2>
          <span className="font-mono text-[11px] ody-text-muted tabular-nums">
            {activityLog.length} event{activityLog.length === 1 ? '' : 's'}
          </span>
        </div>

        {activityLog.length === 0 ? (
          <div className="p-8 text-center text-xs ody-text-muted">
            No inbound commands received from Odysseus PC yet. Use “Send PC Test” above or call the
            endpoint from your PC.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b ody-border ody-text-muted text-[11px]">
                  <th className="py-2.5 px-5 font-medium">When</th>
                  <th className="py-2.5 px-4 font-medium">Requester</th>
                  <th className="py-2.5 px-4 font-medium">Action</th>
                  <th className="py-2.5 px-4 font-medium">Outcome</th>
                  <th className="py-2.5 px-5 font-medium">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y ody-border">
                {activityLog.map((item) => (
                  <tr key={item.id}>
                    <td className="py-2.5 px-5 font-mono text-[11px] ody-text-muted whitespace-nowrap tabular-nums">
                      {formatRelativeTime(item.timestamp)}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">{item.requester}</td>
                    <td className="py-2.5 px-4 font-mono whitespace-nowrap">{item.action}</td>
                    <td className="py-2.5 px-4 whitespace-nowrap font-medium">
                      <span
                        className={
                          item.outcome === 'allowed'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : item.outcome === 'denied' || item.outcome === 'blocked_killswitch'
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-amber-600 dark:text-amber-400'
                        }
                      >
                        {item.outcome === 'allowed'
                          ? 'Allowed'
                          : item.outcome === 'denied'
                            ? 'Denied'
                            : item.outcome === 'blocked_killswitch'
                              ? 'Killswitch'
                              : 'Error'}
                      </span>
                    </td>
                    <td className="py-2.5 px-5 ody-text-muted truncate max-w-xs">{item.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
