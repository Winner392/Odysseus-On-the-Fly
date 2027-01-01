import React, { useEffect, useMemo, useState } from 'react';
import { Pause, Play, Plus, Search, Trash2, Zap } from 'lucide-react';
import { OdysseusModel, OdysseusTask } from '../../types/odysseus';
import { isEmbeddingModel } from '../../services/modelRefreshService';
import { formatRelativeTime } from '../../utils/format';

interface TasksViewProps {
  tasks: OdysseusTask[];
  models: OdysseusModel[];
  defaultAgentModelId: string | null;
  connected: boolean;
  onOpenConnect: () => void;
  onCreateTask: (task: {
    name: string;
    prompt: string;
    schedule: string;
    model: string;
    enabled: boolean;
  }) => Promise<void>;
  onRunTask: (taskId: string) => Promise<void>;
  onToggleTask: (task: OdysseusTask) => Promise<void>;
  onDeleteTask: (taskId: string) => Promise<void>;
}

const CRON_PRESETS = [
  { label: 'Daily 07:00', value: '0 7 * * *' },
  { label: 'Weekdays 08:30', value: '30 8 * * 1-5' },
  { label: 'Every 6 hours', value: '0 */6 * * *' },
  { label: 'Weekly Sun 03:00', value: '0 3 * * 0' },
];

