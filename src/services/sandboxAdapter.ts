import {
  OdysseusDocument,
  OdysseusMcpServer,
  OdysseusMemoryEntry,
  OdysseusModel,
  OdysseusNote,
  OdysseusSession,
  OdysseusSkill,
  OdysseusTask,
  OdysseusTokenInfo,
} from '../types/odysseus';

interface SandboxState {
  settings: Record<string, unknown>;
  models: OdysseusModel[];
  sessions: OdysseusSession[];
  tasks: OdysseusTask[];
  skills: OdysseusSkill[];
  documents: OdysseusDocument[];
  notes: OdysseusNote[];
  memory: OdysseusMemoryEntry[];
  mcpServers: OdysseusMcpServer[];
  prefs: Record<string, unknown>;
  tokens: OdysseusTokenInfo[];
}

function createInitialSandboxState(): SandboxState {
  const now = new Date();
  const ago = (mins: number) => new Date(now.getTime() - mins * 60_000).toISOString();

  return {
    settings: {
      app_name: 'Odysseus (Local Simulator)',
      auth_enabled: true,
      port: 7011,
      vector_store: 'ChromaDB',
      search_engine: 'SearXNG',
      notifications: 'ntfy',
      default_model: 'qwen2.5:14b-instruct',
      theme: 'claude',
      accent_color: '#d97757',
      ui_scale: 100,
      ui_density: 'standard',
      host_os: 'Linux Desktop · Simulated RTX 4090 (24 GB VRAM)',
    },
    models: [
      {
        id: 'llama3.3:70b-instruct-q4',
        name: 'Llama 3.3 70B Instruct',
        provider: 'llama.cpp (Local)',
        backend: 'local',
        isFree: true,
        pricingLabel: 'Free · Local',
        parameterBillions: 70,
        supportsTools: true,
        supportsReasoning: false,
        size: '40.2 GB',
        quantization: 'Q4_K_M',
        contextLength: 65536,
        status: 'available',
      },
      {
        id: 'deepseek/deepseek-r1:free',
        name: 'DeepSeek R1 (Free Tier)',
        provider: 'OpenRouter (Free Cloud)',
        backend: 'cloud',
        isFree: true,
        pricingLabel: 'Free · Cloud Tier',
        parameterBillions: 671,
        supportsTools: true,
        supportsReasoning: true,
        contextLength: 131072,
        status: 'available',
      },
      {
        id: 'qwen2.5-coder:32b-instruct',
        name: 'Qwen 2.5 Coder 32B',
        provider: 'Ollama (Local)',
        backend: 'local',
        isFree: true,
        pricingLabel: 'Free · Local',
        parameterBillions: 32,
        supportsTools: true,
        supportsReasoning: true,
        size: '19.8 GB',
        quantization: 'Q4_K_M',
        contextLength: 65536,
        status: 'loaded',
      },
      {
        id: 'qwen2.5:14b-instruct',
        name: 'Qwen 2.5 14B Instruct',
        provider: 'Ollama (Local)',
        backend: 'local',
        isFree: true,
        pricingLabel: 'Free · Local',
        parameterBillions: 14,
        supportsTools: true,
        size: '9.0 GB',
        quantization: 'Q4_K_M',
        contextLength: 32768,
        status: 'loaded',
      },
      {
        id: 'nomic-embed-text',
        name: 'Nomic Embed Text v1.5',
        provider: 'Ollama (Embeddings)',
        backend: 'local',
        isFree: true,
        isEmbedding: true,
        pricingLabel: 'Free · Local',
        size: '274 MB',
        quantization: 'F16',
        contextLength: 8192,
        status: 'loaded',
      },
      {
        id: 'openrouter/anthropic/claude-3.7-sonnet',
        name: 'Claude 3.7 Sonnet',
        provider: 'OpenRouter (Cloud)',
        backend: 'cloud',
        isFree: false,
        pricingLabel: 'Paid API',
        supportsTools: true,
        supportsReasoning: true,
        contextLength: 200000,
        status: 'available',
      },
    ],
    sessions: [
      {
        id: 'sess-arch-01',
        title: 'Docker GPU passthrough & ChromaDB indexing check',
        model: 'qwen2.5:14b-instruct',
        messageCount: 4,
        updatedAt: ago(14),
        messages: [
          {
            id: 'm1',
            role: 'user',
            content: 'Verify whether my local Ollama container and ChromaDB volume are healthy inside docker compose.',
            timestamp: ago(22),
          },
          {
            id: 'm2',
            role: 'assistant',
            content:
              'Both services are reachable on the internal bridge network. ChromaDB holds 1,482 embedded chunks across 19 indexed documents, and Ollama reports qwen2.5:14b-instruct resident in VRAM.',
            timestamp: ago(21),
            model: 'qwen2.5:14b-instruct',
          },
          {
            id: 'm3',
            role: 'user',
            content: 'How should I expose Odysseus safely so I can manage it from my laptop away from home?',
            timestamp: ago(15),
          },
          {
            id: 'm4',
            role: 'assistant',
            content:
              'Keep docker-compose bound to 127.0.0.1:7011 and use Tailscale Serve or Funnel (`tailscale funnel 7011`) with AUTH_ENABLED=true and an `ody_` Bearer token rather than opening router ports.',
            timestamp: ago(14),
            model: 'qwen2.5:14b-instruct',
          },
        ],
      },
      {
        id: 'sess-research-02',
        title: 'Deep Research: Local RAG chunking benchmarks',
        model: 'deepseek-r1:8b',
        messageCount: 2,
        updatedAt: ago(95),
        messages: [
          {
            id: 'm5',
            role: 'user',
            content: 'Summarize optimal overlap sizes for markdown technical docs with nomic-embed-text.',
            timestamp: ago(97),
          },
          {
            id: 'm6',
            role: 'assistant',
            content:
              'Heading-aware splits targeting 450-600 tokens with 60-token overlap gave the highest recall@5 while keeping ChromaDB memory footprint low.',
            timestamp: ago(95),
            model: 'deepseek-r1:8b',
          },
        ],
      },
      {
        id: 'sess-mail-03',
        title: 'Morning IMAP Inbox Triage Summary',
        model: 'qwen2.5:14b-instruct',
        messageCount: 2,
        updatedAt: ago(240),
        messages: [
          {
            id: 'm7',
            role: 'user',
            content: 'Summarize high-priority messages from the overnight IMAP sync.',
            timestamp: ago(242),
          },
          {
            id: 'm8',
            role: 'assistant',
            content:
              '3 threads flagged as priority: hardware warranty confirmation, CalDAV calendar invite update for Thursday 14:00, and a GitHub PR review request on odysseus-dev.',
            timestamp: ago(240),
            model: 'qwen2.5:14b-instruct',
          },
        ],
      },
    ],
    tasks: [
      {
        id: 'task-imap-triage',
        name: 'Morning IMAP Triage & Digest',
        prompt: 'Scan unread IMAP threads from the last 12 hours, apply tags, and draft concise replies for priority senders.',
        schedule: '0 7 * * *',
        enabled: true,
        status: 'completed',
        lastRunAt: ago(180),
        lastOutput: 'Triaged 14 messages: 3 priority, 9 informational, 2 newsletters archived. 2 reply drafts queued.',
        model: 'qwen2.5:14b-instruct',
      },
      {
        id: 'task-caldav-brief',
        name: 'CalDAV Daily Agenda Sync',
        prompt: 'Pull upcoming CalDAV events for the next 48 hours and append preparation notes to today’s scratchpad.',
        schedule: '30 7 * * 1-5',
        enabled: true,
        status: 'idle',
        lastRunAt: ago(150),
        lastOutput: 'Synced 4 events from Fastmail CalDAV and linked 2 workspace documents.',
        model: 'qwen2.5:14b-instruct',
      },
      {
        id: 'task-memory-compact',
        name: 'Weekly Memory & Vector Compaction',
        prompt: 'Deduplicate persistent memory facts and verify ChromaDB document embeddings are synchronized.',
        schedule: '0 3 * * 0',
        enabled: true,
        status: 'idle',
        lastRunAt: ago(2880),
        lastOutput: 'Consolidated 11 duplicate entries; 0 ghost sessions detected.',
        model: 'deepseek-r1:8b',
      },
      {
        id: 'task-repo-digest',
        name: 'GitHub Release Watch (odysseus-dev)',
        prompt: 'Fetch recent commits and release notes via SearXNG and summarize breaking config changes.',
        schedule: '0 18 * * 5',
        enabled: false,
        status: 'idle',
        lastRunAt: null,
        model: 'qwen2.5:14b-instruct',
      },
    ],
    skills: [
      {
        id: 'skill-docker-ops',
        name: 'docker-compose-diagnostics',
        description: 'Inspect local container health, disk usage, and GPU runtime availability.',
        content:
          '# Docker Compose Diagnostics\n\n## Trigger\nWhen asked about container health, VRAM usage, or service restarts.\n\n## Steps\n1. Check service health endpoints (`chromadb`, `searxng`, `ntfy`).\n2. Report non-zero exit codes and memory saturation.\n3. Propose non-destructive restart commands before applying changes.',
        updatedAt: ago(420),
        scope: 'owner',
      },
      {
        id: 'skill-research-brief',
        name: 'deep-research-brief',
        description: 'Structured multi-source synthesis with inline citations and methodology caveats.',
        content:
          '# Deep Research Brief\n\n## Format\n- Executive conclusion (3 sentences max)\n- Verified findings with source links\n- Contradictions or missing evidence\n- Recommended next action',
        updatedAt: ago(1440),
        scope: 'owner',
      },
      {
        id: 'skill-mail-tone',
        name: 'concise-email-drafts',
        description: 'Style-matched reply guidelines for the IMAP/SMTP Email Assistant.',
        content:
          '# Concise Email Drafts\n\n- Keep replies under 120 words unless technical specs are requested.\n- Mirror the sender’s formality level.\n- Always list concrete dates/times in ISO or explicit weekday format.',
        updatedAt: ago(3200),
        scope: 'owner',
      },
    ],
    documents: [
      {
        id: 'doc-homelab',
        title: 'Home PC Deployment & Backup Runbook',
        format: 'markdown',
        content:
          '# Odysseus PC Runbook\n\n## Stack Layout\n- Web UI & FastAPI: `127.0.0.1:7011 -> container:7000`\n- Embeddings: ChromaDB (`./data/chroma`)\n- Local Inference: Ollama (`host.docker.internal:11434/v1`)\n\n## Remote Access Policy\nNever port-forward 7011 directly on the router. Expose only over Tailscale Serve/Funnel or an authenticated Cloudflare Tunnel.',
        updatedAt: ago(65),
        wordCount: 51,
      },
      {
        id: 'doc-benchmarks',
        title: 'Local Model Throughput Notes',
        format: 'markdown',
        content:
          '# Local Model Benchmarks (RTX 4090)\n\n| Model | Quant | Context | Tokens/sec |\n| --- | --- | --- | --- |\n| Qwen 2.5 14B | Q4_K_M | 32k | 78.4 |\n| DeepSeek R1 8B | Q4_K_M | 32k | 112.1 |\n| Llama 3.3 70B | Q3_K_M | 64k | 16.8 |',
        updatedAt: ago(610),
        wordCount: 44,
      },
    ],
    notes: [
      {
        id: 'note-1',
        title: 'API Token Rotation Reminder',
        body: 'Rotate the mobile companion `ody_` bearer token after setting up the new Tailscale ACL policy.',
        pinned: true,
        updatedAt: ago(50),
      },
      {
        id: 'note-2',
        title: 'Cookbook models to test next',
        body: 'Evaluate Qwen 2.5 Coder 32B Q4_K_M once the secondary NVMe cache volume is mounted to ./data/huggingface.',
        pinned: false,
        updatedAt: ago(380),
      },
    ],
    memory: [
      {
        id: 'mem-1',
        namespace: 'workspace.hardware',
        content: 'Primary workstation runs Docker Engine on Linux with an NVIDIA RTX 4090 (24 GB VRAM) and 64 GB RAM.',
        createdAt: ago(4320),
      },
      {
        id: 'mem-2',
        namespace: 'preferences.style',
        content: 'Prefers concise, structured technical responses without filler introductions.',
        createdAt: ago(2100),
      },
      {
        id: 'mem-3',
        namespace: 'integrations.calendar',
        content: 'CalDAV sync target is Fastmail Personal calendar; morning digest scheduled for 07:30 local time.',
        createdAt: ago(900),
      },
    ],
    mcpServers: [
      {
        id: 'mcp-fs',
        name: 'workspace-filesystem',
        command: 'npx -y @modelcontextprotocol/server-filesystem /data/workspace',
        transport: 'stdio',
        enabled: true,
        toolCount: 11,
        status: 'connected',
      },
      {
        id: 'mcp-git',
        name: 'local-git-tools',
        command: 'uvx mcp-server-git --repository /data/repos',
        transport: 'stdio',
        enabled: true,
        toolCount: 8,
        status: 'connected',
      },
      {
        id: 'mcp-searx',
        name: 'searxng-research-bridge',
        command: 'http://searxng:8080/mcp',
        transport: 'sse',
        enabled: true,
        toolCount: 4,
        status: 'connected',
      },
    ],
    prefs: {
      default_model: 'qwen2.5:14b-instruct',
      theme: 'claude',
      accent_color: '#d97757',
      ui_scale: 100,
      deep_research_max_steps: 6,
      auto_triage_email: true,
      caldav_sync_interval_min: 15,
      agent_shell_confirmation: true,
      memory_auto_extract: true,
      stream_tokens: true,
    },
    tokens: [
      {
        id: 'tok-1',
        name: 'Odysseus On-the-Fly',
        prefix: 'ody_sim_8f2a…',
        createdAt: ago(10080),
        lastUsedAt: ago(2),
        scopes: ['chat', 'tasks', 'documents', 'notes', 'prefs'],
      },
      {
        id: 'tok-2',
        name: 'Mobile Companion Bridge',
        prefix: 'ody_sim_31c9…',
        createdAt: ago(4320),
        lastUsedAt: ago(48),
        scopes: ['chat', 'notes', 'tasks:read'],
      },
    ],
  };
}

