import React, { useMemo, useState } from 'react';
import { Plus, Search } from 'lucide-react';
import {
  OdysseusMcpServer,
  OdysseusMemoryEntry,
  OdysseusSkill,
} from '../../types/odysseus';
import { formatRelativeTime } from '../../utils/format';

interface SkillsMemoryViewProps {
  skills: OdysseusSkill[];
  memory: OdysseusMemoryEntry[];
  mcpServers: OdysseusMcpServer[];
  connected: boolean;
  onOpenConnect: () => void;
  onCreateSkill: (skill: {
    name: string;
    description: string;
    content: string;
  }) => Promise<void>;
}

export function SkillsMemoryView({
  skills,
  memory,
  mcpServers,
  connected,
  onOpenConnect,
  onCreateSkill,
}: SkillsMemoryViewProps) {
  const [tab, setTab] = useState<'skills' | 'memory' | 'mcp'>('skills');
  const [search, setSearch] = useState('');
  const [selectedSkillId, setSelectedSkillId] = useState<string | null>(skills[0]?.id || null);
  const [creating, setCreating] = useState(false);

  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newContent, setNewContent] = useState('# Skill Name\n\n## Trigger\n\n## Instructions\n1. ');
  const [saving, setSaving] = useState(false);

  const filteredSkills = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return skills;
    return skills.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q) ||
        s.content.toLowerCase().includes(q)
    );
  }, [skills, search]);

  const filteredMemory = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return memory;
    return memory.filter(
      (m) =>
        m.namespace.toLowerCase().includes(q) || m.content.toLowerCase().includes(q)
    );
  }, [memory, search]);

  const activeSkill =
    filteredSkills.find((s) => s.id === selectedSkillId) || filteredSkills[0] || null;

  const handlePublishSkill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !newContent.trim()) return;
    setSaving(true);
    await onCreateSkill({
      name: newName.trim().toLowerCase().replace(/\s+/g, '-'),
      description: newDesc.trim() || 'Remote-authored Odysseus skill',
      content: newContent,
    });
    setSaving(false);
    setCreating(false);
    setNewName('');
    setNewDesc('');
    setNewContent('# Skill Name\n\n## Trigger\n\n## Instructions\n1. ');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold">Skills, Memory & MCP Tools</h1>
          <p className="text-xs ody-text-muted mt-1">
            Inspect and publish agent markdown skills (<span className="font-mono">/api/skills</span>),
            persistent memory facts (<span className="font-mono">/api/memory</span>), and connected
            MCP tool servers (<span className="font-mono">/api/mcp/servers</span>).
          </p>
        </div>

        {tab === 'skills' && (
          <button
            type="button"
            onClick={() => setCreating((v) => !v)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold ody-accent-bg rounded-lg transition-colors whitespace-nowrap self-start sm:self-auto"
          >
            <Plus className="w-3.5 h-3.5" />
            {creating ? 'Cancel New Skill' : 'New Skill'}
          </button>
        )}
      </div>

      {/* Sub-navigation + Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 rounded-lg ody-surface-muted border ody-border self-start">
          <button
            type="button"
            onClick={() => setTab('skills')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              tab === 'skills' ? 'ody-surface font-semibold shadow-xs' : 'ody-text-muted'
            }`}
          >
            Agent Skills ({skills.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('memory')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              tab === 'memory' ? 'ody-surface font-semibold shadow-xs' : 'ody-text-muted'
            }`}
          >
            Memory ({memory.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('mcp')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              tab === 'mcp' ? 'ody-surface font-semibold shadow-xs' : 'ody-text-muted'
            }`}
          >
            MCP Servers ({mcpServers.length})
          </button>
        </div>

        {tab !== 'mcp' && (
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 ody-text-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={tab === 'skills' ? 'Search skills…' : 'Search memory…'}
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg ody-surface border ody-border focus:outline-none"
            />
          </div>
        )}
      </div>

      {/* Create Skill Form */}
      {tab === 'skills' && creating && (
        <form
          onSubmit={handlePublishSkill}
          className="rounded-xl ody-surface border ody-border p-5 space-y-4"
        >
          <h2 className="font-display text-sm font-bold">Publish Markdown Skill to Odysseus</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium ody-text-muted mb-1.5">
                Skill Slug / Name
              </label>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="weekly-homelab-audit"
                className="w-full px-3 py-2 font-mono text-sm rounded-lg ody-surface-muted border ody-border focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium ody-text-muted mb-1.5">
                Short Description
              </label>
              <input
                type="text"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="Check disk space, container logs, and pending updates"
                className="w-full px-3 py-2 text-sm rounded-lg ody-surface-muted border ody-border focus:outline-none"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium ody-text-muted mb-1.5">
              Markdown Definition
            </label>
            <textarea
              rows={8}
              required
              value={newContent}
              onChange={(e) => setNewContent(e.target.value)}
              className="w-full px-3 py-2 font-mono text-xs leading-relaxed rounded-lg ody-surface-muted border ody-border focus:outline-none"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreating(false)}
              className="px-3.5 py-2 text-xs font-medium ody-text-muted"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-semibold ody-accent-bg rounded-lg disabled:opacity-50"
            >
              {saving ? 'Publishing…' : 'Publish Skill'}
            </button>
          </div>
        </form>
      )}

      {/* TAB 1: SKILLS */}
      {tab === 'skills' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-4 rounded-xl ody-surface border ody-border divide-y ody-border overflow-hidden">
            {filteredSkills.length === 0 ? (
              <div className="p-6 text-center text-xs ody-text-muted">
                <p>No agent skills synced yet.</p>
                {!connected && (
                  <button
                    type="button"
                    onClick={onOpenConnect}
                    className="mt-3 px-3.5 py-1.5 text-xs font-semibold ody-accent-bg rounded-lg"
                  >
                    Connect Instance
                  </button>
                )}
              </div>
            ) : (
              filteredSkills.map((sk) => {
                const selected = activeSkill?.id === sk.id;
                return (
                  <button
                    key={sk.id}
                    type="button"
                    onClick={() => setSelectedSkillId(sk.id)}
                    className={`w-full text-left px-4 py-3.5 transition-colors ${
                      selected
                        ? 'ody-surface-muted'
                        : 'hover:bg-black/[0.02] dark:hover:bg-white/[0.03]'
                    }`}
                  >
                    <div className="font-mono text-xs font-semibold">{sk.name}</div>
                    <div className="mt-1 text-xs ody-text-muted line-clamp-2">
                      {sk.description || 'No description'}
                    </div>
                    <div className="mt-1.5 text-[11px] ody-text-muted tabular-nums">
                      Updated {formatRelativeTime(sk.updatedAt)}
                      {sk.scope ? ` · ${sk.scope}` : ''}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          <div className="lg:col-span-8 rounded-xl ody-surface border ody-border p-5">
            {activeSkill ? (
              <>
                <div className="pb-4 border-b ody-border">
                  <h2 className="font-mono text-sm font-semibold">{activeSkill.name}</h2>
                  <p className="mt-1 text-xs ody-text-muted">{activeSkill.description}</p>
                </div>
                <pre className="mt-4 font-mono text-xs leading-relaxed whitespace-pre-wrap overflow-x-auto">
                  {activeSkill.content}
                </pre>
              </>
            ) : (
              <div className="py-16 text-center text-xs ody-text-muted">
                Select a skill on the left to inspect its markdown definition.
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: MEMORY */}
      {tab === 'memory' && (
        <section className="rounded-xl ody-surface border ody-border overflow-hidden">
          {filteredMemory.length === 0 ? (
            <div className="p-10 text-center text-xs ody-text-muted">
              No persistent memory records synced.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b ody-border text-[11px] font-medium ody-text-muted">
                    <th className="py-3 px-5">Namespace</th>
                    <th className="py-3 px-4">Stored Context</th>
                    <th className="py-3 px-5 text-right">Recorded</th>
                  </tr>
                </thead>
                <tbody className="divide-y ody-border text-xs">
                  {filteredMemory.map((item) => (
                    <tr
                      key={item.id}
                      className="hover:bg-black/[0.02] dark:hover:bg-white/[0.03] transition-colors"
                    >
                      <td className="py-3 px-5 font-mono ody-text-muted whitespace-nowrap align-top">
                        {item.namespace}
                      </td>
                      <td className="py-3 px-4 leading-relaxed">{item.content}</td>
                      <td className="py-3 px-5 text-right ody-text-muted tabular-nums whitespace-nowrap align-top">
                        {formatRelativeTime(item.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* TAB 3: MCP SERVERS */}
      {tab === 'mcp' && (
        <section className="rounded-xl ody-surface border ody-border overflow-hidden">
          {mcpServers.length === 0 ? (
            <div className="p-10 text-center text-xs ody-text-muted">
              No MCP servers reported. Note: <span className="font-mono">/api/mcp/servers</span> may
              require admin permissions on Odysseus.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b ody-border text-[11px] font-medium ody-text-muted">
                    <th className="py-3 px-5">Server</th>
                    <th className="py-3 px-4">Transport</th>
                    <th className="py-3 px-4">Command / URL</th>
                    <th className="py-3 px-4 text-right">Tools</th>
                    <th className="py-3 px-5 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y ody-border text-xs">
                  {mcpServers.map((srv) => (
                    <tr
                      key={srv.id}
                      className="hover:bg-black/[0.02] dark:hover:bg-white/[0.03] transition-colors"
                    >
                      <td className="py-3 px-5 font-semibold whitespace-nowrap">{srv.name}</td>
                      <td className="py-3 px-4 font-mono ody-text-muted whitespace-nowrap">
                        {srv.transport}
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] ody-text-muted max-w-md truncate">
                        {srv.command}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {srv.toolCount}
                      </td>
                      <td className="py-3 px-5 text-right whitespace-nowrap">
                        <span
                          className={
                            srv.status === 'connected'
                              ? 'font-medium text-emerald-600 dark:text-emerald-400'
                              : srv.status === 'error'
                                ? 'font-medium text-red-600 dark:text-red-400'
                                : 'ody-text-muted'
                          }
                        >
                          {srv.status === 'connected'
                            ? 'Connected'
                            : srv.status === 'error'
                              ? 'Error'
                              : 'Disabled'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
