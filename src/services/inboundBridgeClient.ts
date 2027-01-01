import {
  AndroidPermissionRecord,
  AndroidResourceKey,
  InboundBridgeConfig,
  InboundBridgeSession,
  InboundCommandEvent,
} from '../types/odysseus';
import { detectDeviceEnvironment } from './androidPermissions';
import { getOwnerIdToken } from '../firebase';

async function buildBridgeHeaders(
  extra: Record<string, string> = {}
): Promise<Record<string, string>> {
  const headers: Record<string, string> = { ...extra };
  const idToken = await getOwnerIdToken();
  if (idToken) {
    headers['X-Firebase-Auth'] = idToken;
  }
  return headers;
}

function serializePermissionsForServer(
  permissions: Record<AndroidResourceKey, AndroidPermissionRecord>
): Record<
  AndroidResourceKey,
  { osState: string; remotePolicy: string; androidPermission: string; updatedAt: string }
> {
  const out = {} as Record<
    AndroidResourceKey,
    { osState: string; remotePolicy: string; androidPermission: string; updatedAt: string }
  >;
  (Object.keys(permissions) as AndroidResourceKey[]).forEach((key) => {
    const p = permissions[key];
    out[key] = {
      osState: p.osState,
      remotePolicy: p.remotePolicy,
      androidPermission: p.androidPermission,
      updatedAt: p.updatedAt,
    };
  });
  return out;
}

export async function registerInboundBridge(
  config: InboundBridgeConfig,
  permissions: Record<AndroidResourceKey, AndroidPermissionRecord>
): Promise<{ ok: boolean; session?: InboundBridgeSession; error?: string }> {
  const env = detectDeviceEnvironment();
  try {
    const headers = await buildBridgeHeaders({ 'Content-Type': 'application/json' });
    const res = await fetch('/api/bridge/register', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        deviceName: config.deviceName.trim() || env.suggestedDeviceName,
        platform: env.platform,
        userAgentSummary: env.userAgentSummary,
        mcpEnabled: config.mcpEnabled,
        commandTimeoutSec: config.commandTimeoutSec,
        permissions: serializePermissionsForServer(permissions),
      }),
    });
    const json = (await res.json().catch(() => ({}))) as InboundBridgeSession & { error?: string };
    if (!res.ok || !json.deviceId || !json.deviceSecret) {
      return { ok: false, error: json.error || `Registration failed (HTTP ${res.status})` };
    }
    return { ok: true, session: json };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to register inbound bridge.',
    };
  }
}

export async function syncBridgeCapabilities(
  session: InboundBridgeSession,
  config: InboundBridgeConfig,
  permissions: Record<AndroidResourceKey, AndroidPermissionRecord>
): Promise<boolean> {
  try {
    const headers = await buildBridgeHeaders({
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.deviceSecret}`,
      'X-Device-Id': session.deviceId,
    });
    const res = await fetch('/api/bridge/capabilities', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        deviceName: config.deviceName.trim(),
        mcpEnabled: config.mcpEnabled,
        commandTimeoutSec: config.commandTimeoutSec,
        permissions: serializePermissionsForServer(permissions),
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function rotateInboundPcToken(
  session: InboundBridgeSession
): Promise<{ ok: boolean; pcToken?: string; pcTokenPrefix?: string; error?: string }> {
  try {
    const headers = await buildBridgeHeaders({
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.deviceSecret}`,
      'X-Device-Id': session.deviceId,
    });
    const res = await fetch('/api/bridge/rotate-token', {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      pcToken?: string;
      pcTokenPrefix?: string;
      error?: string;
    };
    if (!res.ok || !json.pcToken) {
      return { ok: false, error: json.error || `Rotate failed (HTTP ${res.status})` };
    }
    return { ok: true, pcToken: json.pcToken, pcTokenPrefix: json.pcTokenPrefix };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Token rotation failed.' };
  }
}

