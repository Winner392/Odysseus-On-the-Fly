import { AuthMode, DEFAULT_ENDPOINTS, InstanceProfile, TransportMode } from '../types/odysseus';
import { isLikelyPrivateOrLocalUrl, isOutboundKillswitchActive, normalizeBaseUrl } from './odysseusClient';

export interface DiscoveredOdysseusEndpoint {
  url: string;
  host: string;
  port: number;
  scheme: 'http' | 'https';
  transport: TransportMode;
  suggestedAuthMode: AuthMode;
  status: 'verified' | 'open_lan' | 'auth_required' | 'reachable_cors';
  version?: string;
  latencyMs: number;
  label: string;
  detail: string;
}

export interface NetworkScanProgress {
  scanned: number;
  total: number;
  running: boolean;
  detectedSubnet: string | null;
  mixedContentLikelyBlocked: boolean;
}

export interface DirectProbeDiagnostics {
  ok: boolean;
  endpoint?: DiscoveredOdysseusEndpoint;
  reason:
    | 'ok'
    | 'auth_required'
    | 'cors_origin_missing'
    | 'mixed_content'
    | 'unreachable_or_loopback'
    | 'killswitch'
    | 'invalid_target';
  message: string;
  fixSteps: string[];
  envSnippet?: string;
}

const IPV4_REGEX =
  /\b((?:10|172\.(?:1[6-9]|2\d|3[0-1])|192\.168|100\.(?:64|[6-9]\d|1[01]\d|12[0-7]))\.\d{1,3})\.\d{1,3}\b/;

export function getCurrentAppOrigin(): string {
  if (typeof window === 'undefined') return 'https://your-app-origin';
  return window.location.origin;
}

/**
 * Generates an origin-pinned .env configuration snippet matching odysseus-dev/odysseus
 * (docker-compose.yml + odysseus/app.py CORSMiddleware).
 */
export function buildOdysseusLanEnvSnippet(port = 7011, appOrigin = getCurrentAppOrigin()): string {
  const safePort = Math.min(65535, Math.max(1, Math.round(port || 7011)));
  return [
    `APP_BIND=0.0.0.0`,
    `APP_PORT=${safePort}`,
    `AUTH_ENABLED=true`,
    `ALLOWED_ORIGINS=http://localhost:${safePort},http://127.0.0.1:${safePort},${appOrigin}`,
  ].join('\n');
}

export function buildTailscaleServeCommand(port = 7011): string {
  const safePort = Math.min(65535, Math.max(1, Math.round(port || 7011)));
  return `tailscale serve --bg http://127.0.0.1:${safePort}`;
}

export function buildCaddyLanCommand(lanHost = 'odysseus.local', port = 7011): string {
  const safePort = Math.min(65535, Math.max(1, Math.round(port || 7011)));
  return `caddy reverse-proxy --from https://${lanHost} --to http://127.0.0.1:${safePort} --internal-certs`;
}

/**
 * Attempts to detect the current local LAN / Tailscale /24 subnet prefix
 * from saved profiles and (where permitted by the browser) local WebRTC ICE candidates.
 */
export async function detectLocalSubnetPrefix(
  profiles: InstanceProfile[] = []
): Promise<string | null> {
  for (const p of profiles) {
    if (!p.baseUrl) continue;
    const match = p.baseUrl.match(IPV4_REGEX);
    if (match?.[1]) {
      return `${match[1]}.`;
    }
  }

  if (typeof window !== 'undefined') {
    const hostMatch = window.location.hostname.match(IPV4_REGEX);
    if (hostMatch?.[1]) {
      return `${hostMatch[1]}.`;
    }
  }

  if (typeof window !== 'undefined' && typeof RTCPeerConnection !== 'undefined') {
    try {
      const detected = await new Promise<string | null>((resolve) => {
        let settled = false;
        const finish = (val: string | null) => {
          if (settled) return;
          settled = true;
          try {
            pc.close();
          } catch {
            // Ignore
          }
          resolve(val);
        };

        const pc = new RTCPeerConnection({ iceServers: [] });
        pc.createDataChannel('ody-probe');
        const timer = window.setTimeout(() => finish(null), 700);

        pc.onicecandidate = (ev) => {
          const cand = ev.candidate?.candidate;
          if (!cand) return;
          const m = cand.match(IPV4_REGEX);
          if (m?.[1]) {
            window.clearTimeout(timer);
            finish(`${m[1]}.`);
          }
        };

        pc.createOffer()
          .then((offer) => pc.setLocalDescription(offer))
          .catch(() => {
            window.clearTimeout(timer);
            finish(null);
          });
      });
      if (detected) return detected;
    } catch {
      // Blocked or unavailable
    }
  }

  return null;
}

