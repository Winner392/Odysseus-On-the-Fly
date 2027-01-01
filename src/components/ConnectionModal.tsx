import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  KeyRound,
  LogIn,
  Plus,
  Radar,
  RefreshCw,
  ShieldCheck,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  AuthMode,
  DEFAULT_ENDPOINTS,
  InstanceProfile,
  ServerRelayConfig,
  TransportMode,
} from '../types/odysseus';
import {
  isLikelyPrivateOrLocalUrl,
  isValidHttpsTunnelUrl,
  loginToLanOdysseus,
  testTunnelEndpoint,
} from '../services/odysseusClient';
import {
  buildCaddyLanCommand,
  buildOdysseusLanEnvSnippet,
  buildTailscaleServeCommand,
  detectLocalSubnetPrefix,
  DirectProbeDiagnostics,
  DiscoveredOdysseusEndpoint,
  getCurrentAppOrigin,
  NetworkScanProgress,
  probeSpecificHost,
  scanNetworkForOdysseus,
} from '../services/networkDiscovery';

interface ConnectionModalProps {
  open: boolean;
  onClose: () => void;
  profiles: InstanceProfile[];
  activeProfileId: string;
  token: string;
  relayConfig: ServerRelayConfig;
  onSaveAndConnect: (
    profile: InstanceProfile,
    token: string,
    allProfiles: InstanceProfile[]
  ) => void;
  onLaunchSimulator: () => void;
}

function diagnosticReasonLabel(reason: DirectProbeDiagnostics['reason']): string {
  switch (reason) {
    case 'ok':
      return 'Verified';
    case 'auth_required':
      return 'Auth Required';
    case 'cors_origin_missing':
      return 'CORS Origin Needed';
    case 'mixed_content':
      return 'Mixed Content Blocked';
    case 'unreachable_or_loopback':
      return 'Port Closed / Loopback';
    case 'killswitch':
      return 'Killswitch Active';
    default:
      return 'Check Address';
  }
}