let state: SandboxState = createInitialSandboxState();

export function resetSandboxState(): void {
  state = createInitialSandboxState();
}

export async function handleSandboxRequest(
  method: string,
  path: string,
  body?: unknown
): Promise<{ ok: boolean; status: number; data: unknown }> {
  // Subtle realistic response timing
  await new Promise((r) => setTimeout(r, 90 + Math.random() * 80));

  const cleanPath = path.split('?')[0];
  const upper = method.toUpperCase();

  if (cleanPath === '/api/health' && upper === 'GET') {
    return {
      ok: true,
      status: 200,
      data: {
        status: 'ok',
        app_name: state.settings.app_name,
        version: 'simulator',
      },
    };
  }

  if (cleanPath === '/api/auth/status' && upper === 'GET') {
    return {
      ok: true,
      status: 200,
      data: {
        auth_enabled: true,
        authenticated: true,
        username: 'admin',
      },
    };
  }

  if (cleanPath === '/api/auth/settings' && upper === 'GET') {
    return { ok: true, status: 200, data: state.settings };
  }

  if ((cleanPath === '/api/models' || cleanPath === '/api/cookbook') && upper === 'GET') {
    return { ok: true, status: 200, data: { models: state.models } };
  }

  if (cleanPath === '/api/sessions' && upper === 'GET') {
    return { ok: true, status: 200, data: { sessions: state.sessions } };
  }

  if (cleanPath.startsWith('/api/sessions/') && upper === 'DELETE') {
    const id = cleanPath.replace('/api/sessions/', '');
    state.sessions = state.sessions.filter((s) => s.id !== id);
    return { ok: true, status: 200, data: { deleted: id } };
  }

  if ((cleanPath === '/api/tasks' || cleanPath === '/api/todos') && upper === 'GET') {
    return { ok: true, status: 200, data: { tasks: state.tasks } };
  }

  if (cleanPath === '/api/tasks' && upper === 'POST') {
    const input = (body || {}) as Partial<OdysseusTask>;
    const created: OdysseusTask = {
      id: `task-${Date.now().toString(36)}`,
      name: input.name || 'Untitled Scheduled Task',
      prompt: input.prompt || '',
      schedule: input.schedule || '0 9 * * *',
      enabled: input.enabled ?? true,
      status: 'idle',
      lastRunAt: null,
      model: input.model || String(state.prefs.default_model || 'qwen2.5:14b-instruct'),
    };
    state.tasks = [created, ...state.tasks];
    return { ok: true, status: 201, data: created };
  }

  const runMatch = cleanPath.match(/^\/api\/tasks\/([^/]+)\/run$/);
  if (runMatch && upper === 'POST') {
    const id = runMatch[1];
    const target = state.tasks.find((t) => t.id === id);
    if (!target) return { ok: false, status: 404, data: { detail: 'Task not found' } };
    target.status = 'completed';
    target.lastRunAt = new Date().toISOString();
    target.lastOutput = `Executed remotely via Local Simulator at ${new Date().toLocaleTimeString()} using ${target.model || 'default model'}.`;
    return { ok: true, status: 200, data: target };
  }

  const taskItemMatch = cleanPath.match(/^\/api\/tasks\/([^/]+)$/);
  if (taskItemMatch) {
    const id = taskItemMatch[1];
    if (upper === 'PUT' || upper === 'PATCH') {
      const patch = (body || {}) as Partial<OdysseusTask>;
      state.tasks = state.tasks.map((t) => (t.id === id ? { ...t, ...patch } : t));
      return { ok: true, status: 200, data: state.tasks.find((t) => t.id === id) };
    }
    if (upper === 'DELETE') {
      state.tasks = state.tasks.filter((t) => t.id !== id);
      return { ok: true, status: 200, data: { deleted: id } };
    }
  }

  if (cleanPath === '/api/skills' && upper === 'GET') {
    return { ok: true, status: 200, data: { skills: state.skills } };
  }

  if (cleanPath === '/api/skills' && upper === 'POST') {
    const input = (body || {}) as Partial<OdysseusSkill>;
    const created: OdysseusSkill = {
      id: `skill-${Date.now().toString(36)}`,
      name: input.name || 'custom-skill',
      description: input.description || 'User-authored markdown skill',
      content: input.content || '# New Skill\n',
      updatedAt: new Date().toISOString(),
      scope: 'owner',
    };
    state.skills = [created, ...state.skills];
    return { ok: true, status: 201, data: created };
  }

  if (cleanPath === '/api/documents' && upper === 'GET') {
    return { ok: true, status: 200, data: { documents: state.documents } };
  }

  if (cleanPath === '/api/documents' && upper === 'POST') {
    const input = (body || {}) as Partial<OdysseusDocument>;
    const content = input.content || '';
    const created: OdysseusDocument = {
      id: `doc-${Date.now().toString(36)}`,
      title: input.title || 'Untitled Document',
      format: input.format || 'markdown',
      content,
      updatedAt: new Date().toISOString(),
      wordCount: content.trim() ? content.trim().split(/\s+/).length : 0,
    };
    state.documents = [created, ...state.documents];
    return { ok: true, status: 201, data: created };
  }

  const docMatch = cleanPath.match(/^\/api\/documents\/([^/]+)$/);
  if (docMatch && (upper === 'PUT' || upper === 'PATCH')) {
    const id = docMatch[1];
    const patch = (body || {}) as Partial<OdysseusDocument>;
    state.documents = state.documents.map((d) => {
      if (d.id !== id) return d;
      const nextContent = patch.content ?? d.content;
      return {
        ...d,
        ...patch,
        content: nextContent,
        updatedAt: new Date().toISOString(),
        wordCount: nextContent.trim() ? nextContent.trim().split(/\s+/).length : 0,
      };
    });
    return { ok: true, status: 200, data: state.documents.find((d) => d.id === id) };
  }

  if (cleanPath === '/api/notes' && upper === 'GET') {
    return { ok: true, status: 200, data: { notes: state.notes } };
  }

  if (cleanPath === '/api/notes' && upper === 'POST') {
    const input = (body || {}) as Partial<OdysseusNote>;
    const created: OdysseusNote = {
      id: `note-${Date.now().toString(36)}`,
      title: input.title || 'Quick Note',
      body: input.body || '',
      pinned: Boolean(input.pinned),
      updatedAt: new Date().toISOString(),
    };
    state.notes = [created, ...state.notes];
    return { ok: true, status: 201, data: created };
  }

  if (cleanPath === '/api/memory' && upper === 'GET') {
    return { ok: true, status: 200, data: { items: state.memory } };
  }

  if (cleanPath === '/api/mcp/servers' && upper === 'GET') {
    return { ok: true, status: 200, data: { servers: state.mcpServers } };
  }

  if (cleanPath === '/api/prefs' && upper === 'GET') {
    return { ok: true, status: 200, data: state.prefs };
  }

  const prefMatch = cleanPath.match(/^\/api\/prefs\/(.+)$/);
  if (prefMatch && (upper === 'PUT' || upper === 'POST' || upper === 'PATCH')) {
    const key = decodeURIComponent(prefMatch[1]);
    const payload = body as { value?: unknown };
    state.prefs[key] = payload && 'value' in payload ? payload.value : body;
    return { ok: true, status: 200, data: { key, value: state.prefs[key] } };
  }

  if (cleanPath === '/api/tokens' && upper === 'GET') {
    return { ok: true, status: 200, data: { tokens: state.tokens } };
  }

  return {
    ok: false,
    status: 404,
    data: { detail: `Simulated endpoint ${upper} ${cleanPath} is not defined.` },
  };
}