export function isHttpsPage(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.location.protocol === 'https:' &&
    window.location.hostname !== 'localhost' &&
    window.location.hostname !== '127.0.0.1'
  );
}

function parseUrlParts(url: string): { host: string; port: number; scheme: 'http' | 'https' } {
  try {
    const parsed = new URL(url);
    const scheme: 'http' | 'https' = parsed.protocol === 'https:' ? 'https' : 'http';
    const defaultPort = scheme === 'https' ? 443 : 80;
    return {
      host: parsed.hostname,
      port: parsed.port ? Number(parsed.port) : defaultPort,
      scheme,
    };
  } catch {
    return { host: url, port: 7011, scheme: 'http' };
  }
}

function isLanOrPrivateHttpsHost(url: string): boolean {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host.endsWith('.local') ||
      host.endsWith('.lan') ||
      host.endsWith('.home') ||
      host.endsWith('.ts.net') ||
      isLikelyPrivateOrLocalUrl(url)
    );
  } catch {
    return false;
  }
}

async function fetchJsonWithTimeout(
  url: string,
  timeoutMs: number,
  signal?: AbortSignal,
  includeCredentials = true
): Promise<{ res: Response; json: Record<string, unknown> | null }> {
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      method: 'GET',
      mode: 'cors',
      credentials: includeCredentials ? 'include' : 'same-origin',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    window.clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);

    let json: Record<string, unknown> | null = null;
    try {
      const parsed = await res.json();
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        json = parsed as Record<string, unknown>;
      }
    } catch {
      // Non-JSON payload
    }
    return { res, json };
  } catch (err) {
    window.clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
    throw err;
  }
}

/**
 * Probes a candidate Odysseus URL using real odysseus-dev/odysseus routes:
 * 1) GET /api/health (unauthenticated liveness route in Odysseus)
 * 2) GET /api/auth/status (falls back to /api/auth/settings) to inspect auth state
 * 3) Optional mode: 'no-cors' probe to distinguish CORS origin blocks from dead hosts
 */