export function TasksView({
  tasks,
  models,
  defaultAgentModelId,
  connected,
  onOpenConnect,
  onCreateTask,
  onRunTask,
  onToggleTask,
  onDeleteTask,
}: TasksViewProps) {
  const usableModels = useMemo(() => models.filter((m) => !isEmbeddingModel(m)), [models]);

  const [filter, setFilter] = useState<'all' | 'enabled' | 'paused'>('all');
  const [search, setSearch] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [prompt, setPrompt] = useState('');
  const [schedule, setSchedule] = useState('0 7 * * *');
  const [model, setModel] = useState(
    defaultAgentModelId || usableModels[0]?.id || 'qwen2.5:14b-instruct'
  );
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (defaultAgentModelId) {
      setModel(defaultAgentModelId);
    }
  }, [defaultAgentModelId]);

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tasks.filter((t) => {
      if (filter === 'enabled' && !t.enabled) return false;
      if (filter === 'paused' && t.enabled) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.prompt.toLowerCase().includes(q) ||
        t.schedule.toLowerCase().includes(q)
      );
    });
  }, [tasks, filter, search]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !prompt.trim()) return;
    setSubmitting(true);
    await onCreateTask({
      name: name.trim(),
      prompt: prompt.trim(),
      schedule: schedule.trim() || '0 7 * * *',
      model,
      enabled: true,
    });
    setSubmitting(false);
    setName('');
    setPrompt('');
    setShowCreate(false);
  };

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold">Scheduled Agent Tasks</h1>
          <p className="text-xs ody-text-muted mt-1">
            Create, pause, or manually execute background Odysseus tasks via{' '}
            <span className="font-mono">/api/tasks</span>. New tasks default to your strongest free
            agentic model.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold ody-accent-bg rounded-lg transition-colors whitespace-nowrap self-start sm:self-auto"
        >
          <Plus className="w-3.5 h-3.5" />
          {showCreate ? 'Close Form' : 'New Task'}
        </button>
      </div>

      {/* Create Task Drawer */}
      {showCreate && (
        <form
          onSubmit={handleSubmit}
          className="rounded-xl ody-surface border ody-border p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold">Create Scheduled Agentic Task</h2>
            {!connected && (
              <span className="text-xs text-amber-600 dark:text-amber-400">
                Offline — will queue and sync on reconnect
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium ody-text-muted mb-1.5">Task Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Morning Inbox & Calendar Digest"
                className="w-full px-3 py-2 text-sm rounded-lg ody-surface-muted border ody-border focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium ody-text-muted mb-1.5">
                Cron Schedule
              </label>
              <input
                type="text"
                value={schedule}
                onChange={(e) => setSchedule(e.target.value)}
                placeholder="0 7 * * *"
                className="w-full px-3 py-2 font-mono text-sm rounded-lg ody-surface-muted border ody-border focus:outline-none"
              />
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {CRON_PRESETS.map((p) => (
                  <button
                    key={p.value}
                    type="button"
                    onClick={() => setSchedule(p.value)}
                    className="text-[11px] ody-text-muted hover:ody-accent-text underline"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium ody-text-muted mb-1.5">
                Agentic Model {defaultAgentModelId === model ? '· Auto Free Default' : ''}
              </label>
              <select
                value={model}
                onChange={(e) => setModel(e.target.value)}
                className="w-full px-3 py-2 font-mono text-xs rounded-lg ody-surface-muted border ody-border focus:outline-none h-[38px]"
              >
                {usableModels.length > 0 ? (
                  usableModels.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.pricingLabel || m.backend})
                    </option>
                  ))
                ) : (
                  <option value={model}>{model}</option>
                )}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium ody-text-muted mb-1.5">
              Agent Instruction Prompt
            </label>
            <textarea
              rows={3}
              required
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Describe what Odysseus should inspect, summarize, or execute on schedule…"
              className="w-full px-3 py-2 text-sm rounded-lg ody-surface-muted border ody-border focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="px-3.5 py-2 text-xs font-medium ody-text-muted"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-xs font-semibold ody-accent-bg rounded-lg transition-colors disabled:opacity-60"
            >
              {submitting ? 'Saving…' : 'Create Task'}
            </button>
          </div>
        </form>
      )}

      {/* Filter Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 rounded-lg ody-surface-muted border ody-border self-start">
          {(['all', 'enabled', 'paused'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors capitalize whitespace-nowrap ${
                filter === tab ? 'ody-surface font-semibold shadow-xs' : 'ody-text-muted'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 ody-text-muted absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search tasks or cron…"
            className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg ody-surface border ody-border focus:outline-none"
          />
        </div>
      </div>

      {/* Tasks Table */}
      <section className="rounded-xl ody-surface border ody-border overflow-hidden">
        {filteredTasks.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium">
              {tasks.length === 0 ? 'No scheduled tasks found' : 'No tasks match your filter'}
            </p>
            <p className="mt-1 text-xs ody-text-muted">
              {!connected
                ? 'Connect to your Odysseus PC or create a task to queue it locally.'
                : 'Create your first scheduled agent task above.'}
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
                  <th className="py-3 px-5">Task</th>
                  <th className="py-3 px-4">Schedule</th>
                  <th className="py-3 px-4">State</th>
                  <th className="py-3 px-4">Last Run</th>
                  <th className="py-3 px-5 text-right">Controls</th>
                </tr>
              </thead>
              <tbody className="divide-y ody-border text-xs">
                {filteredTasks.map((task) => {
                  const isExpanded = expandedId === task.id;
                  const isRunning = runningId === task.id || task.status === 'running';
                  return (
                    <React.Fragment key={task.id}>
                      <tr className="hover:bg-black/[0.02] dark:hover:bg-white/[0.03] transition-colors">
                        <td className="py-3 px-5 max-w-md">
                          <button
                            type="button"
                            onClick={() => setExpandedId(isExpanded ? null : task.id)}
                            className="text-left group"
                          >
                            <div className="font-semibold group-hover:ody-accent-text transition-colors">
                              {task.name}
                            </div>
                            <div className="text-[11px] ody-text-muted truncate max-w-sm mt-0.5">
                              {task.prompt}
                            </div>
                          </button>
                        </td>
                        <td className="py-3 px-4 font-mono ody-text-muted whitespace-nowrap">
                          {task.schedule}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            className={
                              isRunning
                                ? 'font-medium text-amber-600 dark:text-amber-400'
                                : task.enabled
                                  ? 'font-medium text-emerald-600 dark:text-emerald-400'
                                  : 'ody-text-muted'
                            }
                          >
                            {isRunning ? 'Running' : task.enabled ? 'Active' : 'Paused'}
                          </span>
                        </td>
                        <td className="py-3 px-4 ody-text-muted tabular-nums whitespace-nowrap">
                          {formatRelativeTime(task.lastRunAt)}
                        </td>
                        <td className="py-3 px-5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isRunning}
                              onClick={async () => {
                                setRunningId(task.id);
                                await onRunTask(task.id);
                                setRunningId(null);
                                setExpandedId(task.id);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium ody-accent-soft rounded-md hover:brightness-95 transition-all disabled:opacity-50"
                            >
                              <Zap className="w-3 h-3" />
                              Run Now
                            </button>
                            <button
                              type="button"
                              onClick={() => onToggleTask(task)}
                              className="p-1.5 rounded-md ody-text-muted hover:bg-black/5 dark:hover:bg-white/10"
                              title={task.enabled ? 'Pause task' : 'Enable task'}
                              aria-label={task.enabled ? `Pause ${task.name}` : `Enable ${task.name}`}
                            >
                              {task.enabled ? (
                                <Pause className="w-3.5 h-3.5" />
                              ) : (
                                <Play className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteTask(task.id)}
                              className="p-1.5 rounded-md ody-text-muted hover:text-red-500 hover:bg-black/5 dark:hover:bg-white/10"
                              aria-label={`Delete ${task.name}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr className="ody-surface-muted">
                          <td colSpan={5} className="px-5 py-4 space-y-2.5">
                            <div className="text-[11px] font-medium ody-text-muted">
                              Instruction · Model:{' '}
                              <span className="font-mono text-[var(--ody-fg)]">
                                {task.model || defaultAgentModelId || 'instance default'}
                              </span>
                            </div>
                            <p className="text-xs whitespace-pre-wrap">{task.prompt}</p>
                            {task.lastOutput && (
                              <div className="pt-2 border-t ody-border">
                                <div className="text-[11px] font-medium ody-text-muted">
                                  Last Run Output
                                </div>
                                <p className="mt-1 font-mono text-xs whitespace-pre-wrap">
                                  {task.lastOutput}
                                </p>
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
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
