import 'dotenv/config';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const DIST_PATH = path.resolve(__dirname, 'dist');
const HAS_DIST_BUILD = fs.existsSync(path.join(DIST_PATH, 'index.html'));
const IS_PROD =
  process.env.NODE_ENV === 'production' ||
  (process.env.NODE_ENV !== 'development' && HAS_DIST_BUILD);

const ALLOWED_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
const ALLOWED_PATH_PREFIXES = ['/api/', '/v1/', '/ping', '/info', '/health'];
const ALLOWED_OWNER_EMAIL = (
  process.env.ALLOWED_OWNER_EMAIL?.trim() || 'tarfbloxxer@gmail.com'
).toLowerCase();

// ---------------------------------------------------------------------------
// Firebase Owner ID Token Verification (requires no IAM; uses public JWKS)
// ---------------------------------------------------------------------------

function initFirebaseTokenVerifier() {
  try {
    const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return null;
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as { projectId?: string };
    const projectId = typeof raw.projectId === 'string' ? raw.projectId.trim() : '';
    if (!projectId || projectId === 'remixed-project-id') return null;
    const adminApp = getApps().length ? getApp() : initializeApp({ projectId });
    return getAdminAuth(adminApp);
  } catch (err) {
    console.error('Failed to initialize Firebase token verifier:', err);
    return null;
  }
}

const adminAuth = initFirebaseTokenVerifier();

function extractOwnerIdToken(req: Request): string {
  const headerToken = req.headers['x-firebase-auth'];
  if (typeof headerToken === 'string' && headerToken.trim()) {
    return headerToken.trim();
  }
  const bearer = extractBearerToken(req);
  if (bearer && !bearer.startsWith('ods_') && !bearer.startsWith('odf_')) {
    return bearer;
  }
  return '';
}

async function requireOwnerAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (!adminAuth) {
    res.status(404).json({ error: 'Not Found' });
    return;
  }

  const idToken = extractOwnerIdToken(req);
  if (!idToken) {
    res.status(404).json({ error: 'Not Found' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    const email = typeof decoded.email === 'string' ? decoded.email.trim().toLowerCase() : '';
    if (!email || decoded.email_verified !== true || email !== ALLOWED_OWNER_EMAIL) {
      res.status(404).json({ error: 'Not Found' });
      return;
    }
    next();
  } catch {
    res.status(404).json({ error: 'Not Found' });
  }
}

// ---------------------------------------------------------------------------
// Outbound SSRF protection helpers (App -> Odysseus PC Relay)
// ---------------------------------------------------------------------------

function isPrivateOrReservedIPv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT / Tailscale
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && parts[2] === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15
  if (a >= 224) return true; // multicast & reserved
  return false;
}

function isPrivateOrReservedIPv6(ip: string): boolean {
  const normalized = ip.toLowerCase().trim();
  if (normalized === '::1' || normalized === '::') return true;
  if (normalized.startsWith('::ffff:')) {
    const v4Part = normalized.slice(7);
    if (net.isIPv4(v4Part)) return isPrivateOrReservedIPv4(v4Part);
  }
  const firstSegment = normalized.split(':')[0] || '';
  const firstWord = parseInt(firstSegment, 16);
  if (!Number.isNaN(firstWord)) {
    if ((firstWord & 0xfe00) === 0xfc00) return true; // fc00::/7 ULA
    if ((firstWord & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
    if ((firstWord & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  }
  return false;
}

function isDisallowedIp(address: string): boolean {
  if (net.isIPv4(address)) return isPrivateOrReservedIPv4(address);
  if (net.isIPv6(address)) return isPrivateOrReservedIPv6(address);
  return true;
}

async function validatePublicHttpsBaseUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Invalid Odysseus URL format.');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error(
      'Server Relay requires a public HTTPS tunnel URL (e.g., Tailscale Funnel or Cloudflare Tunnel). For local http://localhost:7011 or private LAN/Tailscale IPs, switch transport to Direct Browser mode.'
    );
  }

  if (parsed.username || parsed.password) {
    throw new Error('Embedded credentials in the URL are not permitted.');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new Error(
      'Localhost and private hostnames cannot be reached via Server Relay. Use Direct Browser mode from your PC or expose Odysseus via an HTTPS tunnel.'
    );
  }

  if (net.isIP(hostname)) {
    if (isDisallowedIp(hostname)) {
      throw new Error(
        'Private, loopback, and link-local IP addresses are blocked on Server Relay. Use Direct Browser mode when connecting over LAN or Tailscale.'
      );
    }
    return parsed;
  }

  let addresses: Array<{ address: string; family: number }>;
  try {
    addresses = await dns.lookup(hostname, { all: true });
  } catch {
    throw new Error(`Could not resolve host "${hostname}". Check the URL and tunnel status.`);
  }

  if (!addresses.length || addresses.some((entry) => isDisallowedIp(entry.address))) {
    throw new Error(
      'Resolved target address is private or reserved and cannot be accessed through Server Relay. Switch to Direct Browser mode for private networks.'
    );
  }

  return parsed;
}

function validateOdysseusPath(rawPath: string, safeBase: URL): string {
  if (typeof rawPath !== 'string' || !rawPath.startsWith('/') || rawPath.startsWith('//')) {
    throw new Error('API path must begin with a single "/".');
  }
  if (/[\r\n\0\\]/.test(rawPath)) {
    throw new Error('Invalid characters in API path.');
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    throw new Error('Malformed URL encoding in API path.');
  }
  if (rawPath.includes('..') || decoded.includes('..')) {
    throw new Error('Path traversal sequences are not permitted.');
  }
  const resolved = new URL(rawPath, safeBase);
  if (resolved.origin !== safeBase.origin) {
    throw new Error('API path must stay within the configured Odysseus origin.');
  }
  const pathname = resolved.pathname;
  const isAllowed = ALLOWED_PATH_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(prefix)
  );
  if (!isAllowed) {
    throw new Error(
      `Path "${pathname}" is outside allowed Odysseus API prefixes (/api/, /v1/, /ping, /info, /health).`
    );
  }
  return `${resolved.pathname}${resolved.search}`;
}