async function probeEndpointUrl(
  rawUrl: string,
  opts: { timeoutMs: number; signal?: AbortSignal; allowNoCorsFallback: boolean }
): Promise<{ hit: DiscoveredOdysseusEndpoint | null; failedInstantMs: number | null }> {
  if (isOutboundKillswitchActive() || opts.signal?.aborted) {
    return { hit: null, failedInstantMs: null };
  }

  const baseUrl = normalizeBaseUrl(rawUrl);
  const { host, port, scheme } = parseUrlParts(baseUrl);
  const isLocalhost = host === 'localhost' || host === '127.0.0.1';
  const preferredTransport: TransportMode =
    scheme === 'https' && !isLanOrPrivateHttpsHost(baseUrl) ? 'relay' : 'direct';

  const started = performance.now();

  try {
    // Primary probe: Odysseus /api/health (works even with AUTH_ENABLED=true)
    const health = await fetchJsonWithTimeout(
      `${baseUrl}${DEFAULT_ENDPOINTS.health}`,
      opts.timeoutMs,
      opts.signal,
      false
    );
    const latencyMs = Math.max(1, Math.round(performance.now() - started));

    let version: string | undefined;
    let label = isLocalhost ? `Local PC (:${port})` : `Odysseus (${host}:${port})`;
    if (health.json) {
      if (typeof health.json.version === 'string' && health.json.version.trim()) {
        version = health.json.version.trim();
      }
      if (typeof health.json.app_name === 'string' && health.json.app_name.trim()) {
        label = health.json.app_name.trim();
      }
    }

    // Secondary probe: /api/auth/status (or fallback /api/auth/settings) to classify auth mode
    let authStatusRes: { res: Response; json: Record<string, unknown> | null } | null = null;
    try {
      authStatusRes = await fetchJsonWithTimeout(
        `${baseUrl}${DEFAULT_ENDPOINTS.authStatus}`,
        Math.min(opts.timeoutMs, 1500),
        opts.signal,
        true
      );
      if (authStatusRes.res.status === 404) {
        authStatusRes = await fetchJsonWithTimeout(
          `${baseUrl}${DEFAULT_ENDPOINTS.settings}`,
          Math.min(opts.timeoutMs, 1500),
          opts.signal,
          true
        );
      }
    } catch {
      // If /api/health succeeded with CORS, fall back to health verdict
    }

    const combinedJson = { ...(health.json || {}), ...(authStatusRes?.json || {}) };
    if (typeof combinedJson.app_name === 'string' && combinedJson.app_name.trim()) {
      label = combinedJson.app_name.trim();
    }
    if (!version && typeof combinedJson.version === 'string' && combinedJson.version.trim()) {
      version = combinedJson.version.trim();
    }

    const statusCode = authStatusRes?.res.status ?? health.res.status;
    if (health.res.ok || authStatusRes?.res.ok || statusCode === 401 || statusCode === 403) {
      const authEnabled =
        typeof combinedJson.auth_enabled === 'boolean'
          ? combinedJson.auth_enabled
          : typeof combinedJson.authEnabled === 'boolean'
            ? combinedJson.authEnabled
            : null;
      const isAuthenticated =
        combinedJson.authenticated === true ||
        combinedJson.logged_in === true ||
        Boolean(combinedJson.user || combinedJson.username);

      if (authEnabled === false) {
        return {
          hit: {
            url: baseUrl,
            host,
            port,
            scheme,
            transport: preferredTransport,
            suggestedAuthMode: 'none',
            status: 'open_lan',
            version,
            latencyMs,
            label,
            detail: version
              ? `Odysseus v${version} · Open LAN (auth disabled)`
              : 'Odysseus ready · Open LAN (no auth required)',
          },
          failedInstantMs: null,
        };
      }

      if (isAuthenticated) {
        return {
          hit: {
            url: baseUrl,
            host,
            port,
            scheme,
            transport: preferredTransport,
            suggestedAuthMode: 'cookie',
            status: 'verified',
            version,
            latencyMs,
            label,
            detail: version
              ? `Odysseus v${version} · Admin session active`
              : 'Odysseus verified · Admin session active',
          },
          failedInstantMs: null,
        };
      }

      if (
        statusCode === 401 ||
        statusCode === 403 ||
        authEnabled === true ||
        combinedJson.authenticated === false
      ) {
        return {
          hit: {
            url: baseUrl,
            host,
            port,
            scheme,
            transport: preferredTransport,
            suggestedAuthMode: 'cookie',
            status: 'auth_required',
            version,
            latencyMs,
            label,
            detail: version
              ? `Odysseus v${version} · Sign in with Admin Login or ody_ token`
              : 'Odysseus detected · Sign in with Admin Login or ody_ token',
          },
          failedInstantMs: null,
        };
      }

      // Health returned 200 without explicit auth flags
      return {
        hit: {
          url: baseUrl,
          host,
          port,
          scheme,
          transport: preferredTransport,
          suggestedAuthMode: 'token',
          status: 'verified',
          version,
          latencyMs,
          label,
          detail: version
            ? `Odysseus v${version} responding on :${port}`
            : `Odysseus responding on :${port}`,
        },
        failedInstantMs: null,
      };
    }

    return { hit: null, failedInstantMs: null };
  } catch {
    const failElapsed = Math.round(performance.now() - started);

    if (!opts.allowNoCorsFallback || opts.signal?.aborted || isOutboundKillswitchActive()) {
      return { hit: null, failedInstantMs: failElapsed };
    }

    // Distinguish CORS rejection (server IS alive!) from dead host / mixed-content block
    const ncStart = performance.now();
    const ncCtrl = new AbortController();
    const onNcAbort = () => ncCtrl.abort();
    opts.signal?.addEventListener('abort', onNcAbort, { once: true });
    const ncTimer = window.setTimeout(() => ncCtrl.abort(), Math.min(opts.timeoutMs, 850));

    try {
      const ncRes = await fetch(`${baseUrl}${DEFAULT_ENDPOINTS.health}`, {
        method: 'GET',
        mode: 'no-cors',
        signal: ncCtrl.signal,
      });
      window.clearTimeout(ncTimer);
      opts.signal?.removeEventListener('abort', onNcAbort);

      if (ncRes.type === 'opaque') {
        const latencyMs = Math.max(1, Math.round(performance.now() - ncStart));
        return {
          hit: {
            url: baseUrl,
            host,
            port,
            scheme,
            transport: preferredTransport,
            suggestedAuthMode: 'cookie',
            status: 'reachable_cors',
            latencyMs,
            label: isLocalhost ? `Local PC (:${port})` : `LAN Host ${host}:${port}`,
            detail: 'Odysseus port open — add this app to ALLOWED_ORIGINS in PC .env',
          },
          failedInstantMs: null,
        };
      }
    } catch {
      window.clearTimeout(ncTimer);
      opts.signal?.removeEventListener('abort', onNcAbort);
    }

    return { hit: null, failedInstantMs: failElapsed };
  }
}

