import {
  ActiveRouteMode,
  DEFAULT_ENDPOINTS,
  InstanceProfile,
  OdysseusDocument,
  OdysseusMcpServer,
  OdysseusMemoryEntry,
  OdysseusMessage,
  OdysseusModel,
  OdysseusNote,
  OdysseusPref,
  OdysseusSession,
  OdysseusSkill,
  OdysseusTask,
  OdysseusTokenInfo,
  ServerRelayConfig,
  SyncModuleReport,
  WorkspaceSnapshot,
} from '../types/odysseus';
import { handleSandboxRequest, streamSandboxChat } from './sandboxAdapter';
import { getOwnerIdToken } from '../firebase';

async function buildOwnerAuthHeaders(
  extra: Record<string, string> = {}
): Promise<Record<string, string>> {
  const headers: Record<string, string> = { ...extra };
  const idToken = await getOwnerIdToken();
  if (idToken) {
    headers['X-Firebase-Auth'] = idToken;
  }
  return headers;
}

export interface RequestResult {
  ok: boolean;
  status: number;
  data: unknown;
  latencyMs: number;
  error?: string;
  usedRoute?: ActiveRouteMode;
}

let outboundKillswitchEngaged = false;
const activeOutboundControllers = new Set<AbortController>();

export function setOutboundKillswitch(engaged: boolean): void {
  outboundKillswitchEngaged = engaged;
  if (engaged) {
    for (const ctrl of activeOutboundControllers) {
      try {
        ctrl.abort();
      } catch {
        // Ignore
      }
    }
    activeOutboundControllers.clear();
  }
}

export function isOutboundKillswitchActive(): boolean {
  return outboundKillswitchEngaged;
}

function trackController(controller: AbortController): () => void {
  activeOutboundControllers.add(controller);
  return () => {
    activeOutboundControllers.delete(controller);
  };
}

export async function fetchRelayConfig(): Promise<ServerRelayConfig> {
  try {
    const headers = await buildOwnerAuthHeaders();
    const res = await fetch('/api/relay/config', { headers });
    if (!res.ok) {
      return { hasServerDefault: false, defaultOrigin: null, hasServerToken: false };
    }
    return (await res.json()) as ServerRelayConfig;
  } catch {
    return { hasServerDefault: false, defaultOrigin: null, hasServerToken: false };
  }
}

export function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

export function isLikelyPrivateOrLocalUrl(url: string): boolean {
  try {
    const parsed = new URL(url.trim());
    const host = parsed.hostname.toLowerCase();
    if (parsed.protocol === 'http:') return true;
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return true;
    if (host.startsWith('192.168.') || host.startsWith('10.') || host.startsWith('100.')) return true;
    if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(host)) return true;
    return false;
  } catch {
    return false;
  }
}

export function isValidHttpsTunnelUrl(url: string): boolean {
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol !== 'https:') return false;
    return !isLikelyPrivateOrLocalUrl(url);
  } catch {
    return false;
  }
}

export function isMixedContentBlockedUrl(url: string): boolean {
  if (typeof window === 'undefined') return false;
  if (window.location.protocol !== 'https:') return false;
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    return host !== 'localhost' && host !== '127.0.0.1' && host !== '::1';
  } catch {
    return false;
  }
}

async function sendRelayRequest(
  targetUrl: string,
  useServerDefault: boolean,
  token: string,
  path: string,
  method: string,
  body: unknown,
  started: number,
  usedRoute: ActiveRouteMode
): Promise<RequestResult> {
  const relayController = new AbortController();
  const untrackRelay = trackController(relayController);
  try {
    const headers = await buildOwnerAuthHeaders({ 'Content-Type': 'application/json' });
    const res = await fetch('/api/relay/request', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        targetUrl,
        useServerDefault,
        path,
        method,
        body,
        token: token || undefined,
      }),
      signal: relayController.signal,
    });
    untrackRelay();
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      status?: number;
      data?: unknown;
      error?: string;
    };
    const latencyMs = Math.round(performance.now() - started);
    if (json.error && !('data' in json)) {
      return {
        ok: false,
        status: res.status,
        data: json,
        latencyMs,
        error: json.error,
        usedRoute,
      };
    }
    const upstreamStatus = json.status ?? res.status;
    const upstreamOk = json.ok ?? res.ok;
    return {
      ok: upstreamOk,
      status: upstreamStatus,
      data: json.data ?? json,
      latencyMs,
      error: upstreamOk ? undefined : extractErrorMessage(json.data ?? json, upstreamStatus),
      usedRoute,
    };
  } catch (err) {
    untrackRelay();
    return {
      ok: false,
      status: 0,
      data: null,
      latencyMs: Math.round(performance.now() - started),
      error: outboundKillswitchEngaged
        ? 'Connection terminated by Emergency Killswitch.'
        : err instanceof Error
          ? err.message
          : 'Relay network error',
      usedRoute,
    };
  }
}

export async function testTunnelEndpoint(
  tunnelUrl: string,
  token: string
): Promise<{ ok: boolean; status: number; latencyMs: number; message: string }> {
  const cleaned = normalizeBaseUrl(tunnelUrl);
  if (!cleaned) {
    return { ok: false, status: 0, latencyMs: 0, message: 'Enter an HTTPS tunnel URL first.' };
  }
  if (!isValidHttpsTunnelUrl(cleaned)) {
    return {
      ok: false,
      status: 0,
      latencyMs: 0,
      message: 'Fallback tunnel must be a public https:// URL (e.g. Tailscale Funnel or Cloudflare Tunnel).',
    };
  }
  const started = performance.now();
  const res = await sendRelayRequest(
    cleaned,
    false,
    token,
    DEFAULT_ENDPOINTS.settings,
    'GET',
    undefined,
    started,
    'tunnel_failover'
  );
  if (res.ok) {
    return {
      ok: true,
      status: res.status,
      latencyMs: res.latencyMs,
      message: `HTTPS tunnel verified (${res.latencyMs} ms).`,
    };
  }
  if (res.status === 401 || res.status === 403) {
    return {
      ok: true,
      status: res.status,
      latencyMs: res.latencyMs,
      message: `HTTPS tunnel reachable (${res.latencyMs} ms) — Bearer token required for data sync.`,
    };
  }
  return {
    ok: false,
    status: res.status,
    latencyMs: res.latencyMs,
    message: res.error || `Tunnel check failed (HTTP ${res.status || 'Network Error'}).`,
  };
}

