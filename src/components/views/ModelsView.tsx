import React, { useMemo, useState } from 'react';
import { MessageSquare, RefreshCw, Search } from 'lucide-react';
import { ModelRefreshServiceState, OdysseusModel } from '../../types/odysseus';
import {
  formatRefreshIntervalLabel,
  isEmbeddingModel,
  isModelFree,
  MODEL_REFRESH_INTERVAL_PRESETS,
} from '../../services/modelRefreshService';
import { formatRelativeTime } from '../../utils/format';

interface ModelsViewProps {
  models: OdysseusModel[];
  defaultModel: string;
  connected: boolean;
  refreshState: ModelRefreshServiceState;
  onOpenConnect: () => void;
  onRefreshNow: () => void;
  onToggleServiceEnabled: () => void;
  onToggleAutoApply: () => void;
  onChangeRefreshInterval: (hours: number) => void;
  onOpenBackgroundSettings: () => void;
  onUseModelInChat: (modelId: string, mode: 'chat' | 'agent') => void;
}

export function ModelsView({
  models,
  defaultModel,
  connected,
  refreshState,
  onOpenConnect,
  onRefreshNow,
  onToggleServiceEnabled,
  onToggleAutoApply,
  onChangeRefreshInterval,
  onOpenBackgroundSettings,
  onUseModelInChat,
}: ModelsViewProps) {
  const [backendFilter, setBackendFilter] = useState<'all' | 'free' | 'local' | 'cloud'>('all');
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return models.filter((m) => {
      if (backendFilter === 'free' && !isModelFree(m)) return false;
      if (backendFilter === 'local' && m.backend !== 'local') return false;
      if (backendFilter === 'cloud' && m.backend !== 'cloud') return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.id.toLowerCase().includes(q) ||
        m.provider.toLowerCase().includes(q)
      );
    });
  }, [models, backendFilter, search]);

  const isScheduled = refreshState.enabled && refreshState.intervalHours > 0;

  const serviceStatusText =
    refreshState.status === 'refreshing'
      ? 'Refreshing models…'
      : !refreshState.enabled
        ? 'Disabled'
        : refreshState.intervalHours <= 0
          ? 'Manual only (Never)'
          : refreshState.status === 'deferred_until_connect'
            ? `Deferred — waiting for next connection · ${formatRefreshIntervalLabel(refreshState.intervalHours)}`
            : refreshState.status === 'error'
              ? 'Error on last check'
              : `Active · ${formatRefreshIntervalLabel(refreshState.intervalHours)}`;

  const serviceStatusColor =
    refreshState.status === 'refreshing'
      ? 'text-amber-600 dark:text-amber-400'
      : !isScheduled
        ? 'ody-text-muted'
        : refreshState.status === 'deferred_until_connect'
          ? 'text-amber-600 dark:text-amber-400'
          : refreshState.status === 'error'
            ? 'text-red-600 dark:text-red-400'
            : 'text-emerald-600 dark:text-emerald-400';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold">Models & Auto-Refresh Service</h1>
          <p className="text-xs ody-text-muted mt-1">
            Local runtimes and cloud endpoints from <span className="font-mono">/api/models</span>{' '}
            and <span className="font-mono">/api/cookbook</span>.
          </p>
        </div>
        <button
          type="button"
          onClick={onRefreshNow}
          disabled={refreshState.status === 'refreshing'}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold ody-accent-bg rounded-lg transition-colors whitespace-nowrap self-start sm:self-auto disabled:opacity-55"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${refreshState.status === 'refreshing' ? 'animate-spin' : ''}`}
          />
          {refreshState.status === 'refreshing' ? 'Scanning Models…' : 'Refresh Models Now'}
        </button>
      </div>

      {/* Background Model Refresh Service Panel */}
      <section className="rounded-xl ody-surface border ody-border p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b ody-border">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-display text-sm font-bold">Model Refresh Background Service</span>
              <span aria-hidden="true" className="ody-text-muted">·</span>
              <span className={`font-medium ${serviceStatusColor}`}>{serviceStatusText}</span>
            </div>
            <p className="mt-1 text-xs ody-text-muted tabular-nums">
              Last checked {formatRelativeTime(refreshState.lastRefreshedAt)}
              {isScheduled && refreshState.nextScheduledAt
                ? ` · Next automatic refresh ${new Date(refreshState.nextScheduledAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`
                : isScheduled
                  ? ' · Will run automatically as soon as an Odysseus instance connects'
                  : ' · Automatic background refreshes paused'}
            </p>
            {refreshState.lastError && (
              <p className="mt-1 text-xs text-red-600 dark:text-red-400">{refreshState.lastError}</p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs shrink-0">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={refreshState.enabled}
                onChange={onToggleServiceEnabled}
                className="rounded border-slate-400"
              />
              <span>Background refresh</span>
            </label>
            <select
              aria-label="Refresh interval"
              value={refreshState.intervalHours}
              disabled={!refreshState.enabled}
              onChange={(e) => onChangeRefreshInterval(Number(e.target.value))}
              className="px-2.5 py-1 text-xs rounded-lg ody-surface-muted border ody-border disabled:opacity-50"
            >
              {MODEL_REFRESH_INTERVAL_PRESETS.map((preset) => (
                <option key={preset.hours} value={preset.hours}>
                  {preset.label}
                </option>
              ))}
            </select>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={refreshState.autoApplyDefaults}
                onChange={onToggleAutoApply}
                className="rounded border-slate-400"
              />
              <span>Auto-default free models</span>
            </label>
            <button
              type="button"
              onClick={onOpenBackgroundSettings}
              className="font-medium ody-accent-text hover:underline whitespace-nowrap"
            >
              Settings
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-4 rounded-lg ody-surface-muted border ody-border flex flex-col justify-between gap-3">
            <div>
              <div className="flex items-center justify-between gap-2 text-[11px] ody-text-muted">
                <span>Selected Free Chat Default</span>
                <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                  {refreshState.bestFreeChat?.costTier || 'Unassigned'}
                </span>
              </div>
              <div className="mt-1 font-display text-sm font-bold">
                {refreshState.bestFreeChat?.modelName || 'Pending Odysseus connection'}
              </div>
              <div className="mt-0.5 font-mono text-[11px] ody-text-muted">
                {refreshState.bestFreeChat?.modelId || '—'}
              </div>
              <div className="mt-1.5 text-xs ody-text-muted">
                {refreshState.bestFreeChat?.reason ||
                  'Ranks local and zero-cost cloud models by parameter scale, context, and chat quality.'}
              </div>
            </div>
            {refreshState.bestFreeChat && (
              <button
                type="button"
                onClick={() => onUseModelInChat(refreshState.bestFreeChat!.modelId, 'chat')}
                className="self-start text-xs font-medium ody-accent-text hover:underline"
              >
                Open in Chat Mode →
              </button>
            )}
          </div>

          <div className="p-4 rounded-lg ody-surface-muted border ody-border flex flex-col justify-between gap-3">
            <div>
              <div className="flex items-center justify-between gap-2 text-[11px] ody-text-muted">
                <span>Selected Free Agentic Default</span>
                <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                  {refreshState.bestFreeAgent?.costTier || 'Unassigned'}
                </span>
              </div>
              <div className="mt-1 font-display text-sm font-bold">
                {refreshState.bestFreeAgent?.modelName || 'Pending Odysseus connection'}
              </div>
              <div className="mt-0.5 font-mono text-[11px] ody-text-muted">
                {refreshState.bestFreeAgent?.modelId || '—'}
              </div>
              <div className="mt-1.5 text-xs ody-text-muted">
                {refreshState.bestFreeAgent?.reason ||
                  'Prioritizes reasoning, coding, tool-calling strength, and long context among free models.'}
              </div>
            </div>
            {refreshState.bestFreeAgent && (
              <button
                type="button"
                onClick={() => onUseModelInChat(refreshState.bestFreeAgent!.modelId, 'agent')}
                className="self-start text-xs font-medium ody-accent-text hover:underline"
              >
                Open in Agentic Mode →
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Filter Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 rounded-lg ody-surface-muted border ody-border self-start">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'free', label: 'Free Only' },
              { id: 'local', label: 'Local' },
              { id: 'cloud', label: 'Cloud' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setBackendFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                backendFilter === tab.id
                  ? 'ody-surface font-semibold shadow-xs'
                  : 'ody-text-muted hover:opacity-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 ody-text-muted absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter models or providers…"
            className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg ody-surface border ody-border focus:outline-none"
          />
        </div>
      </div>

      {/* Models Table */}
      <section className="rounded-xl ody-surface border ody-border overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium">
              {models.length === 0 ? 'No models discovered yet' : 'No models match your filter'}
            </p>
            <p className="mt-1 text-xs ody-text-muted">
              {!connected
                ? 'Connect to your PC instance — the daily service will automatically scan models on connect.'
                : 'Verify Ollama or cloud model keys are configured inside Odysseus.'}
            </p>
            {!connected && (
              <button
                type="button"
                onClick={onOpenConnect}
                className="mt-4 px-4 py-2 text-xs font-semibold ody-accent-bg rounded-lg"
              >
                Connect Instance
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b ody-border text-[11px] font-medium ody-text-muted">
                  <th className="py-3 px-5">Model</th>
                  <th className="py-3 px-4">Provider</th>
                  <th className="py-3 px-4">Cost Tier</th>
                  <th className="py-3 px-4">Specs</th>
                  <th className="py-3 px-4 text-right">Context</th>
                  <th className="py-3 px-4">State</th>
                  <th className="py-3 px-5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y ody-border text-xs">
                {filtered.map((m) => {
                  const free = isModelFree(m);
                  const embedding = isEmbeddingModel(m);
                  const isChatDefault = refreshState.bestFreeChat?.modelId === m.id;
                  const isAgentDefault = refreshState.bestFreeAgent?.modelId === m.id;
                  const isPcDefault = defaultModel === m.id;
                  const roles = [
                    isChatDefault ? 'Chat Default' : null,
                    isAgentDefault ? 'Agentic Default' : null,
                    isPcDefault && !isChatDefault && !isAgentDefault ? 'PC Default' : null,
                    embedding ? 'Embeddings' : null,
                  ].filter(Boolean);

                  return (
                    <tr
                      key={m.id}
                      className="hover:bg-black/[0.02] dark:hover:bg-white/[0.03] transition-colors"
                    >
                      <td className="py-3 px-5">
                        <div className="font-semibold">
                          {m.name}
                          {roles.length > 0 && (
                            <span className="ml-2 text-[11px] font-medium ody-accent-text">
                              {roles.join(' · ')}
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-[11px] ody-text-muted mt-0.5">{m.id}</div>
                      </td>
                      <td className="py-3 px-4 ody-text-muted whitespace-nowrap">{m.provider}</td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={
                            free
                              ? 'font-medium text-emerald-600 dark:text-emerald-400'
                              : 'ody-text-muted'
                          }
                        >
                          {m.pricingLabel || (free ? 'Free' : 'Paid API')}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono ody-text-muted whitespace-nowrap">
                        {[m.size, m.quantization].filter(Boolean).join(' · ') || 'API'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        {m.contextLength ? `${Math.round(m.contextLength / 1024)}k` : '—'}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={
                            m.status === 'loaded'
                              ? 'font-medium text-emerald-600 dark:text-emerald-400'
                              : m.status === 'downloading'
                                ? 'font-medium text-amber-600 dark:text-amber-400'
                                : 'ody-text-muted'
                          }
                        >
                          {m.status === 'loaded'
                            ? 'Loaded in VRAM'
                            : m.status === 'downloading'
                              ? 'Downloading'
                              : 'Ready'}
                        </span>
                      </td>
                      <td className="py-3 px-5 text-right whitespace-nowrap">
                        {!embedding ? (
                          <button
                            type="button"
                            onClick={() => onUseModelInChat(m.id, isAgentDefault ? 'agent' : 'chat')}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium hover:bg-black/5 dark:hover:bg-white/10 rounded-md transition-colors"
                          >
                            <MessageSquare className="w-3 h-3" />
                            Use Model
                          </button>
                        ) : (
                          <span className="text-[11px] ody-text-muted">Vector only</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