interface RelayBody {
  targetUrl?: string;
  useServerDefault?: boolean;
  path?: string;
  method?: string;
  body?: unknown;
  token?: string;
  stream?: boolean;
}

// ---------------------------------------------------------------------------
// Inbound Bridge Registry (Odysseus PC -> App on Android / Mobile / Browser)
// ---------------------------------------------------------------------------

type AndroidResourceKey =
  | 'geolocation'
  | 'camera'
  | 'microphone'
  | 'notifications'
  | 'clipboard'
  | 'storage'
  | 'sensors';

type AndroidOsState = 'granted' | 'prompt' | 'denied' | 'unsupported';
type RemotePermissionPolicy = 'deny' | 'ask' | 'allow';

interface DevicePermissionEntry {
  osState: AndroidOsState;
  remotePolicy: RemotePermissionPolicy;
  androidPermission: string;
  updatedAt: string;
}

interface PendingCommand {
  commandId: string;
  action: InboundAction;
  createdAt: number;
  timer: NodeJS.Timeout;
  resolve: (result: { ok: boolean; status: number; data?: unknown; error?: string; code?: string }) => void;
}

interface RegisteredDevice {
  deviceId: string;
  deviceName: string;
  platform: 'android' | 'ios' | 'desktop';
  userAgentSummary: string;
  deviceSecretHash: Buffer;
  pcTokenHash: Buffer;
  pcTokenPrefix: string;
  mcpEnabled: boolean;
  commandTimeoutMs: number;
  createdAt: string;
  lastSeenAt: number;
  permissions: Record<AndroidResourceKey, DevicePermissionEntry>;
  sseRes: Response | null;
  pendingCommands: Map<string, PendingCommand>;
}

const ANDROID_RESOURCE_KEYS: AndroidResourceKey[] = [
  'geolocation',
  'camera',
  'microphone',
  'notifications',
  'clipboard',
  'storage',
  'sensors',
];

const ANDROID_MANIFEST_MAP: Record<AndroidResourceKey, string> = {
  geolocation: 'android.permission.ACCESS_FINE_LOCATION',
  camera: 'android.permission.CAMERA',
  microphone: 'android.permission.RECORD_AUDIO',
  notifications: 'android.permission.POST_NOTIFICATIONS',
  clipboard: 'android.permission.READ_CLIPBOARD',
  storage: 'android.permission.READ_MEDIA_IMAGES / Storage Access Framework',
  sensors: 'android.permission.HIGH_SAMPLING_RATE_SENSORS',
};

type InboundAction =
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

const ACTION_REQUIRED_RESOURCE: Record<InboundAction, AndroidResourceKey | null> = {
  'app.ping': null,
  'app.navigate': null,
  'app.open_chat': null,
  'device.location': 'geolocation',
  'device.camera_snapshot': 'camera',
  'device.microphone_sample': 'microphone',
  'device.clipboard_read': 'clipboard',
  'device.clipboard_write': 'clipboard',
  'device.sensors': 'sensors',
  'device.files_list': 'storage',
  'device.notify': 'notifications',
};

const VALID_INBOUND_ACTIONS = new Set<string>(Object.keys(ACTION_REQUIRED_RESOURCE));
const VALID_OS_STATES = new Set<string>(['granted', 'prompt', 'denied', 'unsupported']);
const VALID_REMOTE_POLICIES = new Set<string>(['deny', 'ask', 'allow']);

const MAX_REGISTERED_DEVICES = 50;
const MAX_PENDING_COMMANDS_PER_DEVICE = 10;
const DEVICE_IDLE_TTL_MS = 60 * 60 * 1000; // 1 hour
const COMMAND_TIMEOUT_MS = 35_000;

const registeredDevices = new Map<string, RegisteredDevice>();
const authFailureBuckets = new Map<string, { count: number; resetAt: number }>();