export async function odysseusRequest(
  profile: InstanceProfile,
  token: string,
  path: string,
  options: { method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; body?: unknown } = {}
): Promise<RequestResult> {
  const method = options.method || 'GET';
  const started = performance.now();

  if (outboundKillswitchEngaged) {
    return {
      ok: false,
      status: 0,
      data: null,
      latencyMs: 0,
      error: 'Emergency Killswitch is active — all remote connections are blocked.',
    };
  }

  if (profile.transport === 'sandbox') {
    const result = await handleSandboxRequest(method, path, options.body);
    return {
      ...result,
      latencyMs: Math.round(performance.now() - started),
      error: result.ok ? undefined : extractErrorMessage(result.data, result.status),
      usedRoute: 'sandbox',
    };
  }

  if (profile.transport === 'relay') {
    return sendRelayRequest(
      profile.baseUrl,
      Boolean(profile.useServerDefault),
      token,
      path,
      method,
      options.body,
      started,
      'relay'
    );
  }

  // Direct browser fetch (for localhost:7011, LAN, Tailscale, or CORS-enabled HTTPS hosts)
  // with optional automatic failover to an HTTPS tunnel via Server Relay
  const base = normalizeBaseUrl(profile.baseUrl);
  const fallbackUrl = profile.autoFailover
    ? normalizeBaseUrl(profile.fallbackTunnelUrl || '')
    : '';
  const hasValidFallback = Boolean(fallbackUrl && isValidHttpsTunnelUrl(fallbackUrl));

  if (!base) {
    if (hasValidFallback) {
      return sendRelayRequest(
        fallbackUrl,
        false,
        token,
        path,
        method,
        options.body,
        started,
        'tunnel_failover'
      );
    }
    return { ok: false, status: 0, data: null, latencyMs: 0, error: 'Missing Odysseus URL.' };
  }

  // If browser would block plain HTTP LAN fetch from an HTTPS page, fail over immediately
  if (hasValidFallback && isMixedContentBlockedUrl(base)) {
    return sendRelayRequest(
      fallbackUrl,
      false,
      token,
      path,
      method,
      options.body,
      started,
      'tunnel_failover'
    );
  }

  const directRoute: ActiveRouteMode = base.startsWith('https://')
    ? 'direct_https'
    : 'direct_http';

  // Headers strictly within odysseus/app.py CORSMiddleware allow_headers
  const headers: Record<string, string> = {
    Accept: 'application/json, text/plain',
  };
  if (profile.authMode !== 'cookie' && token.trim()) {
    headers.Authorization = `Bearer ${token.trim()}`;
  }
  if (options.body !== undefined && method !== 'GET' && method !== 'DELETE') {
    headers['Content-Type'] = 'application/json';
  }

  const controller = new AbortController();
  const untrackDirect = trackController(controller);
  const timeoutMs = hasValidFallback ? 4_500 : 18_000;
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${base}${path}`, {
      method,
      headers,
      credentials: profile.authMode === 'cookie' ? 'include' : 'same-origin',
      body:
        options.body !== undefined && method !== 'GET' && method !== 'DELETE'
          ? JSON.stringify(options.body)
          : undefined,
      signal: controller.signal,
    });
    window.clearTimeout(timer);
    untrackDirect();

    const contentType = res.headers.get('content-type') || '';
    const text = await res.text();
    let data: unknown = text;
    if (contentType.includes('application/json') && text.trim()) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }
    const latencyMs = Math.round(performance.now() - started);
    return {
      ok: res.ok,
      status: res.status,
      data,
      latencyMs,
      error: res.ok ? undefined : extractErrorMessage(data, res.status, profile.authMode),
      usedRoute: directRoute,
    };
  } catch (err) {
    window.clearTimeout(timer);
    untrackDirect();

    // Automatic LAN -> HTTPS tunnel failover when leaving home Wi-Fi or when LAN times out
    if (!outboundKillswitchEngaged && hasValidFallback) {
      return sendRelayRequest(
        fallbackUrl,
        false,
        token,
        path,
        method,
        options.body,
        started,
        'tunnel_failover'
      );
    }

    const latencyMs = Math.round(performance.now() - started);
    const isAbort = err instanceof Error && err.name === 'AbortError';
    const mixedContentHint =
      isMixedContentBlockedUrl(base)
        ? ' Browsers block plain HTTP LAN requests from an HTTPS page—use a LAN HTTPS proxy (Tailscale Serve / Caddy), allow Insecure Content in Chrome Site Settings, or enable HTTPS Tunnel Failover.'
        : ' Verify APP_BIND=0.0.0.0 and ALLOWED_ORIGINS includes this app origin in your PC Odysseus .env.';

    return {
      ok: false,
      status: 0,
      data: null,
      latencyMs,
      error: outboundKillswitchEngaged
        ? 'Connection terminated by Emergency Killswitch.'
        : isAbort
          ? 'Request timed out. Verify your PC is awake and Odysseus is bound to 0.0.0.0 on port 7011 or 7000.'
          : `Direct LAN connection failed.${mixedContentHint}`,
      usedRoute: directRoute,
    };
  }
}

export interface LanLoginResult {
  ok: boolean;
  authenticated: boolean;
  username?: string;
  sessionToken?: string;
  detail: string;
  error?: string;
}

/**
 * Authenticates directly against a LAN Odysseus instance via POST /api/auth/login
 * using credentials: 'include' so Odysseus sets its SESSION_COOKIE cross-origin
 * (requires ALLOWED_ORIGINS to include this app's origin on the PC).
 * Passwords are sent once over the user's LAN and never persisted.
 */
export async function loginToLanOdysseus(
  rawBaseUrl: string,
  username: string,
  password: string,
  loginPath = DEFAULT_ENDPOINTS.authLogin
): Promise<LanLoginResult> {
  if (outboundKillswitchEngaged) {
    return {
      ok: false,
      authenticated: false,
      detail: 'Blocked',
      error: 'Emergency Killswitch is active — disarm before signing in.',
    };
  }
  const base = normalizeBaseUrl(rawBaseUrl);
  if (!base) {
    return {
      ok: false,
      authenticated: false,
      detail: 'Missing URL',
      error: 'Enter your Odysseus LAN URL first.',
    };
  }

  const controller = new AbortController();
  const untrack = trackController(controller);
  const timer = window.setTimeout(() => controller.abort(), 10_000);

  try {
    const res = await fetch(`${base}${loginPath}`, {
      method: 'POST',
      mode: 'cors',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        username: username.trim() || 'admin',
        password,
      }),
      signal: controller.signal,
    });
    window.clearTimeout(timer);
    untrack();

    const text = await res.text();
    let json: Record<string, unknown> = {};
    if (text.trim()) {
      try {
        const parsed = JSON.parse(text);
        if (parsed && typeof parsed === 'object') {
          json = parsed as Record<string, unknown>;
        }
      } catch {
        // Plain text response
      }
    }

    if (!res.ok) {
      const msg =
        typeof json.detail === 'string'
          ? json.detail
          : typeof json.error === 'string'
            ? json.error
            : res.status === 401 || res.status === 403
              ? 'Invalid Odysseus username or password.'
              : `Login failed (HTTP ${res.status}).`;
      return { ok: false, authenticated: false, detail: msg, error: msg };
    }

    const returnedToken =
      typeof json.token === 'string' && json.token.trim()
        ? json.token.trim()
        : typeof json.access_token === 'string' && json.access_token.trim()
          ? json.access_token.trim()
          : undefined;

    // Verify whether the browser accepted & sends the cross-origin SESSION_COOKIE
    let cookieVerified = false;
    try {
      const statusRes = await fetch(`${base}${DEFAULT_ENDPOINTS.authStatus}`, {
        method: 'GET',
        mode: 'cors',
        credentials: 'include',
        headers: { Accept: 'application/json' },
      });
      if (statusRes.ok) {
        const statusJson = (await statusRes.json().catch(() => ({}))) as Record<string, unknown>;
        cookieVerified =
          statusJson.authenticated === true ||
          statusJson.logged_in === true ||
          statusJson.auth_enabled === false ||
          Boolean(statusJson.user || statusJson.username);
      }
    } catch {
      // Ignore secondary verification error
    }

    const resolvedUser =
      typeof json.username === 'string'
        ? json.username
        : typeof (json.user as Record<string, unknown> | undefined)?.username === 'string'
          ? String((json.user as Record<string, unknown>).username)
          : username.trim() || 'admin';

    return {
      ok: true,
      authenticated: true,
      username: resolvedUser,
      sessionToken: returnedToken,
      detail: cookieVerified
        ? `Signed in as ${resolvedUser} (LAN admin session verified).`
        : `Signed in as ${resolvedUser}. Note: if cross-site cookies are blocked on plain HTTP, use a LAN HTTPS proxy or an ody_ API token.`,
    };
  } catch (err) {
    window.clearTimeout(timer);
    untrack();
    const isMixed = isMixedContentBlockedUrl(base);
    return {
      ok: false,
      authenticated: false,
      detail: 'Login request failed',
      error: isMixed
        ? 'Browser blocked plain HTTP login from this HTTPS page. Use a LAN HTTPS proxy (Tailscale Serve / Caddy) or allow Insecure Content in Chrome Site Settings.'
        : err instanceof Error && err.name === 'AbortError'
          ? 'Login request timed out. Check that Odysseus is reachable on your LAN.'
          : 'Could not reach /api/auth/login. Ensure ALLOWED_ORIGINS includes this app origin in your PC .env.',
    };
  }
}

export async function checkLanAuthStatus(
  rawBaseUrl: string,
  token = '',
  useCookie = false
): Promise<{
  reachable: boolean;
  authEnabled: boolean | null;
  authenticated: boolean;
  username?: string;
  version?: string;
}> {
  const base = normalizeBaseUrl(rawBaseUrl);
  if (!base || outboundKillswitchEngaged) {
    return { reachable: false, authEnabled: null, authenticated: false };
  }
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (!useCookie && token.trim()) {
    headers.Authorization = `Bearer ${token.trim()}`;
  }
  try {
    const res = await fetch(`${base}${DEFAULT_ENDPOINTS.authStatus}`, {
      method: 'GET',
      mode: 'cors',
      credentials: useCookie ? 'include' : 'same-origin',
      headers,
    });
    if (!res.ok) {
      return {
        reachable: res.status === 401 || res.status === 403,
        authEnabled: res.status === 401 || res.status === 403 ? true : null,
        authenticated: false,
      };
    }
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const authEnabled =
      typeof data.auth_enabled === 'boolean'
        ? data.auth_enabled
        : typeof data.authEnabled === 'boolean'
          ? data.authEnabled
          : null;
    const authenticated =
      authEnabled === false ||
      data.authenticated === true ||
      data.logged_in === true ||
      Boolean(data.user || data.username);
    const username =
      typeof data.username === 'string'
        ? data.username
        : typeof (data.user as Record<string, unknown> | undefined)?.username === 'string'
          ? String((data.user as Record<string, unknown>).username)
          : undefined;
    return {
      reachable: true,
      authEnabled,
      authenticated,
      username,
      version: typeof data.version === 'string' ? data.version : undefined,
    };
  } catch {
    return { reachable: false, authEnabled: null, authenticated: false };
  }
}

function extractErrorMessage(data: unknown, status: number, authMode?: string): string {
  if (data && typeof data === 'object') {
    const obj = data as Record<string, unknown>;
    if (typeof obj.detail === 'string') return obj.detail;
    if (typeof obj.error === 'string') return obj.error;
    if (typeof obj.message === 'string') return obj.message;
  }
  if (status === 401) {
    return 'Authentication required — provide an ody_ Bearer token or sign in with Admin Login.';
  }
  if (status === 403) {
    return authMode === 'token'
      ? 'Forbidden (HTTP 403) — Odysseus restricts some admin routes to Admin Login cookie sessions instead of scoped ody_ tokens.'
      : 'Access forbidden (HTTP 403) — verify admin session or token scopes.';
  }
  if (status === 404) {
    return 'Endpoint not available on this Odysseus build.';
  }
  return `HTTP ${status || 'Network Error'}`;
}

function asArray(data: unknown, candidateKeys: string[]): unknown[] {
  if (Array.isArray(data)) return data;
  if (data && typeof data === 'object') {
    const obj = data as Record<string, unknown>;
    for (const key of candidateKeys) {
      if (Array.isArray(obj[key])) return obj[key] as unknown[];
    }
  }
  return [];
}

export function normalizeModels(data: unknown): OdysseusModel[] {
  const list = asArray(data, ['models', 'data', 'items', 'entries']);
  return list
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((m, idx) => {
      const id = String(m.id || m.model || m.name || `model-${idx}`);
      const name = String(m.name || m.display_name || id);
      const provider = String(m.provider || m.backend || m.source || 'Local Backend');
      const isCloud =
        m.backend === 'cloud' ||
        /openai|anthropic|openrouter|gemini|groq|mistral|cloud/i.test(provider + id);

      const pricingObj =
        m.pricing && typeof m.pricing === 'object' ? (m.pricing as Record<string, unknown>) : null;
      const promptPrice = pricingObj ? parseFloat(String(pricingObj.prompt ?? '')) : NaN;
      const completionPrice = pricingObj ? parseFloat(String(pricingObj.completion ?? '')) : NaN;
      const zeroPricing =
        !Number.isNaN(promptPrice) &&
        promptPrice === 0 &&
        (Number.isNaN(completionPrice) || completionPrice === 0);

      const explicitFree =
        typeof m.isFree === 'boolean'
          ? m.isFree
          : typeof m.free === 'boolean'
            ? m.free
            : !isCloud ||
              zeroPricing ||
              /:free\b/i.test(id) ||
              /\bfree\b/i.test(String(m.pricingLabel || m.tier || ''));

      const details =
        m.details && typeof m.details === 'object' ? (m.details as Record<string, unknown>) : null;
      const rawParamStr = String(
        m.parameterBillions || m.parameter_size || details?.parameter_size || ''
      );
      const parsedParam = parseFloat(rawParamStr.replace(/[^\d.]/g, ''));

      const textForHints = `${id} ${name} ${provider}`.toLowerCase();
      const isEmbedding =
        typeof m.isEmbedding === 'boolean'
          ? m.isEmbedding
          : /\b(embed|embedding|bge-|e5-|nomic-embed|mxbai-embed|rerank)\b/.test(textForHints);

      return {
        id,
        name,
        provider,
        backend: isCloud ? 'cloud' : 'local',
        isFree: explicitFree,
        pricingLabel: m.pricingLabel
          ? String(m.pricingLabel)
          : !isCloud
            ? 'Free · Local'
            : explicitFree
              ? 'Free · Cloud Tier'
              : 'Paid API',
        parameterBillions:
          !Number.isNaN(parsedParam) && parsedParam > 0 ? parsedParam : undefined,
        supportsTools:
          typeof m.supportsTools === 'boolean'
            ? m.supportsTools
            : typeof m.supports_tools === 'boolean'
              ? m.supports_tools
              : undefined,
        supportsReasoning:
          typeof m.supportsReasoning === 'boolean'
            ? m.supportsReasoning
            : typeof m.reasoning === 'boolean'
              ? m.reasoning
              : undefined,
        isEmbedding,
        size: m.size ? String(m.size) : undefined,
        quantization:
          m.quantization
            ? String(m.quantization)
            : details?.quantization_level
              ? String(details.quantization_level)
              : undefined,
        contextLength:
          typeof m.contextLength === 'number'
            ? m.contextLength
            : typeof m.context_length === 'number'
              ? m.context_length
              : undefined,
        status:
          m.status === 'loaded' || m.loaded === true
            ? 'loaded'
            : m.status === 'downloading'
              ? 'downloading'
              : 'available',
      };
    });
}

function normalizeSessions(data: unknown): OdysseusSession[] {
  const list = asArray(data, ['sessions', 'items', 'history', 'data']);
  return list
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((s, idx) => {
      const rawMessages = Array.isArray(s.messages) ? (s.messages as Record<string, unknown>[]) : undefined;
      const messages: OdysseusMessage[] | undefined = rawMessages?.map((msg, mIdx) => ({
        id: String(msg.id || `msg-${idx}-${mIdx}`),
        role:
          msg.role === 'user' || msg.role === 'assistant' || msg.role === 'system' || msg.role === 'tool'
            ? msg.role
            : 'assistant',
        content: String(msg.content ?? msg.text ?? ''),
        timestamp: String(msg.timestamp || msg.created_at || new Date().toISOString()),
        model: msg.model ? String(msg.model) : undefined,
      }));
      return {
        id: String(s.id || s.session_id || `session-${idx}`),
        title: String(s.title || s.name || 'Untitled Session'),
        model: String(s.model || s.model_id || 'default'),
        messageCount:
          typeof s.messageCount === 'number'
            ? s.messageCount
            : typeof s.message_count === 'number'
              ? s.message_count
              : messages?.length ?? 0,
        updatedAt: String(s.updatedAt || s.updated_at || s.created_at || new Date().toISOString()),
        messages,
      };
    });
}

function normalizeTasks(data: unknown): OdysseusTask[] {
  const list = asArray(data, ['tasks', 'items', 'data']);
  return list
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((t, idx) => ({
      id: String(t.id || t.task_id || `task-${idx}`),
      name: String(t.name || t.title || 'Scheduled Task'),
      prompt: String(t.prompt || t.instruction || t.description || ''),
      schedule: String(t.schedule || t.cron || 'Manual'),
      enabled: typeof t.enabled === 'boolean' ? t.enabled : t.active !== false,
      status:
        t.status === 'running' || t.status === 'completed' || t.status === 'failed'
          ? t.status
          : 'idle',
      lastRunAt: t.lastRunAt
        ? String(t.lastRunAt)
        : t.last_run_at
          ? String(t.last_run_at)
          : null,
      lastOutput: t.lastOutput
        ? String(t.lastOutput)
        : t.last_output
          ? String(t.last_output)
          : undefined,
      model: t.model ? String(t.model) : undefined,
    }));
}

function normalizeSkills(data: unknown): OdysseusSkill[] {
  const list = asArray(data, ['skills', 'items', 'data']);
  return list
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((sk, idx) => ({
      id: String(sk.id || sk.slug || sk.name || `skill-${idx}`),
      name: String(sk.name || sk.title || `skill-${idx}`),
      description: String(sk.description || sk.summary || ''),
      content: String(sk.content || sk.markdown || sk.body || ''),
      updatedAt: String(sk.updatedAt || sk.updated_at || new Date().toISOString()),
      scope: sk.scope ? String(sk.scope) : undefined,
    }));
}

function normalizeDocuments(data: unknown): OdysseusDocument[] {
  const list = asArray(data, ['documents', 'docs', 'items', 'data']);
  return list
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((doc, idx) => {
      const content = String(doc.content || doc.body || '');
      const fmt = String(doc.format || doc.type || 'markdown').toLowerCase();
      return {
        id: String(doc.id || doc.doc_id || `doc-${idx}`),
        title: String(doc.title || doc.name || 'Untitled Document'),
        format:
          fmt === 'html' || fmt === 'csv' || fmt === 'text' ? fmt : 'markdown',
        content,
        updatedAt: String(doc.updatedAt || doc.updated_at || new Date().toISOString()),
        wordCount:
          typeof doc.wordCount === 'number'
            ? doc.wordCount
            : content.trim()
              ? content.trim().split(/\s+/).length
              : 0,
      };
    });
}

function normalizeNotes(data: unknown): OdysseusNote[] {
  const list = asArray(data, ['notes', 'items', 'data']);
  return list
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((n, idx) => ({
      id: String(n.id || `note-${idx}`),
      title: String(n.title || 'Note'),
      body: String(n.body || n.content || n.text || ''),
      pinned: Boolean(n.pinned),
      updatedAt: String(n.updatedAt || n.updated_at || new Date().toISOString()),
    }));
}

function normalizeMemory(data: unknown): OdysseusMemoryEntry[] {
  const list = asArray(data, ['items', 'memories', 'memory', 'entries', 'data']);
  return list
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((m, idx) => ({
      id: String(m.id || `mem-${idx}`),
      namespace: String(m.namespace || m.category || m.scope || 'default'),
      content: String(m.content || m.text || m.fact || m.value || ''),
      createdAt: String(m.createdAt || m.created_at || new Date().toISOString()),
    }));
}

function normalizeMcpServers(data: unknown): OdysseusMcpServer[] {
  const list = asArray(data, ['servers', 'items', 'mcp_servers', 'data']);
  return list
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((srv, idx) => ({
      id: String(srv.id || srv.name || `mcp-${idx}`),
      name: String(srv.name || `server-${idx}`),
      command: String(srv.command || srv.url || ''),
      transport: String(srv.transport || 'stdio'),
      enabled: srv.enabled !== false,
      toolCount: typeof srv.toolCount === 'number' ? srv.toolCount : Array.isArray(srv.tools) ? srv.tools.length : 0,
      status:
        srv.status === 'connected' || srv.status === 'error'
          ? srv.status
          : srv.enabled === false
            ? 'disconnected'
            : 'connected',
    }));
}

function normalizePrefs(data: unknown): OdysseusPref[] {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return [];
  const obj = data as Record<string, unknown>;
  const source =
    obj.prefs && typeof obj.prefs === 'object' && !Array.isArray(obj.prefs)
      ? (obj.prefs as Record<string, unknown>)
      : obj;
  return Object.entries(source).map(([key, value]) => ({
    key,
    value,
    category: key.includes('_') ? key.split('_')[0] : 'general',
  }));
}

function normalizeTokens(data: unknown): OdysseusTokenInfo[] {
  const list = asArray(data, ['tokens', 'items', 'data']);
  return list
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((t, idx) => ({
      id: String(t.id || `tok-${idx}`),
      name: String(t.name || t.label || 'API Token'),
      prefix: String(t.prefix || t.token_prefix || 'ody_…'),
      createdAt: String(t.createdAt || t.created_at || new Date().toISOString()),
      lastUsedAt: t.lastUsedAt
        ? String(t.lastUsedAt)
        : t.last_used_at
          ? String(t.last_used_at)
          : null,
      scopes: Array.isArray(t.scopes) ? t.scopes.map(String) : ['workspace'],
    }));
}

function classifyStatus(res: RequestResult): SyncModuleReport['status'] {
  if (res.ok) return 'ok';
  if (res.status === 401 || res.status === 403) return 'auth_required';
  if (res.status === 404 || res.status === 405) return 'unavailable';
  return 'error';
}

export async function syncWorkspaceSnapshot(
  profile: InstanceProfile,
  token: string
): Promise<{
  reachable: boolean;
  snapshot: WorkspaceSnapshot;
  summaryError?: string;
  activeRoute: ActiveRouteMode;
}> {
  const ep = { ...DEFAULT_ENDPOINTS, ...profile.endpoints };
  const syncedAt = new Date().toISOString();

  const [
    healthRes,
    authStatusRes,
    settingsRawRes,
    modelsRes,
    sessionsRes,
    tasksRawRes,
    skillsRes,
    documentsRes,
    notesRes,
    memoryRes,
    mcpRes,
    prefsRes,
    tokensRawRes,
  ] = await Promise.all([
    odysseusRequest(profile, token, ep.health),
    odysseusRequest(profile, token, ep.authStatus),
    odysseusRequest(profile, token, ep.settings),
    odysseusRequest(profile, token, ep.models),
    odysseusRequest(profile, token, ep.sessions),
    odysseusRequest(profile, token, ep.tasks),
    odysseusRequest(profile, token, ep.skills),
    odysseusRequest(profile, token, ep.documents),
    odysseusRequest(profile, token, ep.notes),
    odysseusRequest(profile, token, ep.memory),
    odysseusRequest(profile, token, ep.mcpServers),
    odysseusRequest(profile, token, ep.prefs),
    odysseusRequest(profile, token, ep.tokens),
  ]);

  // Graceful route fallbacks matching real odysseus-dev/odysseus commits
  let tasksRes = tasksRawRes;
  let effectiveTasksEndpoint = ep.tasks;
  if (!tasksRes.ok && (tasksRes.status === 404 || tasksRes.status === 405) && ep.todos && ep.todos !== ep.tasks) {
    const todosFallback = await odysseusRequest(profile, token, ep.todos);
    if (todosFallback.ok || todosFallback.status === 401 || todosFallback.status === 403) {
      tasksRes = todosFallback;
      effectiveTasksEndpoint = ep.todos;
    }
  }

  let tokensRes = tokensRawRes;
  let effectiveTokensEndpoint = ep.tokens;
  if (!tokensRes.ok && (tokensRes.status === 403 || tokensRes.status === 404) && ep.tokens === '/api/tokens') {
    const selfTokensFallback = await odysseusRequest(profile, token, '/api/tokens/self');
    if (selfTokensFallback.ok) {
      tokensRes = selfTokensFallback;
      effectiveTokensEndpoint = '/api/tokens/self';
    }
  }

  const settingsRes =
    settingsRawRes.ok
      ? settingsRawRes
      : authStatusRes.ok
        ? authStatusRes
        : healthRes.ok
          ? healthRes
          : settingsRawRes;
  const effectiveSettingsEndpoint = settingsRawRes.ok
    ? ep.settings
    : authStatusRes.ok
      ? ep.authStatus
      : healthRes.ok
        ? ep.health
        : ep.settings;

  const mergedSettings: Record<string, unknown> = {
    ...(healthRes.ok && healthRes.data && typeof healthRes.data === 'object'
      ? (healthRes.data as Record<string, unknown>)
      : {}),
    ...(authStatusRes.ok && authStatusRes.data && typeof authStatusRes.data === 'object'
      ? (authStatusRes.data as Record<string, unknown>)
      : {}),
    ...(settingsRawRes.ok && settingsRawRes.data && typeof settingsRawRes.data === 'object'
      ? (settingsRawRes.data as Record<string, unknown>)
      : {}),
  };

  const settings = mergedSettings;
  const models = modelsRes.ok ? normalizeModels(modelsRes.data) : [];
  const sessions = sessionsRes.ok ? normalizeSessions(sessionsRes.data) : [];
  const tasks = tasksRes.ok ? normalizeTasks(tasksRes.data) : [];
  const skills = skillsRes.ok ? normalizeSkills(skillsRes.data) : [];
  const documents = documentsRes.ok ? normalizeDocuments(documentsRes.data) : [];
  const notes = notesRes.ok ? normalizeNotes(notesRes.data) : [];
  const memory = memoryRes.ok ? normalizeMemory(memoryRes.data) : [];
  const mcpServers = mcpRes.ok ? normalizeMcpServers(mcpRes.data) : [];
  const prefs = prefsRes.ok ? normalizePrefs(prefsRes.data) : [];
  const tokens = tokensRes.ok ? normalizeTokens(tokensRes.data) : [];

  const moduleReports: SyncModuleReport[] = [
    {
      key: 'settings',
      label: 'Health & Auth',
      endpoint: effectiveSettingsEndpoint,
      status: classifyStatus(settingsRes),
      httpStatus: settingsRes.status,
      itemCount: Object.keys(settings).length,
      latencyMs: settingsRes.latencyMs,
      message: settingsRes.error,
      syncedAt: settingsRes.ok ? syncedAt : null,
    },
    {
      key: 'models',
      label: 'Models & Cookbook',
      endpoint: ep.models,
      status: classifyStatus(modelsRes),
      httpStatus: modelsRes.status,
      itemCount: models.length,
      latencyMs: modelsRes.latencyMs,
      message: modelsRes.error,
      syncedAt: modelsRes.ok ? syncedAt : null,
    },
    {
      key: 'sessions',
      label: 'Chat Sessions',
      endpoint: ep.sessions,
      status: classifyStatus(sessionsRes),
      httpStatus: sessionsRes.status,
      itemCount: sessions.length,
      latencyMs: sessionsRes.latencyMs,
      message: sessionsRes.error,
      syncedAt: sessionsRes.ok ? syncedAt : null,
    },
    {
      key: 'tasks',
      label: 'Scheduled Tasks',
      endpoint: effectiveTasksEndpoint,
      status: classifyStatus(tasksRes),
      httpStatus: tasksRes.status,
      itemCount: tasks.length,
      latencyMs: tasksRes.latencyMs,
      message: tasksRes.error,
      syncedAt: tasksRes.ok ? syncedAt : null,
    },
    {
      key: 'skills',
      label: 'Agent Skills',
      endpoint: ep.skills,
      status: classifyStatus(skillsRes),
      httpStatus: skillsRes.status,
      itemCount: skills.length,
      latencyMs: skillsRes.latencyMs,
      message: skillsRes.error,
      syncedAt: skillsRes.ok ? syncedAt : null,
    },
    {
      key: 'documents',
      label: 'Documents',
      endpoint: ep.documents,
      status: classifyStatus(documentsRes),
      httpStatus: documentsRes.status,
      itemCount: documents.length,
      latencyMs: documentsRes.latencyMs,
      message: documentsRes.error,
      syncedAt: documentsRes.ok ? syncedAt : null,
    },
    {
      key: 'notes',
      label: 'Notes',
      endpoint: ep.notes,
      status: classifyStatus(notesRes),
      httpStatus: notesRes.status,
      itemCount: notes.length,
      latencyMs: notesRes.latencyMs,
      message: notesRes.error,
      syncedAt: notesRes.ok ? syncedAt : null,
    },
    {
      key: 'memory',
      label: 'Persistent Memory',
      endpoint: ep.memory,
      status: classifyStatus(memoryRes),
      httpStatus: memoryRes.status,
      itemCount: memory.length,
      latencyMs: memoryRes.latencyMs,
      message: memoryRes.error,
      syncedAt: memoryRes.ok ? syncedAt : null,
    },
    {
      key: 'mcpServers',
      label: 'MCP Servers',
      endpoint: ep.mcpServers,
      status: classifyStatus(mcpRes),
      httpStatus: mcpRes.status,
      itemCount: mcpServers.length,
      latencyMs: mcpRes.latencyMs,
      message: mcpRes.error,
      syncedAt: mcpRes.ok ? syncedAt : null,
    },
    {
      key: 'prefs',
      label: 'Preferences',
      endpoint: ep.prefs,
      status: classifyStatus(prefsRes),
      httpStatus: prefsRes.status,
      itemCount: prefs.length,
      latencyMs: prefsRes.latencyMs,
      message: prefsRes.error,
      syncedAt: prefsRes.ok ? syncedAt : null,
    },
    {
      key: 'tokens',
      label: 'API Tokens',
      endpoint: effectiveTokensEndpoint,
      status: classifyStatus(tokensRes),
      httpStatus: tokensRes.status,
      itemCount: tokens.length,
      latencyMs: tokensRes.latencyMs,
      message: tokensRes.error,
      syncedAt: tokensRes.ok ? syncedAt : null,
    },
  ];

  const allResponses = [
    healthRes,
    authStatusRes,
    settingsRes,
    modelsRes,
    sessionsRes,
    tasksRes,
    skillsRes,
    documentsRes,
    notesRes,
    memoryRes,
    mcpRes,
    prefsRes,
    tokensRes,
  ];
  const directRoute: ActiveRouteMode = normalizeBaseUrl(profile.baseUrl).startsWith('https://')
    ? 'direct_https'
    : 'direct_http';
  const activeRoute: ActiveRouteMode = allResponses.some(
    (r) => r.usedRoute === 'tunnel_failover'
  )
    ? 'tunnel_failover'
    : profile.transport === 'relay'
      ? 'relay'
      : profile.transport === 'sandbox'
        ? 'sandbox'
        : directRoute;

  const anyHttpResponse = moduleReports.some((r) => (r.httpStatus ?? 0) > 0) || healthRes.status > 0;
  const anyOk = moduleReports.some((r) => r.status === 'ok') || healthRes.ok;
  const firstError =
    settingsRes.error || modelsRes.error || sessionsRes.error || 'Could not reach Odysseus instance.';

  return {
    reachable: anyHttpResponse && (anyOk || moduleReports.some((r) => r.status === 'auth_required')),
    summaryError: anyOk ? undefined : firstError,
    activeRoute,
    snapshot: {
      syncedAt: anyOk ? syncedAt : null,
      settings,
      models,
      sessions,
      tasks,
      skills,
      documents,
      notes,
      memory,
      mcpServers,
      prefs,
      tokens,
      moduleReports,
    },
  };
}

export async function dispatchRemoteChatStream(
  profile: InstanceProfile,
  token: string,
  params: {
    prompt: string;
    model: string;
    sessionId?: string;
    history?: OdysseusMessage[];
  },
  onChunk: (text: string) => void,
  externalSignal?: AbortSignal
): Promise<{
  ok: boolean;
  fullText: string;
  sessionId?: string;
  error?: string;
  aborted?: boolean;
  usedRoute?: ActiveRouteMode;
}> {
  if (outboundKillswitchEngaged) {
    return {
      ok: false,
      fullText: '',
      error: 'Emergency Killswitch is active — remote chat streaming is blocked.',
    };
  }

  if (profile.transport === 'sandbox') {
    let accumulated = '';
    const result = await streamSandboxChat(params.prompt, params.model, params.sessionId, (piece) => {
      if (externalSignal?.aborted) return;
      accumulated += piece;
      onChunk(piece);
    });
    if (externalSignal?.aborted) {
      return {
        ok: true,
        aborted: true,
        fullText: accumulated,
        sessionId: result.sessionId,
        usedRoute: 'sandbox',
      };
    }
    return { ok: true, fullText: result.fullText, sessionId: result.sessionId, usedRoute: 'sandbox' };
  }

  const ep = { ...DEFAULT_ENDPOINTS, ...profile.endpoints };
  const openAiMessages = [
    ...(params.history || []).map((m) => ({ role: m.role, content: m.content })),
    { role: 'user', content: params.prompt },
  ];

  const payload = {
    model: params.model,
    messages: openAiMessages,
    stream: true,
    session_id: params.sessionId,
  };

  const streamController = new AbortController();
  const untrackStream = trackController(streamController);
  let userAborted = false;

  const onExternalAbort = () => {
    userAborted = true;
    try {
      streamController.abort();
    } catch {
      // Ignore
    }
  };
  if (externalSignal) {
    if (externalSignal.aborted) {
      onExternalAbort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const cleanupListeners = () => {
    untrackStream();
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  };

  const base = normalizeBaseUrl(profile.baseUrl);
  const directRoute: ActiveRouteMode = base.startsWith('https://')
    ? 'direct_https'
    : 'direct_http';
  const fallbackUrl = profile.autoFailover
    ? normalizeBaseUrl(profile.fallbackTunnelUrl || '')
    : '';
  const hasValidFallback =
    profile.transport === 'direct' && Boolean(fallbackUrl && isValidHttpsTunnelUrl(fallbackUrl));

  let activeRoute: ActiveRouteMode =
    profile.transport === 'relay' ? 'relay' : directRoute;

  const fetchViaRelay = async (targetUrl: string, useServerDefault: boolean, path: string) => {
    const headers = await buildOwnerAuthHeaders({ 'Content-Type': 'application/json' });
    return fetch('/api/relay/request', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        targetUrl,
        useServerDefault,
        path,
        method: 'POST',
        body: payload,
        token: token || undefined,
        stream: true,
      }),
      signal: streamController.signal,
    });
  };

  const tryStreamEndpoint = async (path: string): Promise<Response> => {
    if (profile.transport === 'relay') {
      activeRoute = 'relay';
      return fetchViaRelay(profile.baseUrl, Boolean(profile.useServerDefault), path);
    }

    if (hasValidFallback && (!base || isMixedContentBlockedUrl(base))) {
      activeRoute = 'tunnel_failover';
      return fetchViaRelay(fallbackUrl, false, path);
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream, application/json, text/plain',
    };
    if (profile.authMode !== 'cookie' && token.trim()) {
      headers.Authorization = `Bearer ${token.trim()}`;
    }

    try {
      activeRoute = directRoute;
      return await fetch(`${base}${path}`, {
        method: 'POST',
        headers,
        credentials: profile.authMode === 'cookie' ? 'include' : 'same-origin',
        body: JSON.stringify(payload),
        signal: streamController.signal,
      });
    } catch (err) {
      if (!userAborted && !outboundKillswitchEngaged && hasValidFallback) {
        activeRoute = 'tunnel_failover';
        return fetchViaRelay(fallbackUrl, false, path);
      }
      throw err;
    }
  };

  let fullText = '';

  try {
    let res = await tryStreamEndpoint(ep.openAiChat);
    if (res.status === 404 || res.status === 405) {
      res = await tryStreamEndpoint(ep.chatStream);
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      cleanupListeners();
      return {
        ok: false,
        fullText: '',
        error: errText || `Chat stream failed with HTTP ${res.status}`,
        usedRoute: activeRoute,
      };
    }

    if (!res.body) {
      const text = await res.text();
      onChunk(text);
      cleanupListeners();
      return { ok: true, fullText: text, sessionId: params.sessionId, usedRoute: activeRoute };
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;
        const dataStr = line.startsWith('data:') ? line.slice(5).trim() : line;
        if (dataStr === '[DONE]') continue;
        try {
          const parsed = JSON.parse(dataStr) as {
            choices?: Array<{ delta?: { content?: string }; message?: { content?: string } }>;
            delta?: string;
            content?: string;
            token?: string;
          };
          const piece =
            parsed.choices?.[0]?.delta?.content ??
            parsed.choices?.[0]?.message?.content ??
            parsed.delta ??
            parsed.content ??
            parsed.token ??
            '';
          if (piece) {
            fullText += piece;
            onChunk(piece);
          }
        } catch {
          // Plain text chunk fallback
          fullText += dataStr;
          onChunk(dataStr);
        }
      }
    }

    cleanupListeners();
    return { ok: true, fullText, sessionId: params.sessionId, usedRoute: activeRoute };
  } catch (err) {
    cleanupListeners();
    if (userAborted && !outboundKillswitchEngaged) {
      return {
        ok: true,
        aborted: true,
        fullText,
        sessionId: params.sessionId,
        usedRoute: activeRoute,
      };
    }
    return {
      ok: false,
      fullText: '',
      error: outboundKillswitchEngaged
        ? 'Chat stream terminated by Emergency Killswitch.'
        : err instanceof Error
          ? err.message
          : 'Streaming request failed.',
      usedRoute: activeRoute,
    };
  }
}