export async function streamSandboxChat(
  prompt: string,
  model: string,
  sessionId: string | undefined,
  onChunk: (token: string) => void
): Promise<{ sessionId: string; fullText: string }> {
  const activeId = sessionId || `sess-${Date.now().toString(36)}`;
  const reply = `[Local Simulator · ${model}]\n\nReceived remote prompt: "${prompt.slice(0, 140)}${prompt.length > 140 ? '…' : ''}"\n\nIn a live Odysseus connection, this stream routes directly to your PC's FastAPI \`/api/chat_stream\` (or OpenAI-compatible \`/v1/chat/completions\`) endpoint with your active MCP servers (${state.mcpServers.filter((s) => s.enabled).length} connected) and persistent memory context.\n\nConnect your real Odysseus instance from the top bar whenever your PC is online to execute prompts against your local models.`;

  const tokens = reply.split(/(\s+)/);
  let assembled = '';
  for (const piece of tokens) {
    await new Promise((r) => setTimeout(r, 16));
    assembled += piece;
    onChunk(piece);
  }

  const nowIso = new Date().toISOString();
  const existing = state.sessions.find((s) => s.id === activeId);
  const userMsg = {
    id: `u-${Date.now()}`,
    role: 'user' as const,
    content: prompt,
    timestamp: nowIso,
  };
  const assistantMsg = {
    id: `a-${Date.now() + 1}`,
    role: 'assistant' as const,
    content: assembled,
    timestamp: nowIso,
    model,
  };

  if (existing) {
    existing.messages = [...(existing.messages || []), userMsg, assistantMsg];
    existing.messageCount = existing.messages.length;
    existing.updatedAt = nowIso;
    existing.model = model;
  } else {
    state.sessions = [
      {
        id: activeId,
        title: prompt.slice(0, 54) || 'Remote Session',
        model,
        messageCount: 2,
        updatedAt: nowIso,
        messages: [userMsg, assistantMsg],
      },
      ...state.sessions,
    ];
  }

  return { sessionId: activeId, fullText: assembled };
}