function sha256Buffer(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

function safeTokenEquals(candidate: string, expectedHash: Buffer): boolean {
  if (!candidate) return false;
  const candidateHash = sha256Buffer(candidate);
  if (candidateHash.length !== expectedHash.length) return false;
  return crypto.timingSafeEqual(candidateHash, expectedHash);
}

function extractBearerToken(req: Request): string {
  const raw = req.headers.authorization;
  if (typeof raw !== 'string') return '';
  const match = raw.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

function checkAuthRateLimit(ip: string): boolean {
  const now = Date.now();
  const bucket = authFailureBuckets.get(ip);
  if (!bucket || now > bucket.resetAt) {
    return true;
  }
  return bucket.count < 25;
}

function recordAuthFailure(ip: string): void {
  const now = Date.now();
  const existing = authFailureBuckets.get(ip);
  if (!existing || now > existing.resetAt) {
    authFailureBuckets.set(ip, { count: 1, resetAt: now + 60_000 });
  } else {
    existing.count += 1;
  }
}

function createDefaultPermissions(): Record<AndroidResourceKey, DevicePermissionEntry> {
  const now = new Date().toISOString();
  const perms = {} as Record<AndroidResourceKey, DevicePermissionEntry>;
  for (const key of ANDROID_RESOURCE_KEYS) {
    perms[key] = {
      osState: 'prompt',
      remotePolicy: 'deny',
      androidPermission: ANDROID_MANIFEST_MAP[key],
      updatedAt: now,
    };
  }
  return perms;
}

function sanitizePermissionsInput(
  raw: unknown,
  existing: Record<AndroidResourceKey, DevicePermissionEntry>
): Record<AndroidResourceKey, DevicePermissionEntry> {
  const next: Record<AndroidResourceKey, DevicePermissionEntry> = { ...existing };
  if (!raw || typeof raw !== 'object') return next;
  const record = raw as Record<string, unknown>;
  const now = new Date().toISOString();

  for (const key of ANDROID_RESOURCE_KEYS) {
    const entry = record[key];
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as Record<string, unknown>;
    const osState =
      typeof e.osState === 'string' && VALID_OS_STATES.has(e.osState)
        ? (e.osState as AndroidOsState)
        : next[key].osState;
    const remotePolicy =
      typeof e.remotePolicy === 'string' && VALID_REMOTE_POLICIES.has(e.remotePolicy)
        ? (e.remotePolicy as RemotePermissionPolicy)
        : next[key].remotePolicy;

    next[key] = {
      osState,
      remotePolicy,
      androidPermission: ANDROID_MANIFEST_MAP[key],
      updatedAt: now,
    };
  }
  return next;
}

function pruneStaleDevices(): void {
  const now = Date.now();
  for (const [id, device] of registeredDevices.entries()) {
    if (!device.sseRes && now - device.lastSeenAt > DEVICE_IDLE_TTL_MS) {
      for (const pending of device.pendingCommands.values()) {
        clearTimeout(pending.timer);
        pending.resolve({
          ok: false,
          status: 503,
          code: 'DEVICE_EXPIRED',
          error: 'Device session expired.',
        });
      }
      registeredDevices.delete(id);
    }
  }
}

function resolvePcAuthorizedDevice(req: Request): RegisteredDevice | null {
  const token = extractBearerToken(req);
  if (!token) return null;

  // 1. Check per-device generated PC token (constant-time hash comparison)
  for (const device of registeredDevices.values()) {
    if (safeTokenEquals(token, device.pcTokenHash)) {
      return device;
    }
  }

  // 2. Check optional static server-side ODYSSEUS_INBOUND_TOKEN from process.env
  const staticToken = process.env.ODYSSEUS_INBOUND_TOKEN?.trim() || '';
  if (staticToken && safeTokenEquals(token, sha256Buffer(staticToken))) {
    const requestedDeviceId =
      typeof req.headers['x-device-id'] === 'string' ? req.headers['x-device-id'].trim() : '';
    if (requestedDeviceId) {
      return registeredDevices.get(requestedDeviceId) || null;
    }
    // Prefer the most recently active online device
    const sorted = Array.from(registeredDevices.values()).sort((a, b) => {
      if (Boolean(a.sseRes) !== Boolean(b.sseRes)) return a.sseRes ? -1 : 1;
      return b.lastSeenAt - a.lastSeenAt;
    });
    return sorted[0] || null;
  }

  return null;
}

function verifyDeviceSession(req: Request): RegisteredDevice | null {
  const token = extractBearerToken(req);
  const deviceId =
    (typeof req.headers['x-device-id'] === 'string' && req.headers['x-device-id'].trim()) ||
    (typeof req.body?.deviceId === 'string' && req.body.deviceId.trim()) ||
    '';
  if (!token || !deviceId) return null;
  const device = registeredDevices.get(deviceId);
  if (!device) return null;
  if (!safeTokenEquals(token, device.deviceSecretHash)) return null;
  device.lastSeenAt = Date.now();
  return device;
}

function writeSseEvent(res: Response, event: string, data: unknown): void {
  res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

function getPublicBaseOrigin(req: Request): string {
  const envAppUrl = process.env.APP_URL?.trim();
  if (envAppUrl) {
    try {
      return new URL(envAppUrl).origin;
    } catch {
      // Fall through to request headers
    }
  }
  const proto =
    (typeof req.headers['x-forwarded-proto'] === 'string'
      ? req.headers['x-forwarded-proto'].split(',')[0].trim()
      : req.protocol) || 'https';
  const host =
    (typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0].trim()
      : req.get('host')) || `localhost:${PORT}`;
  return `${proto}://${host}`;
}

async function dispatchInboundCommand(
  device: RegisteredDevice,
  action: InboundAction,
  params: Record<string, unknown>,
  requesterLabel: string
): Promise<{ ok: boolean; status: number; data?: unknown; error?: string; code?: string }> {
  // Server-authoritative Android OS & Remote Policy gatekeeper
  const requiredResource = ACTION_REQUIRED_RESOURCE[action];
  if (requiredResource) {
    const perm = device.permissions[requiredResource];
    if (!perm || perm.osState !== 'granted') {
      return {
        ok: false,
        status: 403,
        code: 'ANDROID_OS_PERMISSION_REQUIRED',
        error: `Android permission "${ANDROID_MANIFEST_MAP[requiredResource]}" (${requiredResource}) has not been granted on "${device.deviceName}". Open Odysseus On-the-Fly on the phone and grant this Android permission first.`,
      };
    }
    if (perm.remotePolicy === 'deny') {
      return {
        ok: false,
        status: 403,
        code: 'REMOTE_ACCESS_DENIED_BY_DEVICE',
        error: `Remote PC access to "${requiredResource}" is set to Deny on "${device.deviceName}". Change its remote policy to "Ask every time" or "Allow" inside the Phone Bridge tab.`,
      };
    }
  }

  if (!device.sseRes) {
    return {
      ok: false,
      status: 503,
      code: 'DEVICE_OFFLINE',
      error: `Device "${device.deviceName}" is not currently connected to the live bridge stream. Open Odysseus On-the-Fly on your phone.`,
    };
  }

  if (device.pendingCommands.size >= MAX_PENDING_COMMANDS_PER_DEVICE) {
    return {
      ok: false,
      status: 429,
      code: 'TOO_MANY_PENDING_COMMANDS',
      error: 'Too many simultaneous commands awaiting response on the phone.',
    };
  }

  const commandId = `cmd_${crypto.randomBytes(8).toString('hex')}`;
  const requiresConfirmation = Boolean(
    requiredResource && device.permissions[requiredResource]?.remotePolicy === 'ask'
  );

  const effectiveTimeoutMs = Math.min(60_000, Math.max(5_000, device.commandTimeoutMs || COMMAND_TIMEOUT_MS));

  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      device.pendingCommands.delete(commandId);
      resolve({
        ok: false,
        status: 504,
        code: 'DEVICE_COMMAND_TIMEOUT',
        error: requiresConfirmation
          ? 'Timed out waiting for on-device permission approval on the phone.'
          : 'Timed out waiting for response from the phone.',
      });
    }, effectiveTimeoutMs);

    device.pendingCommands.set(commandId, {
      commandId,
      action,
      createdAt: Date.now(),
      timer,
      resolve,
    });

    try {
      writeSseEvent(device.sseRes!, 'command', {
        commandId,
        action,
        requiredResource,
        requiresConfirmation,
        requester: requesterLabel,
        params,
        requestedAt: new Date().toISOString(),
      });
    } catch {
      clearTimeout(timer);
      device.pendingCommands.delete(commandId);
      resolve({
        ok: false,
        status: 503,
        code: 'STREAM_WRITE_FAILED',
        error: 'Failed to push command to the connected phone stream.',
      });
    }
  });
}