/**
 * Probes a specific PC IP, .local hostname, or HTTPS LAN proxy URL entered by the user
 * across ports 7011 and 7000 (plus HTTPS) and returns exact diagnostics + copyable .env fixes.
 */
export async function probeSpecificHost(
  rawHostOrUrl: string,
  defaultPort = 7011,
  scanBothPorts = true
): Promise<DirectProbeDiagnostics> {
  if (isOutboundKillswitchActive()) {
    return {
      ok: false,
      reason: 'killswitch',
      message: 'Emergency Killswitch is active — disarm it before probing your PC.',
      fixSteps: [],
    };
  }

  const trimmed = rawHostOrUrl.trim();
  if (!trimmed) {
    return {
      ok: false,
      reason: 'invalid_target',
      message: 'Enter a PC LAN IP (e.g. 192.168.1.42), hostname (odysseus.local), or HTTPS LAN URL.',
      fixSteps: [],
    };
  }

  const safeDefaultPort = Math.min(65535, Math.max(1, Math.round(defaultPort || 7011)));
  const secondaryPort = safeDefaultPort === 7011 ? 7000 : 7011;
  const candidates: string[] = [];

  if (/^https?:\/\//i.test(trimmed)) {
    candidates.push(normalizeBaseUrl(trimmed));
  } else {
    const hasPort = /:\d+$/.test(trimmed);
    if (hasPort) {
      candidates.push(`http://${trimmed}`);
      candidates.push(`https://${trimmed}`);
    } else {
      candidates.push(`http://${trimmed}:${safeDefaultPort}`);
      if (scanBothPorts) {
        candidates.push(`http://${trimmed}:${secondaryPort}`);
      }
      candidates.push(`https://${trimmed}`);
      candidates.push(`https://${trimmed}:${safeDefaultPort}`);
    }
  }

  let sawInstantHttpBlock = false;
  let corsHit: DiscoveredOdysseusEndpoint | null = null;
  const appOrigin = getCurrentAppOrigin();

  for (const url of candidates) {
    const { hit, failedInstantMs } = await probeEndpointUrl(url, {
      timeoutMs: 2400,
      allowNoCorsFallback: true,
    });
    if (hit) {
      if (hit.status === 'reachable_cors') {
        corsHit = corsHit || hit;
        continue;
      }
      if (hit.status === 'auth_required') {
        return {
          ok: true,
          endpoint: hit,
          reason: 'auth_required',
          message: `Found Odysseus at ${hit.url} (${hit.latencyMs} ms) — sign in below with Admin Login or an ody_ Bearer token.`,
          fixSteps: [],
        };
      }
      return {
        ok: true,
        endpoint: hit,
        reason: 'ok',
        message: `Connected to ${hit.url} (${hit.latencyMs} ms) · ${hit.detail}`,
        fixSteps: [],
      };
    }

    if (
      url.startsWith('http://') &&
      isHttpsPage() &&
      !url.includes('localhost') &&
      !url.includes('127.0.0.1') &&
      failedInstantMs !== null &&
      failedInstantMs < 80
    ) {
      sawInstantHttpBlock = true;
    }
  }

  if (corsHit) {
    return {
      ok: true,
      endpoint: corsHit,
      reason: 'cors_origin_missing',
      message: `Odysseus is reachable on your LAN at ${corsHit.url} (${corsHit.latencyMs} ms), but CORS blocked the response because ALLOWED_ORIGINS does not list this app.`,
      envSnippet: buildOdysseusLanEnvSnippet(corsHit.port, appOrigin),
      fixSteps: [
        `Add the .env lines below to your PC's Odysseus folder (sets ALLOWED_ORIGINS to include ${appOrigin}).`,
        'Restart Odysseus with "docker compose up -d" so FastAPI loads the new CORS origins.',
        'Then tap Connect or sign in with Admin Login below.',
      ],
    };
  }

  if (sawInstantHttpBlock) {
    return {
      ok: false,
      reason: 'mixed_content',
      message:
        'Your browser blocked plain http:// LAN access because this app is loaded over https:// (Mixed Content / Private Network Access).',
      envSnippet: buildOdysseusLanEnvSnippet(safeDefaultPort, appOrigin),
      fixSteps: [
        `Option 1 (LAN HTTPS proxy — cleanest): run "${buildTailscaleServeCommand(safeDefaultPort)}" or Caddy on your PC and connect to its https:// LAN URL.`,
        `Option 2 (Direct plain HTTP LAN): in Chrome Site Settings for ${appOrigin}, set "Insecure content" to Allow, add the .env lines below on your PC, and restart Docker Compose.`,
      ],
    };
  }

  return {
    ok: false,
    reason: 'unreachable_or_loopback',
    message: `No response from ${candidates[0]}${scanBothPorts ? ` or port ${secondaryPort}` : ''}. Docker Compose binds Odysseus to 127.0.0.1 by default (PC-only) until APP_BIND=0.0.0.0 is set.`,
    envSnippet: buildOdysseusLanEnvSnippet(safeDefaultPort, appOrigin),
    fixSteps: [
      `Update your PC's Odysseus .env with APP_BIND=0.0.0.0 and ALLOWED_ORIGINS (snippet below), then run "docker compose up -d".`,
      `Allow inbound TCP port ${safeDefaultPort} (or ${secondaryPort}) on your PC firewall for private networks.`,
      `Or run "${buildTailscaleServeCommand(safeDefaultPort)}" to serve Odysseus over LAN HTTPS without opening firewall ports.`,
    ],
  };
}

