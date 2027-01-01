import React from 'react';
import {
  ArrowUpRight,
  Palette,
  Play,
  RefreshCw,
  Server,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import {
  ActiveRouteMode,
  InstanceProfile,
  LocalAppearanceState,
  ModelRefreshServiceState,
  NavSection,
  OdysseusVisualConfig,
  QueuedMutation,
  SyncLogEntry,
  WorkspaceSnapshot,
} from '../../types/odysseus';
import { ODYSSEUS_THEME_PRESETS } from '../../services/themeEngine';
import { formatRefreshIntervalLabel } from '../../services/modelRefreshService';
import { formatHostLabel, formatRelativeTime, formatTimeShort } from '../../utils/format';

interface OverviewViewProps {
  profile: InstanceProfile;
  activeRoute: ActiveRouteMode;
  connectionState: 'disconnected' | 'connected' | 'syncing' | 'error' | 'sandbox';
  connectionError: string | null;
  snapshot: WorkspaceSnapshot;
  modelRefreshState: ModelRefreshServiceState;
  appearance: LocalAppearanceState;
  remoteVisualConfig: OdysseusVisualConfig | null;
  activeVisualConfig: OdysseusVisualConfig;
  queuedMutations: QueuedMutation[];
  syncLogs: SyncLogEntry[];
  onOpenConnect: () => void;
  onSyncNow: () => void;
  onRefreshModelsNow: () => void;
  onLaunchSimulator: () => void;
  onFlushQueue: () => void;
  onDiscardMutation: (id: string) => void;
  onNavigate: (section: NavSection) => void;
  onOpenAppearance: () => void;
  onOpenBackgroundSettings: () => void;
}

export function OverviewView({
  profile,
  activeRoute,
  connectionState,
  connectionError,
  snapshot,
  modelRefreshState,
  appearance,
  remoteVisualConfig,
  activeVisualConfig,
  queuedMutations,
  syncLogs,
  onOpenConnect,
  onSyncNow,
  onRefreshModelsNow,
  onLaunchSimulator,
  onFlushQueue,
  onDiscardMutation,
  onNavigate,
  onOpenAppearance,
  onOpenBackgroundSettings,
}: OverviewViewProps) {
  const healthyModules = snapshot.moduleReports.filter((m) => m.status === 'ok').length;
  const totalModules = snapshot.moduleReports.length || 11;
  const localModels = snapshot.models.filter((m) => m.backend === 'local').length;
  const cloudModels = snapshot.models.filter((m) => m.backend === 'cloud').length;
  const enabledTasks = snapshot.tasks.filter((t) => t.enabled).length;
  const activePresetDef = ODYSSEUS_THEME_PRESETS[activeVisualConfig.preset];
  const hasScopedToken403 =
    profile.transport === 'direct' &&
    profile.authMode !== 'cookie' &&
    snapshot.moduleReports.some((m) => m.httpStatus === 403);

  const liveRouteLabel =
    activeRoute === 'sandbox'
      ? 'Local Simulator Mode'
      : activeRoute === 'tunnel_failover'
        ? 'HTTPS Tunnel Failover'
        : activeRoute === 'relay'
          ? 'HTTPS Server Relay'
          : activeRoute === 'direct_https'
            ? 'Direct LAN (HTTPS)'
            : 'Direct LAN (HTTP)';

  const isFreshDisconnected =
    connectionState === 'disconnected' && !snapshot.syncedAt && snapshot.moduleReports.length === 0;

  const isAutoActive = modelRefreshState.enabled && modelRefreshState.intervalHours > 0;
  const modelServiceLabel =
    modelRefreshState.status === 'refreshing'
      ? 'Refreshing models…'
      : !modelRefreshState.enabled
        ? 'Disabled'
        : modelRefreshState.intervalHours <= 0
          ? 'Manual only (Never)'
          : modelRefreshState.status === 'deferred_until_connect'
            ? `Waiting for Odysseus connection · ${formatRefreshIntervalLabel(modelRefreshState.intervalHours)}`
            : modelRefreshState.status === 'error'
              ? 'Last check failed'
              : `Active · ${formatRefreshIntervalLabel(modelRefreshState.intervalHours)}`;

  return (
    <div className="space-y-6">
      {/* Connection Hero / Error Banner */}
      {isFreshDisconnected ? (
        <section className="rounded-xl ody-surface border ody-border p-6 sm:p-8">
          <div className="max-w-2xl">
            <p className="text-xs font-medium ody-accent-text">
              Odysseus On-the-Fly · odysseus-dev/odysseus
            </p>
            <h1 className="mt-2 font-display text-2xl sm:text-3xl font-bold tracking-tight">
              Connect and manage your PC Odysseus instance on the fly
            </h1>
            <p className="mt-3 text-sm leading-relaxed ody-text-muted">
              Pair with your self-hosted Odysseus FastAPI server (default port{' '}
              <span className="font-mono">7011</span>) to sync chats, scheduled tasks, skills,
              documents, and your PC’s visual theme — while automatically keeping Chat and Agentic
              tasks defaulted to the strongest available free model every 24 hours.
            </p>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onOpenConnect}
                className="px-4 py-2.5 text-sm font-semibold ody-accent-bg rounded-lg transition-colors whitespace-nowrap"
              >
                Connect Your PC
              </button>
              <button
                type="button"
                onClick={onLaunchSimulator}
                className="px-4 py-2.5 text-sm font-medium ody-surface-muted border ody-border rounded-lg hover:brightness-95 dark:hover:brightness-110 transition-all whitespace-nowrap"
              >
                Launch Local Simulator
              </button>
              <a
                href="https://github.com/odysseus-dev/odysseus"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2 py-2 text-sm font-medium ody-text-muted hover:opacity-100 transition-opacity whitespace-nowrap"
              >
                Odysseus GitHub
                <ArrowUpRight className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>

          {/* Background Service Readiness Notice when disconnected */}
          <div className="mt-7 pt-5 border-t ody-border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="ody-text-muted">
              <span className="font-semibold text-[var(--ody-fg)]">
                Model Refresh Background Service:
              </span>{' '}
              {!modelRefreshState.enabled
                ? 'Disabled in settings.'
                : modelRefreshState.intervalHours <= 0
                  ? 'Set to Never (manual refresh only).'
                  : modelRefreshState.pendingOnNextConnect
                    ? `No running Odysseus connection detected — scheduled (${formatRefreshIntervalLabel(modelRefreshState.intervalHours)}) to check models on next successful connection.`
                    : `Scheduled ${formatRefreshIntervalLabel(modelRefreshState.intervalHours)} · Last checked ${formatRelativeTime(modelRefreshState.lastRefreshedAt)}.`}
            </div>
            <div className="flex items-center gap-4 shrink-0">
              <button
                type="button"
                onClick={onOpenBackgroundSettings}
                className="font-medium ody-accent-text hover:underline whitespace-nowrap"
              >
                Configure Service
              </button>
              <button
                type="button"
                onClick={onOpenAppearance}
                className="inline-flex items-center gap-1.5 font-medium ody-text-muted hover:opacity-100 whitespace-nowrap"
              >
                <Palette className="w-3.5 h-3.5" />
                Appearance
              </button>
            </div>
          </div>

          {/* 3-step connection architecture guide */}
          <div className="mt-6 pt-6 border-t ody-border grid grid-cols-1 md:grid-cols-3 gap-6">
            <div>
              <div className="text-xs font-semibold">01. Start Odysseus on your PC</div>
              <p className="mt-1.5 text-xs leading-relaxed ody-text-muted">
                Run <span className="font-mono">docker compose up -d</span> in your Odysseus
                directory. By default it binds safely to{' '}
                <span className="font-mono">127.0.0.1:7011</span>.
              </p>
            </div>
            <div>
              <div className="text-xs font-semibold">02. Create an API Bearer token</div>
              <p className="mt-1.5 text-xs leading-relaxed ody-text-muted">
                Generate an <span className="font-mono">ody_</span> token under Odysseus Settings
                (or <span className="font-mono">/api/tokens</span>). Tokens stay strictly in session
                memory.
              </p>
            </div>
            <div>
              <div className="text-xs font-semibold">03. Auto-match theme & free models</div>
              <p className="mt-1.5 text-xs leading-relaxed ody-text-muted">
                Once connected, Odysseus On-the-Fly mirrors your PC’s visual theme (modifiable
                locally without altering your PC) and picks the strongest free models automatically.
              </p>
            </div>
          </div>
        </section>
      ) : (
        <>
          {/* Active Instance Summary Banner */}
          <section className="rounded-xl ody-surface border ody-border overflow-hidden">
            <div className="px-6 py-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b ody-border">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs ody-text-muted">
                  <span className="font-medium text-[var(--ody-fg)]">
                    {liveRouteLabel}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono truncate">
                    {profile.transport === 'sandbox'
                      ? 'simulated://localhost:7011'
                      : profile.useServerDefault
                        ? 'Server .env ODYSSEUS_URL'
                        : formatHostLabel(profile.baseUrl)}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    Last sync {formatRelativeTime(snapshot.syncedAt)}
                  </span>
                </div>
                <h1 className="mt-1 font-display text-xl font-bold truncate">
                  {String(snapshot.settings.app_name || profile.name)}
                </h1>
                {typeof snapshot.settings.host_os === 'string' && (
                  <p className="mt-0.5 text-xs ody-text-muted">{snapshot.settings.host_os}</p>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onSyncNow}
                  disabled={connectionState === 'syncing'}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium ody-surface-muted border ody-border rounded-lg hover:brightness-95 dark:hover:brightness-110 transition-all whitespace-nowrap disabled:opacity-60"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${connectionState === 'syncing' ? 'animate-spin' : ''}`}
                  />
                  {connectionState === 'syncing' ? 'Syncing…' : 'Sync All'}
                </button>
                <button
                  type="button"
                  onClick={onOpenConnect}
                  className="px-3.5 py-2 text-xs font-semibold ody-accent-bg rounded-lg transition-colors whitespace-nowrap"
                >
                  Connection Settings
                </button>
              </div>
            </div>

            {connectionError && (
              <div className="px-6 py-3.5 bg-red-500/10 border-b border-red-500/30 text-xs text-red-600 dark:text-red-300 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <span>
                  <strong className="font-semibold">Connection notice:</strong> {connectionError}
                </span>
                <button
                  type="button"
                  onClick={onOpenConnect}
                  className="font-semibold underline whitespace-nowrap self-start sm:self-auto"
                >
                  Check URL & Transport
                </button>
              </div>
            )}

            {/* 4-column flat KPI strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x ody-border">
              <div className="p-5">
                <div className="text-xs ody-text-muted">Synced Subsystems</div>
                <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums">
                  {healthyModules}
                  <span className="text-sm font-normal ody-text-muted">/{totalModules}</span>
                </div>
                <div className="mt-1 text-xs ody-text-muted">FastAPI route health</div>
              </div>

              <button
                type="button"
                onClick={() => onNavigate('models')}
                className="p-5 text-left hover:bg-black/[0.02] dark:hover:bg-white/[0.03] transition-colors"
              >
                <div className="text-xs ody-text-muted">Available Models</div>
                <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums">
                  {snapshot.models.length}
                </div>
                <div className="mt-1 text-xs ody-text-muted tabular-nums">
                  {localModels} local · {cloudModels} cloud · {modelRefreshState.freeModelsFound} free
                </div>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('tasks')}
                className="p-5 text-left hover:bg-black/[0.02] dark:hover:bg-white/[0.03] transition-colors"
              >
                <div className="text-xs ody-text-muted">Scheduled Tasks</div>
                <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums">
                  {snapshot.tasks.length}
                </div>
                <div className="mt-1 text-xs ody-text-muted tabular-nums">
                  {enabledTasks} active · {snapshot.tasks.length - enabledTasks} paused
                </div>
              </button>

              <button
                type="button"
                onClick={onOpenAppearance}
                className="p-5 text-left hover:bg-black/[0.02] dark:hover:bg-white/[0.03] transition-colors"
              >
                <div className="text-xs ody-text-muted">Visual Theme</div>
                <div className="mt-1.5 font-display text-lg font-bold truncate">
                  {activePresetDef.label}
                </div>
                <div className="mt-1 text-xs ody-text-muted truncate">
                  {appearance.mode === 'local_override'
                    ? 'Local override (PC unchanged)'
                    : remoteVisualConfig
                      ? 'Mirrored from PC config'
                      : 'Default preset'}
                </div>
              </button>
            </div>
          </section>

          {/* Background Free-Model Service Summary */}
          <section className="rounded-xl ody-surface border ody-border p-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b ody-border">
              <div>
                <h2 className="font-display text-sm font-bold">
                  Free-Model Background Service
                </h2>
                <p className="text-xs ody-text-muted mt-0.5 tabular-nums">
                  {modelServiceLabel} · Last check{' '}
                  {formatRelativeTime(modelRefreshState.lastRefreshedAt)}
                  {isAutoActive && modelRefreshState.nextScheduledAt
                    ? ` · Next check ${new Date(modelRefreshState.nextScheduledAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`
                    : ''}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onRefreshModelsNow}
                  disabled={modelRefreshState.status === 'refreshing'}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium ody-surface-muted border ody-border rounded-lg hover:brightness-95 dark:hover:brightness-110 whitespace-nowrap disabled:opacity-50"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${modelRefreshState.status === 'refreshing' ? 'animate-spin' : ''}`}
                  />
                  Refresh Models
                </button>
                <button
                  type="button"
                  onClick={onOpenBackgroundSettings}
                  className="text-xs font-medium ody-accent-text hover:underline whitespace-nowrap"
                >
                  Configure
                </button>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-3.5 rounded-lg ody-surface-muted border ody-border">
                <div className="flex items-center justify-between gap-2 text-[11px] ody-text-muted">
                  <span>Auto-Default Chat Model</span>
                  <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                    {modelRefreshState.bestFreeChat?.costTier || 'Pending'}
                  </span>
                </div>
                <div className="mt-1 font-mono text-xs font-semibold truncate">
                  {modelRefreshState.bestFreeChat?.modelName || 'Waiting for model scan'}
                </div>
                <div className="mt-1 text-[11px] ody-text-muted truncate">
                  {modelRefreshState.bestFreeChat?.reason ||
                    'Will pick the strongest free chat model on next connection.'}
                </div>
              </div>

              <div className="p-3.5 rounded-lg ody-surface-muted border ody-border">
                <div className="flex items-center justify-between gap-2 text-[11px] ody-text-muted">
                  <span>Auto-Default Agentic Model</span>
                  <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                    {modelRefreshState.bestFreeAgent?.costTier || 'Pending'}
                  </span>
                </div>
                <div className="mt-1 font-mono text-xs font-semibold truncate">
                  {modelRefreshState.bestFreeAgent?.modelName || 'Waiting for model scan'}
                </div>
                <div className="mt-1 text-[11px] ody-text-muted truncate">
                  {modelRefreshState.bestFreeAgent?.reason ||
                    'Will pick the strongest free reasoning/tool model on next connection.'}
                </div>
              </div>
            </div>
          </section>

          {/* Queued Offline Changes (shown when > 0) */}
          {queuedMutations.length > 0 && (
            <section className="rounded-xl ody-surface border border-amber-500/60 p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-sm font-bold">
                    Offline Sync Queue ({queuedMutations.length})
                  </h2>
                  <p className="text-xs ody-text-muted mt-0.5">
                    Changes saved locally while your PC was unreachable. Flush them once connected.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onFlushQueue}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold ody-accent-bg rounded-lg transition-colors whitespace-nowrap"
                >
                  <UploadCloud className="w-3.5 h-3.5" />
                  Push Queued Changes
                </button>
              </div>
              <div className="mt-4 divide-y ody-border border-t ody-border">
                {queuedMutations.map((item) => (
                  <div
                    key={item.id}
                    className="py-2.5 flex items-center justify-between gap-4 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-mono font-medium text-amber-600 dark:text-amber-400 mr-2">
                        {item.method}
                      </span>
                      <span className="font-medium">{item.label}</span>
                      <span className="ml-2 font-mono ody-text-muted">{item.path}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDiscardMutation(item.id)}
                      className="p-1 ody-text-muted hover:text-red-500 shrink-0"
                      aria-label={`Discard ${item.label}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Subsystem Sync Matrix & Sync Log */}
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
            {/* Subsystem Matrix */}
            <section className="xl:col-span-2 rounded-xl ody-surface border ody-border overflow-hidden">
              <div className="px-5 py-4 border-b ody-border flex items-center justify-between gap-4">
                <div>
                  <h2 className="font-display text-sm font-bold">Subsystem Sync Status</h2>
                  <p className="text-xs ody-text-muted mt-0.5">
                    Live probe results across your Odysseus FastAPI route controllers
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('config')}
                  className="text-xs font-medium ody-accent-text hover:underline whitespace-nowrap"
                >
                  Customize Routes
                </button>
              </div>
              {hasScopedToken403 && (
                <div className="px-5 py-3 bg-amber-500/10 border-b border-amber-500/30 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <span className="text-amber-700 dark:text-amber-300">
                    Some admin routes returned <span className="font-mono">HTTP 403</span> because
                    Odysseus restricts them to Admin Login cookie sessions instead of scoped{' '}
                    <span className="font-mono">ody_</span> tokens.
                  </span>
                  <button
                    type="button"
                    onClick={onOpenConnect}
                    className="font-semibold ody-accent-text hover:underline whitespace-nowrap self-start sm:self-auto"
                  >
                    Switch to Admin Login
                  </button>
                </div>
              )}
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b ody-border text-[11px] font-medium ody-text-muted">
                      <th className="py-2.5 px-5">Subsystem</th>
                      <th className="py-2.5 px-4">Endpoint</th>
                      <th className="py-2.5 px-4">State</th>
                      <th className="py-2.5 px-4 text-right">Items</th>
                      <th className="py-2.5 px-5 text-right">Latency</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y ody-border text-xs">
                    {snapshot.moduleReports.map((mod) => {
                      const statusText =
                        mod.status === 'ok'
                          ? 'Synced'
                          : mod.status === 'auth_required'
                            ? 'Auth Required'
                            : mod.status === 'unavailable'
                              ? 'Not Enabled'
                              : 'Error';
                      const statusColor =
                        mod.status === 'ok'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : mod.status === 'auth_required'
                            ? 'text-amber-600 dark:text-amber-400'
                            : mod.status === 'unavailable'
                              ? 'ody-text-muted'
                              : 'text-red-600 dark:text-red-400';

                      return (
                        <tr
                          key={mod.key}
                          className="hover:bg-black/[0.02] dark:hover:bg-white/[0.03] transition-colors"
                        >
                          <td className="py-2.5 px-5 font-medium whitespace-nowrap">{mod.label}</td>
                          <td className="py-2.5 px-4 font-mono ody-text-muted whitespace-nowrap">
                            {mod.endpoint}
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap">
                            <span className={`font-medium ${statusColor}`}>{statusText}</span>
                            {mod.httpStatus ? (
                              <span className="ml-1.5 font-mono text-[11px] ody-text-muted tabular-nums">
                                {mod.httpStatus}
                              </span>
                            ) : null}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                            {mod.itemCount}
                          </td>
                          <td className="py-2.5 px-5 text-right font-mono tabular-nums ody-text-muted">
                            {mod.latencyMs !== undefined ? `${mod.latencyMs} ms` : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Quick Actions + Recent Sync Activity */}
            <section className="rounded-xl ody-surface border ody-border flex flex-col">
              <div className="px-5 py-4 border-b ody-border">
                <h2 className="font-display text-sm font-bold">Quick Remote Actions</h2>
              </div>
              <div className="p-4 space-y-2 border-b ody-border">
                <button
                  type="button"
                  onClick={() => onNavigate('chat')}
                  className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg ody-surface-muted hover:brightness-95 dark:hover:brightness-110 text-xs font-medium transition-all"
                >
                  <span>Dispatch Remote Chat Prompt</span>
                  <Play className="w-3.5 h-3.5 ody-accent-text" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('tasks')}
                  className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg ody-surface-muted hover:brightness-95 dark:hover:brightness-110 text-xs font-medium transition-all"
                >
                  <span>Trigger Scheduled Agent Task</span>
                  <Server className="w-3.5 h-3.5 ody-text-muted" />
                </button>
                <button
                  type="button"
                  onClick={onOpenAppearance}
                  className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg ody-surface-muted hover:brightness-95 dark:hover:brightness-110 text-xs font-medium transition-all"
                >
                  <span>Customize App Visuals Locally</span>
                  <Palette className="w-3.5 h-3.5 ody-text-muted" />
                </button>
              </div>

              <div className="px-5 py-3.5 border-b ody-border">
                <h3 className="text-xs font-semibold ody-text-muted">Recent Sync Activity</h3>
              </div>
              <div className="flex-1 overflow-y-auto max-h-72 divide-y ody-border">
                {syncLogs.length === 0 ? (
                  <div className="p-5 text-xs ody-text-muted">
                    No sync events recorded yet in this session.
                  </div>
                ) : (
                  syncLogs.slice(0, 12).map((log) => (
                    <div key={log.id} className="px-5 py-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium truncate">{log.action}</span>
                        <span className="font-mono text-[11px] ody-text-muted tabular-nums shrink-0">
                          {formatTimeShort(log.timestamp)}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-mono ody-text-muted truncate">{log.endpoint}</span>
                        <span
                          className={
                            log.status === 'ok'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : log.status === 'queued'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-red-600 dark:text-red-400'
                          }
                        >
                          {log.status === 'ok'
                            ? log.latencyMs
                              ? `OK · ${log.latencyMs}ms`
                              : 'OK'
                            : log.status === 'queued'
                              ? 'Queued'
                              : 'Failed'}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