export async function respondToInboundCommand(
  session: InboundBridgeSession,
  payload: {
    commandId: string;
    ok: boolean;
    status: number;
    data?: unknown;
    error?: string;
    code?: string;
  }
): Promise<void> {
  try {
    const headers = await buildBridgeHeaders({
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.deviceSecret}`,
      'X-Device-Id': session.deviceId,
    });
    await fetch('/api/bridge/respond', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
  } catch {
    // Best-effort reply
  }
}

export async function unregisterInboundBridge(session: InboundBridgeSession): Promise<void> {
  try {
    const headers = await buildBridgeHeaders({
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.deviceSecret}`,
      'X-Device-Id': session.deviceId,
    });
    await fetch('/api/bridge/unregister', {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    });
  } catch {
    // Ignore
  }
}

export async function triggerServerBridgeKillswitch(session: InboundBridgeSession): Promise<void> {
  try {
    const headers = await buildBridgeHeaders({
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.deviceSecret}`,
      'X-Device-Id': session.deviceId,
    });
    await fetch('/api/bridge/killswitch', {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    });
  } catch {
    // Ignore — client stream is already aborted locally
  }
}

/**
 * Opens an authenticated SSE stream via fetch() so the deviceSecret stays strictly
 * in the Authorization header (never exposed in URL query strings).
 */
export function openBridgeEventStream(
  session: InboundBridgeSession,
  handlers: {
    onConnected: () => void;
    onCommand: (event: InboundCommandEvent) => void;
    onDisconnected: (reason?: string) => void;
  }
): () => void {
  const controller = new AbortController();
  let stopped = false;

  const run = async () => {
    try {
      const headers = await buildBridgeHeaders({
        Accept: 'text/event-stream',
        Authorization: `Bearer ${session.deviceSecret}`,
        'X-Device-Id': session.deviceId,
      });
      const res = await fetch('/api/bridge/stream', {
        method: 'GET',
        headers,
        signal: controller.signal,
      });

      if (!res.ok || !res.body) {
        if (!stopped) handlers.onDisconnected(`Stream closed (HTTP ${res.status})`);
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (!stopped) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split('\n\n');
        buffer = frames.pop() || '';

        for (const frame of frames) {
          const lines = frame.split('\n');
          let eventName = 'message';
          const dataParts: string[] = [];

          for (const line of lines) {
            if (line.startsWith(':')) continue;
            if (line.startsWith('event:')) {
              eventName = line.slice(6).trim();
            } else if (line.startsWith('data:')) {
              dataParts.push(line.slice(5).trim());
            }
          }

          if (dataParts.length === 0) continue;
          const rawJson = dataParts.join('\n');

          try {
            const parsed = JSON.parse(rawJson);
            if (eventName === 'connected') {
              handlers.onConnected();
            } else if (eventName === 'command') {
              handlers.onCommand(parsed as InboundCommandEvent);
            } else if (eventName === 'killed') {
              handlers.onDisconnected('Terminated by Killswitch');
              return;
            }
          } catch {
            // Ignore malformed SSE frame
          }
        }
      }

      if (!stopped) handlers.onDisconnected('Stream ended');
    } catch (err) {
      if (!stopped) {
        handlers.onDisconnected(err instanceof Error ? err.message : 'Stream interrupted');
      }
    }
  };

  void run();

  return () => {
    stopped = true;
    controller.abort();
  };
}

/**
 * Allows the user to verify their live inbound PC endpoint end-to-end by firing
 * a real authenticated request to /api/inbound/command using the active PC token.
 */
export async function testInboundPcCommand(
  pcToken: string,
  action: string,
  params: Record<string, unknown> = {}
): Promise<{ ok: boolean; status: number; data: unknown }> {
  try {
    const res = await fetch('/api/inbound/command', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${pcToken}`,
      },
      body: JSON.stringify({
        action,
        params,
        requester: 'Endpoint Self-Test',
      }),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      data: { error: err instanceof Error ? err.message : 'Self-test failed' },
    };
  }
}