export function ConnectionModal({
  open,
  onClose,
  profiles,
  activeProfileId,
  token,
  relayConfig,
  onSaveAndConnect,
  onLaunchSimulator,
}: ConnectionModalProps) {
  const initialProfile =
    profiles.find((p) => p.id === activeProfileId) ||
    profiles[0] || {
      id: 'default-pc',
      name: 'My PC Odysseus',
      baseUrl: 'http://localhost:7011',
      transport: 'direct' as TransportMode,
      authMode: 'token' as AuthMode,
      useServerDefault: false,
      syncIntervalSec: 30,
      endpoints: { ...DEFAULT_ENDPOINTS },
    };

  const [selectedId, setSelectedId] = useState<string>(initialProfile.id);
  const [localProfiles, setLocalProfiles] = useState<InstanceProfile[]>(profiles);
  const [name, setName] = useState(initialProfile.name);
  const [baseUrl, setBaseUrl] = useState(initialProfile.baseUrl);
  const [transport, setTransport] = useState<TransportMode>(initialProfile.transport);
  const [authMode, setAuthMode] = useState<AuthMode>(initialProfile.authMode || 'token');
  const [fallbackTunnelUrl, setFallbackTunnelUrl] = useState<string>(
    initialProfile.fallbackTunnelUrl || ''
  );
  const [autoFailover, setAutoFailover] = useState<boolean>(
    Boolean(initialProfile.autoFailover)
  );
  const [testingTunnel, setTestingTunnel] = useState<boolean>(false);
  const [tunnelDiag, setTunnelDiag] = useState<{ ok: boolean; message: string } | null>(null);
  const [useServerDefault, setUseServerDefault] = useState<boolean>(
    Boolean(initialProfile.useServerDefault)
  );
  const [syncIntervalSec, setSyncIntervalSec] = useState<number>(initialProfile.syncIntervalSec);
  const [sessionToken, setSessionToken] = useState<string>(token);
  const [showGuide, setShowGuide] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);

  // Direct LAN Admin Login state (password stays strictly ephemeral and is cleared right after submit)
  const [lanUsername, setLanUsername] = useState<string>('admin');
  const [lanPassword, setLanPassword] = useState<string>('');
  const [signingInLan, setSigningInLan] = useState<boolean>(false);
  const [lanLoginFeedback, setLanLoginFeedback] = useState<{ ok: boolean; text: string } | null>(
    null
  );

  // Automatic local network discovery + specific PC IP tester
  const [subnetPrefix, setSubnetPrefix] = useState<string>('192.168.1.');
  const [scanPort, setScanPort] = useState<number>(7011);
  const [scanBothPorts, setScanBothPorts] = useState<boolean>(true);
  const [directIpInput, setDirectIpInput] = useState<string>('');
  const [probingDirectIp, setProbingDirectIp] = useState<boolean>(false);
  const [directDiag, setDirectDiag] = useState<DirectProbeDiagnostics | null>(null);
  const [discovered, setDiscovered] = useState<DiscoveredOdysseusEndpoint[]>([]);
  const [scanProgress, setScanProgress] = useState<NetworkScanProgress>({
    scanned: 0,
    total: 0,
    running: false,
    detectedSubnet: null,
    mixedContentLikelyBlocked: false,
  });
  const scanAbortRef = useRef<AbortController | null>(null);

  const stopScan = useCallback(() => {
    if (scanAbortRef.current) {
      scanAbortRef.current.abort();
      scanAbortRef.current = null;
    }
    setScanProgress((prev) => ({ ...prev, running: false }));
  }, []);

  const runNetworkScan = useCallback(
    async (
      mode: 'quick' | 'subnet',
      overrideSubnet?: string,
      overridePort?: number,
      overrideScanBoth?: boolean
    ) => {
      if (scanAbortRef.current) {
        scanAbortRef.current.abort();
      }
      const controller = new AbortController();
      scanAbortRef.current = controller;
      setDiscovered([]);
      setDirectDiag(null);

      await scanNetworkForOdysseus({
        mode,
        subnetPrefix: overrideSubnet ?? subnetPrefix,
        port: overridePort ?? scanPort,
        scanBothPorts: overrideScanBoth ?? scanBothPorts,
        profiles: localProfiles,
        signal: controller.signal,
        onFound: (ep) => {
          setDiscovered((prev) => (prev.some((x) => x.url === ep.url) ? prev : [...prev, ep]));
        },
        onProgress: (prog) => {
          setScanProgress(prog);
        },
      });
    },
    [subnetPrefix, scanPort, scanBothPorts, localProfiles]
  );

  useEffect(() => {
    if (!open) return;
    let active = true;
    void detectLocalSubnetPrefix(profiles).then((detected) => {
      if (!active) return;
      const prefix = detected || '192.168.1.';
      setSubnetPrefix(prefix);
      setDirectIpInput((prev) => prev || prefix);
      void runNetworkScan('quick', prefix, 7011, true);
    });
    return () => {
      active = false;
      stopScan();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const resolveFormBaseUrl = (): string => {
    const normalizedInput = baseUrl.trim();
    if (!normalizedInput) return '';
    return !/^https?:\/\//i.test(normalizedInput)
      ? `http://${normalizedInput}`
      : normalizedInput;
  };

  const handleUseDiscovered = (ep: DiscoveredOdysseusEndpoint, connectImmediately: boolean) => {
    const effectiveAuth: AuthMode =
      ep.transport === 'relay' && ep.suggestedAuthMode === 'cookie'
        ? 'token'
        : ep.suggestedAuthMode;

    setName(ep.label);
    setBaseUrl(ep.url);
    setTransport(ep.transport);
    setAuthMode(effectiveAuth);
    setUseServerDefault(false);
    setLanLoginFeedback(null);

    if (connectImmediately) {
      const existing = localProfiles.find((p) => p.baseUrl === ep.url);
      const profileId = existing?.id || `net-${Date.now().toString(36)}`;
      const updated: InstanceProfile = {
        id: profileId,
        name: ep.label,
        baseUrl: ep.url,
        transport: ep.transport,
        authMode: effectiveAuth,
        fallbackTunnelUrl:
          existing?.fallbackTunnelUrl || (fallbackTunnelUrl.trim() || undefined),
        autoFailover: existing?.autoFailover ?? autoFailover,
        useServerDefault: false,
        syncIntervalSec,
        endpoints: existing?.endpoints || { ...DEFAULT_ENDPOINTS },
      };
      const nextList = localProfiles.some((p) => p.id === updated.id)
        ? localProfiles.map((p) => (p.id === updated.id ? updated : p))
        : [...localProfiles, updated];
      stopScan();
      setLanPassword('');
      onSaveAndConnect(updated, sessionToken.trim(), nextList);
      onClose();
    }
  };

  const handleTestSpecificIp = async () => {
    setProbingDirectIp(true);
    setDirectDiag(null);
    const diag = await probeSpecificHost(directIpInput, scanPort, scanBothPorts);
    setDirectDiag(diag);
    setProbingDirectIp(false);
    if (diag.endpoint) {
      setDiscovered((prev) =>
        prev.some((x) => x.url === diag.endpoint!.url) ? prev : [diag.endpoint!, ...prev]
      );
      setBaseUrl(diag.endpoint.url);
      setTransport(diag.endpoint.transport);
      setName(diag.endpoint.label);
      setAuthMode(
        diag.endpoint.transport === 'relay' && diag.endpoint.suggestedAuthMode === 'cookie'
          ? 'token'
          : diag.endpoint.suggestedAuthMode
      );
    }
  };

  const handleLanAdminLogin = async () => {
    const targetUrl = resolveFormBaseUrl();
    if (!targetUrl) {
      setLanLoginFeedback({ ok: false, text: 'Enter your Odysseus LAN URL above first.' });
      return;
    }
    if (!lanPassword) {
      setLanLoginFeedback({ ok: false, text: 'Enter your Odysseus admin password.' });
      return;
    }
    setSigningInLan(true);
    setLanLoginFeedback(null);
    const pw = lanPassword;
    setLanPassword('');
    const result = await loginToLanOdysseus(targetUrl, lanUsername, pw);
    setSigningInLan(false);
    if (result.ok) {
      if (result.sessionToken) {
        setSessionToken(result.sessionToken);
      }
      setLanLoginFeedback({ ok: true, text: result.detail });
    } else {
      setLanLoginFeedback({ ok: false, text: result.error || result.detail });
    }
  };

  const handleTestFallbackTunnel = async () => {
    setTestingTunnel(true);
    setTunnelDiag(null);
    const result = await testTunnelEndpoint(fallbackTunnelUrl, sessionToken.trim());
    setTunnelDiag({ ok: result.ok, message: result.message });
    setTestingTunnel(false);
  };

  const selectProfile = (p: InstanceProfile) => {
    setSelectedId(p.id);
    setName(p.name);
    setBaseUrl(p.baseUrl);
    setTransport(p.transport);
    setAuthMode(p.authMode || 'token');
    setFallbackTunnelUrl(p.fallbackTunnelUrl || '');
    setAutoFailover(Boolean(p.autoFailover));
    setTunnelDiag(null);
    setLanLoginFeedback(null);
    setLanPassword('');
    setUseServerDefault(Boolean(p.useServerDefault));
    setSyncIntervalSec(p.syncIntervalSec);
  };

  const handleSelectTransport = (next: TransportMode) => {
    setTransport(next);
    if (next === 'relay' && authMode === 'cookie') {
      setAuthMode('token');
    }
  };

  const handleAddProfile = () => {
    const newProfile: InstanceProfile = {
      id: `pc-${Date.now().toString(36)}`,
      name: 'LAN Odysseus PC',
      baseUrl: `${subnetPrefix ? `http://${subnetPrefix}10` : 'http://192.168.1.10'}:7011`,
      transport: 'direct',
      authMode: 'cookie',
      fallbackTunnelUrl: undefined,
      autoFailover: false,
      useServerDefault: false,
      syncIntervalSec: 30,
      endpoints: { ...DEFAULT_ENDPOINTS },
    };
    setLocalProfiles((prev) => [...prev, newProfile]);
    selectProfile(newProfile);
  };

  const handleDeleteProfile = (id: string) => {
    if (localProfiles.length <= 1) return;
    const next = localProfiles.filter((p) => p.id !== id);
    setLocalProfiles(next);
    if (selectedId === id) {
      selectProfile(next[0]);
    }
  };

  const copyCommand = async (cmd: string) => {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedCmd(cmd);
      setTimeout(() => setCopiedCmd(null), 1800);
    } catch {
      // Clipboard blocked in some embedded contexts
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const existing = localProfiles.find((p) => p.id === selectedId);
    const finalUrl = resolveFormBaseUrl();

    const cleanedFallback = fallbackTunnelUrl.trim();
    const finalFallback =
      cleanedFallback && !/^https?:\/\//i.test(cleanedFallback)
        ? `https://${cleanedFallback}`
        : cleanedFallback;

    const effectiveAuthMode: AuthMode =
      transport === 'sandbox'
        ? 'none'
        : transport === 'relay' && authMode === 'cookie'
          ? 'token'
          : authMode;

    const updated: InstanceProfile = {
      id: selectedId,
      name: name.trim() || 'Odysseus PC',
      baseUrl: finalUrl,
      transport,
      authMode: effectiveAuthMode,
      fallbackTunnelUrl:
        transport === 'direct' && finalFallback ? finalFallback : undefined,
      autoFailover:
        transport === 'direct' ? Boolean(autoFailover && finalFallback) : false,
      useServerDefault: transport === 'relay' ? useServerDefault : false,
      syncIntervalSec,
      endpoints: existing?.endpoints || { ...DEFAULT_ENDPOINTS },
    };
    const nextList = localProfiles.some((p) => p.id === updated.id)
      ? localProfiles.map((p) => (p.id === updated.id ? updated : p))
      : [...localProfiles, updated];
    stopScan();
    setLanPassword('');
    onSaveAndConnect(updated, sessionToken.trim(), nextList);
    onClose();
  };

  const privateUrlWarning =
    transport === 'relay' &&
    !useServerDefault &&
    baseUrl.trim() &&
    isLikelyPrivateOrLocalUrl(baseUrl);
  const invalidFallbackWarning =
    transport === 'direct' &&
    autoFailover &&
    fallbackTunnelUrl.trim().length > 0 &&
    !isValidHttpsTunnelUrl(
      /^https?:\/\//i.test(fallbackTunnelUrl.trim())
        ? fallbackTunnelUrl.trim()
        : `https://${fallbackTunnelUrl.trim()}`
    );

  const appOrigin = getCurrentAppOrigin();
  const envSnippet = buildOdysseusLanEnvSnippet(scanPort, appOrigin);
  const tailscaleServeCmd = buildTailscaleServeCommand(scanPort);
  const caddyLanCmd = buildCaddyLanCommand('odysseus.local', scanPort);

  const setupCommands = [
    {
      label: '1. Restart Docker Compose after updating PC .env',
      cmd: 'docker compose up -d',
    },
    {
      label: '2. LAN HTTPS Proxy (Tailscale Serve — zero mixed-content blocks)',
      cmd: tailscaleServeCmd,
    },
    {
      label: '3. LAN HTTPS Proxy (Caddy with local TLS cert)',
      cmd: caddyLanCmd,
    },
    {
      label: '4. Away-from-home Failover (Cloudflare Quick Tunnel)',
      cmd: `cloudflared tunnel --url http://localhost:${scanPort}`,
    },
    {
      label: '5. Away-from-home Failover (Tailscale Funnel)',
      cmd: `tailscale funnel ${scanPort}`,
    },
    {
      label: '6. Find initial Docker admin password on your PC',
      cmd: 'docker compose logs odysseus | grep -i password',
    },
  ];

  const authOptions: Array<{ id: AuthMode; label: string; desc: string }> =
    transport === 'direct'
      ? [
          { id: 'token', label: 'ody_ API Token', desc: 'Bearer header' },
          { id: 'cookie', label: 'Admin Login', desc: 'LAN session cookie' },
          { id: 'none', label: 'Open LAN', desc: 'AUTH_ENABLED=false' },
        ]
      : [
          { id: 'token', label: 'ody_ API Token', desc: 'Bearer header' },
          { id: 'none', label: 'No Auth', desc: 'AUTH_ENABLED=false' },
        ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="connect-modal-title"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-2xl max-h-[92vh] flex flex-col rounded-xl ody-surface border ody-border shadow-xl overflow-hidden"
      >
        {/* Sticky Header */}
        <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b ody-border shrink-0">
          <div>
            <h2 id="connect-modal-title" className="font-display text-base font-bold">
              Connect Odysseus On-the-Fly
            </h2>
            <p className="text-xs ody-text-muted mt-0.5">
              Connect to your Docker Compose Odysseus instance on LAN (port 7011 or 7000) or via
              HTTPS proxy.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setLanPassword('');
              onClose();
            }}
            className="p-2 rounded-lg ody-text-muted hover:bg-black/5 dark:hover:bg-white/10 focus-visible:outline-2"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
          {/* Automatic Current-Network Odysseus Discovery */}
          <div className="rounded-xl ody-surface-muted border ody-border p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <Radar className="w-4 h-4 ody-accent-text shrink-0" />
                <div>
                  <div className="text-xs font-semibold">Discover Odysseus on Current Network</div>
                  <div className="text-[11px] ody-text-muted">
                    {scanProgress.running
                      ? `Probing LAN /api/health (${scanProgress.scanned}/${scanProgress.total})…`
                      : discovered.length > 0
                        ? `Found ${discovered.length} Odysseus endpoint${discovered.length === 1 ? '' : 's'}`
                        : 'Probes localhost, mDNS, LAN HTTPS proxies, and subnet ports 7011 & 7000.'}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {scanProgress.running ? (
                  <button
                    type="button"
                    onClick={stopScan}
                    className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[36px] text-xs font-medium rounded-lg border ody-border ody-surface hover:brightness-95 whitespace-nowrap"
                  >
                    <Square className="w-3 h-3" />
                    Stop
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => void runNetworkScan('quick')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[36px] text-xs font-medium rounded-lg border ody-border ody-surface hover:brightness-95 whitespace-nowrap"
                    >
                      <RefreshCw className="w-3 h-3" />
                      Quick Scan
                    </button>
                    <button
                      type="button"
                      onClick={() => void runNetworkScan('subnet')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[36px] text-xs font-semibold rounded-lg ody-accent-bg whitespace-nowrap"
                    >
                      Full Subnet
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Subnet & Port + Direct PC IP Probe */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 text-xs">
              <div className="sm:col-span-5 flex items-center gap-1.5">
                <span className="ody-text-muted whitespace-nowrap">Subnet</span>
                <input
                  type="text"
                  value={subnetPrefix}
                  onChange={(e) => setSubnetPrefix(e.target.value)}
                  placeholder="192.168.1."
                  className="flex-1 min-w-0 px-2 py-1.5 font-mono text-xs rounded-md ody-surface border ody-border text-[var(--ody-fg)] focus:outline-none"
                />
                <span className="ody-text-muted">:</span>
                <input
                  type="number"
                  min={1}
                  max={65535}
                  value={scanPort}
                  onChange={(e) => setScanPort(Number(e.target.value) || 7011)}
                  className="w-16 px-2 py-1.5 font-mono text-xs rounded-md ody-surface border ody-border text-[var(--ody-fg)] focus:outline-none"
                />
              </div>

              <div className="sm:col-span-7 flex items-center gap-1.5">
                <input
                  type="text"
                  value={directIpInput}
                  onChange={(e) => setDirectIpInput(e.target.value)}
                  placeholder="PC IP, odysseus.local, or https:// LAN proxy"
                  className="flex-1 min-w-0 px-2.5 py-1.5 font-mono text-xs rounded-md ody-surface border ody-border text-[var(--ody-fg)] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={probingDirectIp || !directIpInput.trim()}
                  onClick={() => void handleTestSpecificIp()}
                  className="px-3 py-1.5 min-h-[34px] text-xs font-semibold rounded-md ody-accent-bg whitespace-nowrap disabled:opacity-50"
                >
                  {probingDirectIp ? 'Testing…' : 'Test PC IP'}
                </button>
              </div>
            </div>

            <label className="inline-flex items-center gap-2 text-[11px] ody-text-muted cursor-pointer select-none">
              <input
                type="checkbox"
                checked={scanBothPorts}
                onChange={(e) => setScanBothPorts(e.target.checked)}
                className="rounded border-slate-400"
              />
              <span>Scan both Docker ports (7011 &amp; 7000) plus LAN HTTPS proxies</span>
            </label>

            {scanProgress.running && scanProgress.total > 0 && (
              <div className="w-full h-1.5 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                <div
                  className="h-full bg-[var(--ody-accent)] transition-all duration-150"
                  style={{
                    width: `${Math.min(100, Math.round((scanProgress.scanned / scanProgress.total) * 100))}%`,
                  }}
                />
              </div>
            )}

            {/* Direct PC IP Diagnostic Feedback */}
            {directDiag && (
              <div
                className={`rounded-lg border p-3 text-xs space-y-2.5 ${
                  directDiag.ok && directDiag.reason !== 'cors_origin_missing'
                    ? 'border-emerald-500/40 bg-emerald-500/10'
                    : 'border-amber-500/40 bg-amber-500/10'
                }`}
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle
                    className={`w-4 h-4 shrink-0 mt-0.5 ${
                      directDiag.ok && directDiag.reason !== 'cors_origin_missing'
                        ? 'text-emerald-500'
                        : 'text-amber-500'
                    }`}
                  />
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{diagnosticReasonLabel(directDiag.reason)}</span>
                      <span className="text-[11px] ody-text-muted">·</span>
                      <span className="text-[11px] leading-snug">{directDiag.message}</span>
                    </div>
                    {directDiag.fixSteps.length > 0 && (
                      <ul className="list-disc list-inside space-y-1 text-[11px] ody-text-muted">
                        {directDiag.fixSteps.map((step) => (
                          <li key={step}>{step}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>

                {directDiag.envSnippet && (
                  <div className="rounded-md ody-surface border ody-border p-2.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-medium ody-text-muted">
                        PC Odysseus <span className="font-mono">.env</span> (pinned to this app)
                      </span>
                      <button
                        type="button"
                        onClick={() => void copyCommand(directDiag.envSnippet!)}
                        className="inline-flex items-center gap-1 font-semibold ody-accent-text hover:underline whitespace-nowrap"
                      >
                        {copiedCmd === directDiag.envSnippet ? (
                          <>
                            <Check className="w-3 h-3" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            Copy .env
                          </>
                        )}
                      </button>
                    </div>
                    <pre className="font-mono text-[11px] leading-relaxed overflow-x-auto text-[var(--ody-fg)]">
                      {directDiag.envSnippet}
                    </pre>
                  </div>
                )}

                {directDiag.endpoint && (
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => handleUseDiscovered(directDiag.endpoint!, false)}
                      className="px-3 py-1.5 text-xs font-medium rounded-md ody-surface border ody-border whitespace-nowrap"
                    >
                      Fill Form
                    </button>
                    <button
                      type="button"
                      onClick={() => handleUseDiscovered(directDiag.endpoint!, true)}
                      className="px-3 py-1.5 text-xs font-semibold rounded-md ody-accent-bg whitespace-nowrap"
                    >
                      Connect Now
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Discovered Endpoints List */}
            {discovered.length > 0 ? (
              <div className="space-y-1.5">
                {discovered.map((ep) => (
                  <div
                    key={ep.url}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3 py-2.5 rounded-lg ody-surface border ody-border text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold truncate">{ep.label}</span>
                        <span
                          className={`text-[11px] font-medium whitespace-nowrap ${
                            ep.status === 'verified' || ep.status === 'open_lan'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : ep.status === 'auth_required'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'ody-text-muted'
                          }`}
                        >
                          {ep.status === 'verified'
                            ? 'Verified'
                            : ep.status === 'open_lan'
                              ? 'Open LAN'
                              : ep.status === 'auth_required'
                                ? 'Auth Required'
                                : 'CORS Blocked'}
                        </span>
                        <span className="font-mono text-[11px] ody-text-muted tabular-nums">
                          {ep.latencyMs} ms
                        </span>
                      </div>
                      <div className="font-mono text-[11px] ody-text-muted truncate mt-0.5">
                        {ep.url} · {ep.detail}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleUseDiscovered(ep, false)}
                        className="px-2.5 py-1.5 text-xs font-medium rounded-md ody-surface-muted border ody-border hover:brightness-95 whitespace-nowrap"
                      >
                        Fill Form
                      </button>
                      <button
                        type="button"
                        onClick={() => handleUseDiscovered(ep, true)}
                        className="px-2.5 py-1.5 text-xs font-semibold rounded-md ody-accent-bg whitespace-nowrap"
                      >
                        Connect
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : !scanProgress.running && !directDiag ? (
              <div className="rounded-lg ody-surface border ody-border p-3 text-[11px] space-y-2">
                {scanProgress.mixedContentLikelyBlocked ? (
                  <>
                    <div className="font-semibold text-amber-600 dark:text-amber-400">
                      Browser blocked plain HTTP LAN scanning (HTTPS Mixed Content)
                    </div>
                    <p className="ody-text-muted leading-relaxed">
                      This app runs over <span className="font-mono">https://</span>, so browsers
                      block plain <span className="font-mono">http://192.168.x.x</span> fetches by
                      default. Use a 1-command <strong className="text-[var(--ody-fg)]">LAN HTTPS proxy</strong>{' '}
                      (Tailscale Serve / Caddy) with Direct Browser, or allow{' '}
                      <strong className="text-[var(--ody-fg)]">Insecure content</strong> in Chrome
                      Site Settings for direct HTTP LAN:
                    </p>
                    <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded ody-surface-muted border ody-border">
                      <code className="font-mono text-[11px] truncate">{tailscaleServeCmd}</code>
                      <button
                        type="button"
                        onClick={() => void copyCommand(tailscaleServeCmd)}
                        className="text-[11px] font-medium ody-accent-text whitespace-nowrap"
                      >
                        {copiedCmd === tailscaleServeCmd ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  </>
                ) : (
                  <p className="ody-text-muted leading-relaxed">
                    No Odysseus endpoints responded automatically on ports 7011 or 7000. Enter your
                    PC IP or LAN HTTPS URL above and tap{' '}
                    <strong className="text-[var(--ody-fg)]">Test PC IP</strong> to diagnose{' '}
                    <span className="font-mono">APP_BIND=127.0.0.1</span>,{' '}
                    <span className="font-mono">ALLOWED_ORIGINS</span>, or mixed-content blocks.
                  </p>
                )}
              </div>
            ) : null}
          </div>

          {/* Saved Profiles Strip */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-medium ody-text-muted">Saved PC Profiles</label>
              <button
                type="button"
                onClick={handleAddProfile}
                className="inline-flex items-center gap-1 text-xs font-medium ody-accent-text hover:underline whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Profile
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {localProfiles.map((p) => {
                const isSelected = p.id === selectedId;
                return (
                  <div
                    key={p.id}
                    className={`inline-flex items-center rounded-lg border text-xs transition-colors ${
                      isSelected
                        ? 'border-[var(--ody-accent)] ody-accent-soft font-semibold'
                        : 'ody-border ody-surface-muted'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => selectProfile(p)}
                      className="px-3 py-1.5 font-medium whitespace-nowrap"
                    >
                      {p.name}
                    </button>
                    {localProfiles.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleDeleteProfile(p.id)}
                        className="pr-2 pl-1 py-1.5 opacity-60 hover:text-red-500 hover:opacity-100"
                        aria-label={`Remove ${p.name}`}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Transport Mode */}
          <div>
            <label className="block text-xs font-medium ody-text-muted mb-2">
              Connection Transport
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 p-1 rounded-lg ody-surface-muted border ody-border">
              {(
                [
                  {
                    id: 'direct',
                    title: 'Direct Browser',
                    desc: 'LAN HTTP, LAN HTTPS & localhost',
                  },
                  {
                    id: 'relay',
                    title: 'Server Relay',
                    desc: 'Public HTTPS tunnel (no CORS)',
                  },
                  {
                    id: 'sandbox',
                    title: 'Local Simulator',
                    desc: 'Offline UI preview mode',
                  },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSelectTransport(opt.id)}
                  className={`px-3 py-2 rounded-md text-left transition-colors ${
                    transport === opt.id ? 'ody-surface shadow-xs' : 'ody-text-muted'
                  }`}
                >
                  <div className="text-xs font-semibold whitespace-nowrap">{opt.title}</div>
                  <div className="text-[11px] ody-text-muted truncate mt-0.5">{opt.desc}</div>
                </button>
              ))}
            </div>
          </div>

          {transport !== 'sandbox' && (
            <>
              {transport === 'relay' && relayConfig.hasServerDefault && (
                <label className="flex items-start gap-2.5 p-3 rounded-lg ody-surface-muted border ody-border cursor-pointer">
                  <input
                    type="checkbox"
                    checked={useServerDefault}
                    onChange={(e) => setUseServerDefault(e.target.checked)}
                    className="mt-0.5 rounded border-slate-400"
                  />
                  <div className="text-xs">
                    <div className="font-medium">
                      Use server environment configuration ({relayConfig.defaultOrigin})
                    </div>
                    <div className="ody-text-muted mt-0.5">
                      {relayConfig.hasServerToken
                        ? 'Server ODYSSEUS_TOKEN is configured and stays on the backend.'
                        : 'Set ODYSSEUS_TOKEN in server Secrets or enter a session token below.'}
                    </div>
                  </div>
                </label>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="profile-name"
                    className="block text-xs font-medium ody-text-muted mb-1.5"
                  >
                    Instance Name
                  </label>
                  <input
                    id="profile-name"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Workstation PC"
                    className="w-full px-3 py-2 text-sm rounded-lg ody-surface-muted border ody-border focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="sync-cadence"
                    className="block text-xs font-medium ody-text-muted mb-1.5"
                  >
                    Auto-Sync Interval
                  </label>
                  <select
                    id="sync-cadence"
                    value={syncIntervalSec}
                    onChange={(e) => setSyncIntervalSec(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm rounded-lg ody-surface-muted border ody-border focus:outline-none"
                  >
                    <option value={0}>Manual sync only</option>
                    <option value={15}>Every 15 seconds</option>
                    <option value={30}>Every 30 seconds</option>
                    <option value={60}>Every 60 seconds</option>
                  </select>
                </div>
              </div>

              {!(transport === 'relay' && useServerDefault) && (
                <div>
                  <label
                    htmlFor="instance-url"
                    className="block text-xs font-medium ody-text-muted mb-1.5"
                  >
                    Odysseus Base URL
                  </label>
                  <input
                    id="instance-url"
                    type="text"
                    required
                    value={baseUrl}
                    onChange={(e) => setBaseUrl(e.target.value)}
                    placeholder={
                      transport === 'relay'
                        ? 'https://your-pc.tailnet.ts.net'
                        : 'http://192.168.1.42:7011 or https://odysseus.local'
                    }
                    className="w-full px-3 py-2 font-mono text-sm rounded-lg ody-surface-muted border ody-border focus:outline-none"
                  />
                  {privateUrlWarning && (
                    <p className="mt-1.5 text-xs text-amber-600 dark:text-amber-400">
                      Private or plain HTTP addresses cannot be reached by Server Relay. Switch to{' '}
                      <button
                        type="button"
                        onClick={() => handleSelectTransport('direct')}
                        className="underline font-medium"
                      >
                        Direct Browser
                      </button>{' '}
                      or use a public HTTPS tunnel (Tailscale Funnel / Cloudflare Tunnel).
                    </p>
                  )}
                </div>
              )}

              {/* Dual Authentication Mode: ody_ Token | Admin Login | Open LAN */}
              <div className="rounded-xl ody-surface-muted border ody-border p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold">
                    <KeyRound className="w-3.5 h-3.5 ody-accent-text shrink-0" />
                    <span>Odysseus Authentication</span>
                  </div>
                  <span className="text-[11px] ody-text-muted">Memory-only credentials</span>
                </div>

                <div
                  className={`grid gap-1.5 p-1 rounded-lg ody-surface border ody-border ${
                    authOptions.length === 3 ? 'grid-cols-3' : 'grid-cols-2'
                  }`}
                >
                  {authOptions.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setAuthMode(opt.id);
                        setLanLoginFeedback(null);
                      }}
                      className={`px-2.5 py-2 rounded-md text-left transition-colors ${
                        authMode === opt.id
                          ? 'ody-surface-muted font-semibold border ody-border'
                          : 'ody-text-muted'
                      }`}
                    >
                      <div className="text-xs whitespace-nowrap truncate">{opt.label}</div>
                      <div className="text-[10px] ody-text-muted truncate">{opt.desc}</div>
                    </button>
                  ))}
                </div>

                {authMode === 'token' && (
                  <div className="space-y-1.5">
                    <label
                      htmlFor="bearer-token"
                      className="block text-[11px] font-medium ody-text-muted"
                    >
                      Odysseus API Bearer Token
                    </label>
                    <input
                      id="bearer-token"
                      type="password"
                      autoComplete="off"
                      value={sessionToken}
                      onChange={(e) => setSessionToken(e.target.value)}
                      placeholder="ody_xxxxxxxxxxxxxxxxxxxxxxxx"
                      className="w-full px-3 py-2 font-mono text-sm rounded-lg ody-surface border ody-border focus:outline-none"
                    />
                    <div className="flex items-start gap-1.5 text-[11px] ody-text-muted">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                      <span>
                        Held strictly in page memory — never written to localStorage or cloud sync.
                        Admin-only routes (<span className="font-mono">/api/mcp/servers</span>,{' '}
                        <span className="font-mono">/api/tokens</span>) may require Admin Login.
                      </span>
                    </div>
                  </div>
                )}

                {authMode === 'cookie' && transport === 'direct' && (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label
                          htmlFor="lan-admin-user"
                          className="block text-[11px] font-medium ody-text-muted mb-1"
                        >
                          Admin Username
                        </label>
                        <input
                          id="lan-admin-user"
                          type="text"
                          autoComplete="username"
                          value={lanUsername}
                          onChange={(e) => setLanUsername(e.target.value)}
                          placeholder="admin"
                          className="w-full px-3 py-2 font-mono text-xs rounded-lg ody-surface border ody-border focus:outline-none"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="lan-admin-password"
                          className="block text-[11px] font-medium ody-text-muted mb-1"
                        >
                          Admin Password
                        </label>
                        <input
                          id="lan-admin-password"
                          type="password"
                          autoComplete="current-password"
                          value={lanPassword}
                          onChange={(e) => setLanPassword(e.target.value)}
                          placeholder="From data/.initial_admin_password"
                          className="w-full px-3 py-2 font-mono text-xs rounded-lg ody-surface border ody-border focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <button
                        type="button"
                        disabled={signingInLan || !baseUrl.trim() || !lanPassword}
                        onClick={() => void handleLanAdminLogin()}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold rounded-lg ody-accent-bg whitespace-nowrap disabled:opacity-50"
                      >
                        <LogIn className="w-3.5 h-3.5" />
                        {signingInLan ? 'Signing In…' : 'Sign In to LAN PC'}
                      </button>
                      <span className="text-[11px] ody-text-muted">
                        Sent directly to <span className="font-mono">/api/auth/login</span> &amp;
                        wiped immediately.
                      </span>
                    </div>

                    {lanLoginFeedback && (
                      <p
                        className={`text-[11px] font-medium leading-relaxed ${
                          lanLoginFeedback.ok
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {lanLoginFeedback.text}
                      </p>
                    )}
                  </div>
                )}

                {authMode === 'none' && (
                  <p className="text-[11px] ody-text-muted leading-relaxed">
                    Sends requests without a Bearer token or login cookie — intended for trusted
                    home LAN instances running with{' '}
                    <span className="font-mono text-[var(--ody-fg)]">AUTH_ENABLED=false</span>.
                  </p>
                )}
              </div>

              {/* Automatic Wi-Fi -> Cellular HTTPS Tunnel Failover */}
              {transport === 'direct' && (
                <div className="rounded-xl ody-surface-muted border ody-border p-3.5 space-y-3">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoFailover}
                      onChange={(e) => {
                        setAutoFailover(e.target.checked);
                        setTunnelDiag(null);
                      }}
                      className="mt-0.5 rounded border-slate-400"
                    />
                    <div className="text-xs">
                      <div className="font-semibold">
                        Automatic Wi-Fi to Cellular Failover (HTTPS Tunnel)
                      </div>
                      <p className="ody-text-muted mt-0.5 leading-relaxed">
                        Try direct LAN first; if your phone leaves home Wi-Fi or the browser blocks
                        mixed-content HTTP, seamlessly fail over to your HTTPS tunnel via Server
                        Relay.
                      </p>
                    </div>
                  </label>

                  {autoFailover && (
                    <div className="space-y-2 pt-1">
                      <label
                        htmlFor="fallback-tunnel-url"
                        className="block text-[11px] font-medium ody-text-muted"
                      >
                        Fallback HTTPS Tunnel URL
                      </label>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          id="fallback-tunnel-url"
                          type="url"
                          value={fallbackTunnelUrl}
                          onChange={(e) => {
                            setFallbackTunnelUrl(e.target.value);
                            setTunnelDiag(null);
                          }}
                          placeholder="https://your-pc.tailnet.ts.net"
                          className="flex-1 min-w-0 px-3 py-2 font-mono text-xs rounded-lg ody-surface border ody-border focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={testingTunnel || !fallbackTunnelUrl.trim()}
                          onClick={() => void handleTestFallbackTunnel()}
                          className="px-3.5 py-2 text-xs font-semibold rounded-lg border ody-border ody-surface hover:brightness-95 whitespace-nowrap disabled:opacity-50 min-h-[38px]"
                        >
                          {testingTunnel ? 'Testing…' : 'Test Tunnel'}
                        </button>
                      </div>

                      {invalidFallbackWarning && (
                        <p className="text-[11px] text-amber-600 dark:text-amber-400">
                          Must be a public <span className="font-mono">https://</span> URL (not a
                          private LAN IP).
                        </p>
                      )}

                      {tunnelDiag && (
                        <p
                          className={`text-[11px] font-medium ${
                            tunnelDiag.ok
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {tunnelDiag.message}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {/* Expandable PC Tunnel & LAN Setup Guide */}
          <div className="border-t ody-border pt-4">
            <button
              type="button"
              onClick={() => setShowGuide((v) => !v)}
              className="text-xs font-medium ody-accent-text hover:underline"
            >
              {showGuide
                ? 'Hide PC LAN & HTTPS Proxy Setup Guide'
                : 'Show PC LAN & HTTPS Proxy Setup Guide'}
            </button>

            {showGuide && (
              <div className="mt-3 space-y-3 text-xs ody-text-muted">
                <p className="leading-relaxed">
                  By default,{' '}
                  <span className="font-mono text-[var(--ody-fg)]">odysseus-dev/odysseus</span>{' '}
                  binds only to <span className="font-mono">127.0.0.1:7011</span> and only allows
                  localhost CORS origins. Add these lines to your PC&apos;s{' '}
                  <span className="font-mono text-[var(--ody-fg)]">.env</span> (pinned strictly to
                  this app&apos;s origin):
                </p>

                <div className="rounded-lg ody-surface-muted border ody-border p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-[var(--ody-fg)]">
                      Odysseus Docker Compose <span className="font-mono">.env</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => void copyCommand(envSnippet)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold ody-accent-text hover:underline whitespace-nowrap"
                    >
                      {copiedCmd === envSnippet ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          Copy .env
                        </>
                      )}
                    </button>
                  </div>
                  <pre className="font-mono text-[11px] leading-relaxed overflow-x-auto text-[var(--ody-fg)]">
                    {envSnippet}
                  </pre>
                </div>

                <div className="space-y-2">
                  {setupCommands.map((item) => (
                    <div
                      key={item.cmd}
                      className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg ody-surface-muted border ody-border"
                    >
                      <div className="min-w-0">
                        <div className="text-[11px] ody-text-muted">{item.label}</div>
                        <code className="block font-mono text-xs text-[var(--ody-fg)] truncate mt-0.5">
                          {item.cmd}
                        </code>
                      </div>
                      <button
                        type="button"
                        onClick={() => void copyCommand(item.cmd)}
                        className="p-1.5 rounded-md ody-text-muted hover:opacity-100 shrink-0"
                        aria-label={`Copy ${item.label}`}
                      >
                        {copiedCmd === item.cmd ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  ))}
                </div>

                <p className="text-[11px] leading-relaxed">
                  <strong className="text-[var(--ody-fg)]">Direct plain HTTP LAN in Chrome:</strong>{' '}
                  If you connect to <span className="font-mono">http://192.168.x.x:7011</span>{' '}
                  without Tailscale Serve or Caddy, open Chrome Site Settings for{' '}
                  <span className="font-mono">{appOrigin}</span> and set{' '}
                  <strong className="text-[var(--ody-fg)]">Insecure content</strong> to Allow.
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Sticky Footer — Connect button always visible on phone screens */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 sm:px-6 py-3.5 border-t ody-border ody-surface shrink-0">
          <button
            type="button"
            onClick={() => {
              stopScan();
              setLanPassword('');
              onLaunchSimulator();
              onClose();
            }}
            className="px-3.5 py-2 min-h-[38px] text-xs font-medium ody-surface-muted border ody-border hover:brightness-95 dark:hover:brightness-110 rounded-lg transition-all whitespace-nowrap"
          >
            Local Simulator
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setLanPassword('');
                onClose();
              }}
              className="px-3.5 py-2 min-h-[38px] text-xs font-medium ody-text-muted rounded-lg whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 min-h-[38px] text-xs font-semibold ody-accent-bg rounded-lg transition-colors whitespace-nowrap"
            >
              {transport === 'sandbox' ? 'Start Simulator' : 'Connect'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