const MCP_TOOL_DEFINITIONS = [
  {
    name: 'app.ping',
    description: 'Check phone connection status, platform, and active Odysseus On-the-Fly view.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'app.navigate',
    description: 'Open a specific workspace section in Odysseus On-the-Fly on the phone.',
    inputSchema: {
      type: 'object',
      properties: {
        section: {
          type: 'string',
          enum: ['overview', 'chat', 'tasks', 'models', 'skills', 'documents', 'bridge', 'config'],
        },
      },
      required: ['section'],
    },
  },
  {
    name: 'app.open_chat',
    description: 'Send a prompt or handoff message directly into the phone Chat & Agents view.',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string' },
        mode: { type: 'string', enum: ['chat', 'agent'] },
      },
      required: ['prompt'],
    },
  },
  {
    name: 'device.location',
    description:
      'Read current GPS coordinates from the Android phone (requires Android ACCESS_FINE_LOCATION grant + remote permission).',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'device.camera_snapshot',
    description:
      'Capture a single JPEG snapshot from the phone camera (requires Android CAMERA grant + remote permission).',
    inputSchema: {
      type: 'object',
      properties: { facingMode: { type: 'string', enum: ['environment', 'user'] } },
    },
  },
  {
    name: 'device.microphone_sample',
    description:
      'Measure ambient audio level or record a short clip on the phone (requires Android RECORD_AUDIO grant + remote permission).',
    inputSchema: {
      type: 'object',
      properties: { durationMs: { type: 'number', minimum: 500, maximum: 8000 } },
    },
  },
  {
    name: 'device.clipboard_read',
    description:
      'Read text from the phone clipboard (requires Android clipboard grant + remote permission).',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'device.clipboard_write',
    description:
      'Write text to the phone clipboard (requires Android clipboard grant + remote permission).',
    inputSchema: {
      type: 'object',
      properties: { text: { type: 'string' } },
      required: ['text'],
    },
  },
  {
    name: 'device.sensors',
    description:
      'Read phone accelerometer/orientation telemetry and battery/network status (requires Android sensors grant + remote permission).',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'device.files_list',
    description:
      'List local phone files explicitly granted via Android Storage Access Framework (requires Storage grant + remote permission).',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'device.notify',
    description:
      'Deliver an Android system notification to the phone (requires Android POST_NOTIFICATIONS grant + remote permission).',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        body: { type: 'string' },
      },
      required: ['title'],
    },
  },
];

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '4mb' }));

  // Periodic stale device cleanup
  const cleanupTimer = setInterval(pruneStaleDevices, 5 * 60 * 1000);
  cleanupTimer.unref();

  app.get('/healthz', (_req: Request, res: Response) => {
    res.status(200).json({ ok: true });
  });

  // Protect all user-initiated outbound relay and phone-bridge session routes
  // strictly with verified Firebase ID tokens belonging to ALLOWED_OWNER_EMAIL.
  app.use('/api/relay', requireOwnerAuth);
  app.use('/api/bridge', requireOwnerAuth);

  // -------------------------------------------------------------------------
  // Outbound Relay Endpoints (Phone -> Odysseus PC)
  // -------------------------------------------------------------------------

  app.get('/api/relay/config', (_req: Request, res: Response) => {
    const envUrl = process.env.ODYSSEUS_URL?.trim() || '';
    const envToken = process.env.ODYSSEUS_TOKEN?.trim() || '';
    let defaultHost: string | null = null;
    if (envUrl) {
      try {
        defaultHost = new URL(envUrl).origin;
      } catch {
        defaultHost = null;
      }
    }
    res.json({
      hasServerDefault: Boolean(defaultHost),
      defaultOrigin: defaultHost,
      hasServerToken: Boolean(envToken),
    });
  });

  app.post('/api/relay/request', async (req: Request, res: Response) => {
    const payload = (req.body || {}) as RelayBody;
    const method = (payload.method || 'GET').toUpperCase();
    if (!ALLOWED_METHODS.has(method)) {
      res.status(400).json({ error: `Unsupported HTTP method: ${method}` });
      return;
    }

    const useDefault = Boolean(payload.useServerDefault);
    const rawBaseUrl = useDefault ? process.env.ODYSSEUS_URL || '' : payload.targetUrl || '';
    if (!rawBaseUrl.trim()) {
      res.status(400).json({ error: 'No target Odysseus URL configured.' });
      return;
    }

    let safeBase: URL;
    let safePath: string;
    try {
      safeBase = await validatePublicHttpsBaseUrl(rawBaseUrl);
      safePath = validateOdysseusPath(payload.path || '', safeBase);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid request target.' });
      return;
    }

    const normalizedBase = safeBase.toString().replace(/\/+$/, '');
    const upstreamUrl = `${normalizedBase}${safePath}`;
    const bearerToken =
      (typeof payload.token === 'string' && payload.token.trim()) ||
      (useDefault ? process.env.ODYSSEUS_TOKEN?.trim() || '' : '');

    const upstreamHeaders: Record<string, string> = {
      Accept: payload.stream ? 'text/event-stream, application/json, text/plain' : 'application/json, text/plain',
    };
    if (bearerToken) {
      upstreamHeaders.Authorization = `Bearer ${bearerToken}`;
    }
    if (payload.body !== undefined && method !== 'GET' && method !== 'DELETE') {
      upstreamHeaders['Content-Type'] = 'application/json';
    }

    const controller = new AbortController();
    const timeoutMs = payload.stream ? 120_000 : 25_000;
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const upstreamResponse = await fetch(upstreamUrl, {
        method,
        headers: upstreamHeaders,
        body:
          payload.body !== undefined && method !== 'GET' && method !== 'DELETE'
            ? JSON.stringify(payload.body)
            : undefined,
        redirect: 'manual',
        signal: controller.signal,
      });

      if (upstreamResponse.status >= 300 && upstreamResponse.status < 400) {
        clearTimeout(timer);
        res.status(502).json({
          error:
            'Upstream Odysseus endpoint returned an HTTP redirect. Point directly to the final HTTPS endpoint URL.',
          status: upstreamResponse.status,
        });
        return;
      }

      if (payload.stream && upstreamResponse.ok && upstreamResponse.body) {
        res.status(upstreamResponse.status);
        res.setHeader(
          'Content-Type',
          upstreamResponse.headers.get('content-type') || 'text/event-stream; charset=utf-8'
        );
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Connection', 'keep-alive');

        const reader = upstreamResponse.body.getReader();
        req.on('close', () => {
          controller.abort();
          reader.cancel().catch(() => {});
        });

        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            res.write(Buffer.from(value));
          }
        } finally {
          clearTimeout(timer);
          res.end();
        }
        return;
      }

      clearTimeout(timer);
      const contentType = upstreamResponse.headers.get('content-type') || '';
      const rawText = await upstreamResponse.text();
      let parsedData: unknown = rawText;
      if (contentType.includes('application/json') && rawText.trim()) {
        try {
          parsedData = JSON.parse(rawText);
        } catch {
          parsedData = rawText;
        }
      }

      res.status(upstreamResponse.status).json({
        ok: upstreamResponse.ok,
        status: upstreamResponse.status,
        contentType,
        data: parsedData,
      });
    } catch (err) {
      clearTimeout(timer);
      const isAbort = err instanceof Error && err.name === 'AbortError';
      res.status(502).json({
        error: isAbort
          ? 'Connection to Odysseus timed out. Verify your PC is awake and the tunnel is active.'
          : err instanceof Error
            ? `Unable to reach Odysseus instance: ${err.message}`
            : 'Unable to reach Odysseus instance.',
      });
    }
  });

  // -------------------------------------------------------------------------
  // Phone-Side Bridge Session Routes (/api/bridge/*)
  // -------------------------------------------------------------------------

  app.post('/api/bridge/register', (req: Request, res: Response) => {
    pruneStaleDevices();
    if (registeredDevices.size >= MAX_REGISTERED_DEVICES) {
      // Evict oldest offline device if possible
      const oldestOffline = Array.from(registeredDevices.values())
        .filter((d) => !d.sseRes)
        .sort((a, b) => a.lastSeenAt - b.lastSeenAt)[0];
      if (oldestOffline) {
        registeredDevices.delete(oldestOffline.deviceId);
      } else {
        res.status(503).json({ error: 'Bridge capacity reached. Please retry shortly.' });
        return;
      }
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const rawName = typeof body.deviceName === 'string' ? body.deviceName.trim() : '';
    const deviceName = (rawName || 'Android Phone').slice(0, 64);
    const rawPlatform = typeof body.platform === 'string' ? body.platform : 'android';
    const platform: 'android' | 'ios' | 'desktop' =
      rawPlatform === 'android' || rawPlatform === 'ios' || rawPlatform === 'desktop'
        ? rawPlatform
        : 'android';
    const userAgentSummary =
      typeof body.userAgentSummary === 'string' ? body.userAgentSummary.slice(0, 120) : '';

    const deviceId = `dev_${crypto.randomBytes(8).toString('hex')}`;
    const deviceSecret = `ods_${crypto.randomBytes(24).toString('hex')}`;
    const pcToken = `odf_${crypto.randomBytes(24).toString('hex')}`;

    const initialPermissions = sanitizePermissionsInput(
      body.permissions,
      createDefaultPermissions()
    );

    const mcpEnabled = body.mcpEnabled !== false;
    const rawTimeoutSec = typeof body.commandTimeoutSec === 'number' ? body.commandTimeoutSec : 35;
    const commandTimeoutMs = Math.min(60, Math.max(5, Math.round(rawTimeoutSec))) * 1000;

    const record: RegisteredDevice = {
      deviceId,
      deviceName,
      platform,
      userAgentSummary,
      deviceSecretHash: sha256Buffer(deviceSecret),
      pcTokenHash: sha256Buffer(pcToken),
      pcTokenPrefix: `${pcToken.slice(0, 10)}…`,
      mcpEnabled,
      commandTimeoutMs,
      createdAt: new Date().toISOString(),
      lastSeenAt: Date.now(),
      permissions: initialPermissions,
      sseRes: null,
      pendingCommands: new Map(),
    };

    registeredDevices.set(deviceId, record);

    const origin = getPublicBaseOrigin(req);
    res.status(201).json({
      deviceId,
      deviceSecret,
      pcToken,
      pcTokenPrefix: record.pcTokenPrefix,
      hasStaticServerToken: Boolean(process.env.ODYSSEUS_INBOUND_TOKEN?.trim()),
      endpoints: {
        baseUrl: origin,
        status: `${origin}/api/inbound/status`,
        permissions: `${origin}/api/inbound/permissions`,
        command: `${origin}/api/inbound/command`,
        mcp: `${origin}/api/inbound/mcp`,
      },
    });
  });

  app.get('/api/bridge/stream', (req: Request, res: Response) => {
    const device = verifyDeviceSession(req);
    if (!device) {
      res.status(401).json({ error: 'Invalid or expired device session.' });
      return;
    }

    // Close any prior SSE connection for this device cleanly
    if (device.sseRes) {
      try {
        device.sseRes.end();
      } catch {
        // Ignore
      }
    }

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    device.sseRes = res;
    device.lastSeenAt = Date.now();

    writeSseEvent(res, 'connected', {
      deviceId: device.deviceId,
      connectedAt: new Date().toISOString(),
    });

    const heartbeat = setInterval(() => {
      if (device.sseRes !== res) {
        clearInterval(heartbeat);
        return;
      }
      device.lastSeenAt = Date.now();
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(heartbeat);
      }
    }, 20_000);

    req.on('close', () => {
      clearInterval(heartbeat);
      if (device.sseRes === res) {
        device.sseRes = null;
      }
    });
  });

  app.post('/api/bridge/capabilities', (req: Request, res: Response) => {
    const device = verifyDeviceSession(req);
    if (!device) {
      res.status(401).json({ error: 'Invalid or expired device session.' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    if (typeof body.deviceName === 'string' && body.deviceName.trim()) {
      device.deviceName = body.deviceName.trim().slice(0, 64);
    }
    if (typeof body.mcpEnabled === 'boolean') {
      device.mcpEnabled = body.mcpEnabled;
    }
    if (typeof body.commandTimeoutSec === 'number' && !Number.isNaN(body.commandTimeoutSec)) {
      device.commandTimeoutMs = Math.min(60, Math.max(5, Math.round(body.commandTimeoutSec))) * 1000;
    }
    device.permissions = sanitizePermissionsInput(body.permissions, device.permissions);
    res.json({
      ok: true,
      mcpEnabled: device.mcpEnabled,
      commandTimeoutSec: Math.round(device.commandTimeoutMs / 1000),
      permissions: device.permissions,
    });
  });

  app.post('/api/bridge/rotate-token', (req: Request, res: Response) => {
    const device = verifyDeviceSession(req);
    if (!device) {
      res.status(401).json({ error: 'Invalid or expired device session.' });
      return;
    }
    const nextPcToken = `odf_${crypto.randomBytes(24).toString('hex')}`;
    device.pcTokenHash = sha256Buffer(nextPcToken);
    device.pcTokenPrefix = `${nextPcToken.slice(0, 10)}…`;
    res.json({
      ok: true,
      pcToken: nextPcToken,
      pcTokenPrefix: device.pcTokenPrefix,
    });
  });

  app.post('/api/bridge/respond', (req: Request, res: Response) => {
    const device = verifyDeviceSession(req);
    if (!device) {
      res.status(401).json({ error: 'Invalid or expired device session.' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const commandId = typeof body.commandId === 'string' ? body.commandId.trim() : '';
    const pending = device.pendingCommands.get(commandId);
    if (!pending) {
      res.status(404).json({ error: 'Command not found or already timed out.' });
      return;
    }

    clearTimeout(pending.timer);
    device.pendingCommands.delete(commandId);

    const ok = Boolean(body.ok);
    const status =
      typeof body.status === 'number' && body.status >= 200 && body.status <= 599
        ? body.status
        : ok
          ? 200
          : 403;

    pending.resolve({
      ok,
      status,
      data: body.data,
      error: typeof body.error === 'string' ? body.error.slice(0, 500) : undefined,
      code: typeof body.code === 'string' ? body.code.slice(0, 80) : undefined,
    });

    res.json({ ok: true });
  });

  app.post('/api/bridge/unregister', (req: Request, res: Response) => {
    const device = verifyDeviceSession(req);
    if (!device) {
      res.status(401).json({ error: 'Invalid or expired device session.' });
      return;
    }
    if (device.sseRes) {
      try {
        device.sseRes.end();
      } catch {
        // Ignore
      }
    }
    for (const pending of device.pendingCommands.values()) {
      clearTimeout(pending.timer);
      pending.resolve({
        ok: false,
        status: 503,
        code: 'BRIDGE_DISABLED',
        error: 'Phone disconnected from inbound bridge.',
      });
    }
    registeredDevices.delete(device.deviceId);
    res.json({ ok: true });
  });

  app.post('/api/bridge/killswitch', (req: Request, res: Response) => {
    const device = verifyDeviceSession(req);
    if (!device) {
      res.status(401).json({ error: 'Invalid or expired device session.' });
      return;
    }
    if (device.sseRes) {
      try {
        writeSseEvent(device.sseRes, 'killed', { terminatedAt: new Date().toISOString() });
        device.sseRes.end();
      } catch {
        // Ignore
      }
      device.sseRes = null;
    }
    for (const pending of device.pendingCommands.values()) {
      clearTimeout(pending.timer);
      pending.resolve({
        ok: false,
        status: 503,
        code: 'KILLSWITCH_ENGAGED',
        error: 'Emergency Killswitch activated on device. All remote connections terminated.',
      });
    }
    device.pendingCommands.clear();
    registeredDevices.delete(device.deviceId);
    res.json({ ok: true, terminated: true });
  });

  // -------------------------------------------------------------------------
  // Inbound Odysseus PC Endpoints (/api/inbound/*)
  // Authenticated strictly with Bearer <pcToken> or server ODYSSEUS_INBOUND_TOKEN
  // -------------------------------------------------------------------------

  app.get('/api/inbound/status', (req: Request, res: Response) => {
    const clientIp = req.ip || 'unknown';
    if (!checkAuthRateLimit(clientIp)) {
      res.status(429).json({ error: 'Too many failed authentication attempts. Retry in 60s.' });
      return;
    }
    const device = resolvePcAuthorizedDevice(req);
    if (!device) {
      recordAuthFailure(clientIp);
      res.status(401).json({
        error:
          'Unauthorized. Supply Authorization: Bearer <your_odf_token> from Odysseus On-the-Fly Phone Bridge.',
      });
      return;
    }

    res.json({
      ok: true,
      app: 'Odysseus On-the-Fly',
      deviceId: device.deviceId,
      deviceName: device.deviceName,
      platform: device.platform,
      online: Boolean(device.sseRes),
      lastSeenAt: new Date(device.lastSeenAt).toISOString(),
      permissions: device.permissions,
      supportedActions: Array.from(VALID_INBOUND_ACTIONS),
    });
  });

  app.get('/api/inbound/permissions', (req: Request, res: Response) => {
    const clientIp = req.ip || 'unknown';
    if (!checkAuthRateLimit(clientIp)) {
      res.status(429).json({ error: 'Too many failed authentication attempts. Retry in 60s.' });
      return;
    }
    const device = resolvePcAuthorizedDevice(req);
    if (!device) {
      recordAuthFailure(clientIp);
      res.status(401).json({ error: 'Unauthorized inbound PC token.' });
      return;
    }

    res.json({
      ok: true,
      deviceId: device.deviceId,
      deviceName: device.deviceName,
      platform: device.platform,
      online: Boolean(device.sseRes),
      permissions: device.permissions,
    });
  });

  app.post('/api/inbound/command', async (req: Request, res: Response) => {
    const clientIp = req.ip || 'unknown';
    if (!checkAuthRateLimit(clientIp)) {
      res.status(429).json({ error: 'Too many failed authentication attempts. Retry in 60s.' });
      return;
    }
    const device = resolvePcAuthorizedDevice(req);
    if (!device) {
      recordAuthFailure(clientIp);
      res.status(401).json({ error: 'Unauthorized inbound PC token.' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const action = typeof body.action === 'string' ? body.action.trim() : '';
    if (!VALID_INBOUND_ACTIONS.has(action)) {
      res.status(400).json({
        error: `Unknown action "${action}". Allowed actions: ${Array.from(VALID_INBOUND_ACTIONS).join(', ')}`,
      });
      return;
    }

    const params =
      body.params && typeof body.params === 'object' && !Array.isArray(body.params)
        ? (body.params as Record<string, unknown>)
        : {};
    const requesterLabel =
      typeof body.requester === 'string' && body.requester.trim()
        ? body.requester.trim().slice(0, 64)
        : 'Odysseus PC';

    const outcome = await dispatchInboundCommand(
      device,
      action as InboundAction,
      params,
      requesterLabel
    );

    res.status(outcome.status).json(outcome);
  });

  app.post('/api/inbound/mcp', async (req: Request, res: Response) => {
    const clientIp = req.ip || 'unknown';
    if (!checkAuthRateLimit(clientIp)) {
      res.status(429).json({ error: 'Too many failed authentication attempts. Retry in 60s.' });
      return;
    }
    const device = resolvePcAuthorizedDevice(req);
    if (!device) {
      recordAuthFailure(clientIp);
      res.status(401).json({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32001, message: 'Unauthorized inbound PC token.' },
      });
      return;
    }

    if (!device.mcpEnabled) {
      res.status(403).json({
        jsonrpc: '2.0',
        id: (req.body as Record<string, unknown> | undefined)?.id ?? null,
        error: {
          code: -32002,
          message: 'MCP JSON-RPC endpoint is disabled in Odysseus On-the-Fly Settings.',
        },
      });
      return;
    }

    const rpc = (req.body || {}) as Record<string, unknown>;
    const rpcId = rpc.id ?? null;
    const method = typeof rpc.method === 'string' ? rpc.method : '';

    if (method === 'initialize') {
      res.json({
        jsonrpc: '2.0',
        id: rpcId,
        result: {
          protocolVersion: '2024-11-05',
          serverInfo: { name: 'odysseus-on-the-fly-phone-bridge', version: '1.0.0' },
          capabilities: { tools: {} },
        },
      });
      return;
    }

    if (method === 'tools/list') {
      res.json({
        jsonrpc: '2.0',
        id: rpcId,
        result: { tools: MCP_TOOL_DEFINITIONS },
      });
      return;
    }

    if (method === 'tools/call') {
      const rpcParams = (rpc.params || {}) as Record<string, unknown>;
      const toolName = typeof rpcParams.name === 'string' ? rpcParams.name.trim() : '';
      if (!VALID_INBOUND_ACTIONS.has(toolName)) {
        res.status(400).json({
          jsonrpc: '2.0',
          id: rpcId,
          error: { code: -32602, message: `Unknown tool "${toolName}"` },
        });
        return;
      }
      const args =
        rpcParams.arguments &&
        typeof rpcParams.arguments === 'object' &&
        !Array.isArray(rpcParams.arguments)
          ? (rpcParams.arguments as Record<string, unknown>)
          : {};

      const outcome = await dispatchInboundCommand(
        device,
        toolName as InboundAction,
        args,
        'Odysseus PC (MCP)'
      );

      if (!outcome.ok) {
        res.status(outcome.status).json({
          jsonrpc: '2.0',
          id: rpcId,
          result: {
            isError: true,
            content: [{ type: 'text', text: outcome.error || 'Tool call blocked by device.' }],
          },
        });
        return;
      }

      res.json({
        jsonrpc: '2.0',
        id: rpcId,
        result: {
          isError: false,
          content: [{ type: 'text', text: JSON.stringify(outcome.data ?? { ok: true }) }],
        },
      });
      return;
    }

    res.status(400).json({
      jsonrpc: '2.0',
      id: rpcId,
      error: { code: -32601, message: `Unsupported JSON-RPC method "${method}"` },
    });
  });

  // -------------------------------------------------------------------------
  // Vite / Static Frontend Hosting
  // -------------------------------------------------------------------------

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
      plugins: [
        {
          name: 'disable-vite-client-ws',
          transform(code, id) {
            if (id.includes('vite/dist/client/client.mjs')) {
              return code
                .replace(
                  'transport.connect(createHMRHandler(handleMessage));',
                  '/* WebSocket disabled in middlewareMode */'
                )
                .replace(
                  'else throw new SendBeforeConnectError("send was called before connect");',
                  'else return;'
                )
                .replace(
                  'else throw new SendBeforeConnectError("invoke was called before connect");',
                  'else return;'
                );
            }
            return null;
          },
        },
      ],
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(DIST_PATH));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(DIST_PATH, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Odysseus On-the-Fly server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