export interface ScanOptions {
  mode: 'quick' | 'subnet';
  subnetPrefix: string; // e.g., "192.168.1."
  port: number;
  scanBothPorts?: boolean;
  profiles: InstanceProfile[];
  signal?: AbortSignal;
  onFound: (endpoint: DiscoveredOdysseusEndpoint) => void;
  onProgress: (progress: NetworkScanProgress) => void;
}

function sanitizeSubnetPrefix(raw: string): string | null {
  const trimmed = raw.trim().replace(/\.+$/, '');
  const parts = trimmed.split('.');
  if (parts.length !== 3) return null;
  if (parts.some((p) => !/^\d{1,3}$/.test(p) || Number(p) < 0 || Number(p) > 255)) {
    return null;
  }
  return `${parts.join('.')}.`;
}

/**
 * Searches the current network for running Odysseus Docker Compose instances across
 * port 7011, port 7000, and LAN HTTPS proxies, streaming matches back live.
 */
export async function scanNetworkForOdysseus(
  options: ScanOptions
): Promise<DiscoveredOdysseusEndpoint[]> {
  if (isOutboundKillswitchActive()) {
    return [];
  }

  const primaryPort = Math.min(65535, Math.max(1, Math.round(options.port || 7011)));
  const scanBoth = options.scanBothPorts !== false;
  const secondaryPort = primaryPort === 7011 ? 7000 : 7011;
  const portsToScan = scanBoth ? [primaryPort, secondaryPort] : [primaryPort];

  const onHttpsPage = isHttpsPage();
  const detectedSubnet = await detectLocalSubnetPrefix(options.profiles);
  const effectiveSubnet =
    sanitizeSubnetPrefix(options.subnetPrefix) || detectedSubnet || '192.168.1.';

  const candidateSet = new Set<string>();

  // 1. Always probe local loopback on both 7011 and 7000 first
  for (const p of portsToScan) {
    candidateSet.add(`http://localhost:${p}`);
    candidateSet.add(`http://127.0.0.1:${p}`);
  }

  // 2. Include saved non-sandbox profiles (LAN HTTP, LAN HTTPS proxies, Tailscale hosts)
  for (const prof of options.profiles) {
    if (prof.transport !== 'sandbox' && prof.baseUrl?.trim()) {
      candidateSet.add(normalizeBaseUrl(prof.baseUrl));
    }
    if (prof.fallbackTunnelUrl?.trim()) {
      candidateSet.add(normalizeBaseUrl(prof.fallbackTunnelUrl));
    }
  }

  // 3. Probe common LAN mDNS hostnames (both HTTPS proxy & HTTP ports)
  for (const host of ['odysseus.local', 'odysseus', 'desktop.local', 'pc.local']) {
    candidateSet.add(`https://${host}`);
    for (const p of portsToScan) {
      candidateSet.add(`http://${host}:${p}`);
    }
  }

  // 4. Probe local subnet IPs
  if (options.mode === 'quick') {
    const commonLastOctets = [
      1, 2, 3, 4, 5, 10, 11, 12, 15, 20, 25, 30, 42, 50, 64, 100, 101, 102, 103, 104, 105, 106,
      107, 108, 109, 110, 120, 128, 150, 180, 200, 220, 250,
    ];
    for (const p of portsToScan) {
      for (const octet of commonLastOctets) {
        candidateSet.add(`http://${effectiveSubnet}${octet}:${p}`);
      }
    }
  } else {
    // Full /24 sweep on primary port first, then secondary port
    for (const p of portsToScan) {
      for (let octet = 1; octet <= 254; octet += 1) {
        candidateSet.add(`http://${effectiveSubnet}${octet}:${p}`);
      }
    }
  }

  const candidates = Array.from(candidateSet);
  const total = candidates.length;
  let scanned = 0;
  let instantLanBlocks = 0;
  let lanProbesAttempted = 0;
  const found: DiscoveredOdysseusEndpoint[] = [];
  const seenUrls = new Set<string>();

  options.onProgress({
    scanned: 0,
    total,
    running: true,
    detectedSubnet,
    mixedContentLikelyBlocked: false,
  });

  const concurrency = options.mode === 'subnet' ? 28 : 14;
  const timeoutMs = options.mode === 'subnet' ? 850 : 1200;
  let cursor = 0;

  const worker = async () => {
    while (cursor < candidates.length) {
      if (options.signal?.aborted || isOutboundKillswitchActive()) break;
      const url = candidates[cursor];
      cursor += 1;

      const isPlainLan =
        url.startsWith('http://') && !url.includes('localhost') && !url.includes('127.0.0.1');

      // Short-circuit wasted plain-HTTP probes if browser immediately blocks mixed content,
      // while ALWAYS letting https:// LAN proxies and localhost probes finish.
      if (onHttpsPage && isPlainLan && lanProbesAttempted >= 6 && instantLanBlocks >= 6) {
        scanned += 1;
        options.onProgress({
          scanned,
          total,
          running: scanned < total && !options.signal?.aborted,
          detectedSubnet,
          mixedContentLikelyBlocked: true,
        });
        continue;
      }

      if (isPlainLan) lanProbesAttempted += 1;

      const { hit, failedInstantMs } = await probeEndpointUrl(url, {
        timeoutMs,
        signal: options.signal,
        allowNoCorsFallback: true,
      });

      if (onHttpsPage && isPlainLan && !hit && failedInstantMs !== null && failedInstantMs < 50) {
        instantLanBlocks += 1;
      }

      scanned += 1;
      if (hit && !seenUrls.has(hit.url)) {
        seenUrls.add(hit.url);
        found.push(hit);
        options.onFound(hit);
      }

      options.onProgress({
        scanned,
        total,
        running: scanned < total && !options.signal?.aborted,
        detectedSubnet,
        mixedContentLikelyBlocked: onHttpsPage && instantLanBlocks >= 4,
      });
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(concurrency, candidates.length) }, () => worker())
  );

  options.onProgress({
    scanned,
    total,
    running: false,
    detectedSubnet,
    mixedContentLikelyBlocked: onHttpsPage && instantLanBlocks >= 4 && found.length === 0,
  });

  return found;
}
