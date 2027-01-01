import React, { useEffect, useState } from 'react';
import {
  Activity,
  Bot,
  CalendarClock,
  ChevronRight,
  Cpu,
  FileText,
  Layers,
  LayoutGrid,
  Lock,
  LogOut,
  SlidersHorizontal,
  Smartphone,
  X,
} from 'lucide-react';
import { ActiveRouteMode, InstanceProfile, NavSection } from '../types/odysseus';
import { formatHostLabel, formatRelativeTime } from '../utils/format';
import { PWAInstallButton } from './PWAInstallButton';

interface MobileBottomNavProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  connectionState: 'disconnected' | 'connected' | 'syncing' | 'error' | 'sandbox';
  activeRoute: ActiveRouteMode;
  killswitchActive: boolean;
  bridgeLive: boolean;
  activeProfile: InstanceProfile;
  lastSyncedAt: string | null;
  queuedCount: number;
  counts: {
    sessions: number;
    tasks: number;
    models: number;
    skills: number;
    documents: number;
  };
  onOpenConnect: () => void;
  ownerEmail?: string;
  onSignOut?: () => void;
}

const PRIMARY_TABS: Array<{
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Overview', icon: Activity },
  { id: 'chat', label: 'Chat', icon: Bot },
  { id: 'tasks', label: 'Tasks', icon: CalendarClock },
  { id: 'bridge', label: 'Bridge', icon: Smartphone },
];

const MORE_ITEMS: Array<{
  id: NavSection;
  label: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'models', label: 'Models & Cookbook', subtitle: 'Free-model scanner & catalog', icon: Cpu },
  { id: 'skills', label: 'Skills & Memory', subtitle: 'Agent skills, memory & MCP', icon: Layers },
  { id: 'documents', label: 'Documents & Notes', subtitle: 'Markdown docs & quick notes', icon: FileText },
  {
    id: 'config',
    label: 'Config & Appearance',
    subtitle: 'Theme, sync, failover & API',
    icon: SlidersHorizontal,
  },
];

const MORE_SECTIONS = new Set<NavSection>(['models', 'skills', 'documents', 'config']);

function routeLabel(route: ActiveRouteMode): string {
  if (route === 'tunnel_failover') return 'HTTPS Tunnel Failover';
  if (route === 'relay') return 'Server Relay';
  if (route === 'sandbox') return 'Simulator';
  if (route === 'direct_https') return 'Direct LAN (HTTPS)';
  return 'Direct LAN (HTTP)';
}

export function MobileBottomNav({
  activeSection,
  onSelectSection,
  connectionState,
  activeRoute,
  killswitchActive,
  bridgeLive,
  activeProfile,
  lastSyncedAt,
  queuedCount,
  counts,
  onOpenConnect,
  ownerEmail,
  onSignOut,
}: MobileBottomNavProps) {
  const [moreOpen, setMoreOpen] = useState(false);

  useEffect(() => {
    if (!moreOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [moreOpen]);

  const isMoreActive = MORE_SECTIONS.has(activeSection);

  const getMoreCount = (id: NavSection): number | null => {
    if (id === 'models') return counts.models || null;
    if (id === 'skills') return counts.skills || null;
    if (id === 'documents') return counts.documents || null;
    return null;
  };

  const stateLabel = killswitchActive
    ? 'Killswitch'
    : connectionState === 'connected'
      ? 'Connected'
      : connectionState === 'sandbox'
        ? 'Simulator'
        : connectionState === 'syncing'
          ? 'Syncing'
          : connectionState === 'error'
            ? 'Unreachable'
            : 'Offline';

  const stateColor = killswitchActive
    ? 'text-red-600 dark:text-red-400'
    : connectionState === 'connected'
      ? 'text-emerald-600 dark:text-emerald-400'
      : connectionState === 'sandbox'
        ? 'ody-accent-text'
        : connectionState === 'syncing'
          ? 'text-amber-600 dark:text-amber-400'
          : connectionState === 'error'
            ? 'text-red-600 dark:text-red-400'
            : 'ody-text-muted';

  return (
    <>
      {/* Fixed Bottom Tab Bar (< lg only) */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 ody-surface border-t ody-border backdrop-blur-md"
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
      >
        <div className="grid grid-cols-5 items-stretch max-w-2xl mx-auto">
          {PRIMARY_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeSection === tab.id && !moreOpen;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  onSelectSection(tab.id);
                }}
                className={`relative flex flex-col items-center justify-center gap-1 min-h-[56px] py-2 px-1 transition-colors focus-visible:outline-2 ${
                  active ? 'ody-accent-text font-semibold' : 'ody-text-muted'
                }`}
                aria-current={active ? 'page' : undefined}
              >
                <Icon className="w-5 h-5 shrink-0" />
                <span className="text-[11px] leading-none whitespace-nowrap">
                  {tab.label}
                </span>
                {tab.id === 'bridge' && bridgeLive && !killswitchActive && (
                  <span
                    className="sr-only"
                  >
                    Bridge live
                  </span>
                )}
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setMoreOpen((v) => !v)}
            className={`flex flex-col items-center justify-center gap-1 min-h-[56px] py-2 px-1 transition-colors focus-visible:outline-2 ${
              moreOpen || isMoreActive ? 'ody-accent-text font-semibold' : 'ody-text-muted'
            }`}
            aria-expanded={moreOpen}
            aria-haspopup="dialog"
          >
            <LayoutGrid className="w-5 h-5 shrink-0" />
            <span className="text-[11px] leading-none whitespace-nowrap">More</span>
          </button>
        </div>
      </nav>

      {/* Slide-Up More Bottom Sheet */}
      {moreOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex flex-col justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="More workspace sections"
        >
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-[2px]"
            onClick={() => setMoreOpen(false)}
            aria-hidden="true"
          />

          <div
            className="relative z-10 w-full max-h-[84vh] flex flex-col rounded-t-3xl ody-surface border-t ody-border shadow-2xl overflow-hidden"
            style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 1rem)' }}
          >
            {/* Drag handle + header */}
            <div className="pt-3 pb-2 px-5 flex flex-col gap-2 border-b ody-border shrink-0">
              <div
                className="w-10 h-1.5 rounded-full bg-current opacity-20 mx-auto"
                aria-hidden="true"
              />
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-display text-sm font-bold">More Workspace</h2>
                <button
                  type="button"
                  onClick={() => setMoreOpen(false)}
                  className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-xl ody-text-muted hover:bg-black/5 dark:hover:bg-white/10"
                  aria-label="Close sheet"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
              {/* Connection Route Summary Card */}
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  onOpenConnect();
                }}
                className="w-full text-left rounded-2xl p-3.5 ody-surface-muted border ody-border flex items-center justify-between gap-3 min-h-[56px]"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-semibold truncate">{activeProfile.name}</span>
                    <span aria-hidden="true" className="ody-text-muted">·</span>
                    <span className={`font-medium whitespace-nowrap ${stateColor}`}>
                      {stateLabel}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] ody-text-muted font-mono tabular-nums">
                    <span className="truncate max-w-[180px]">
                      {activeProfile.transport === 'sandbox'
                        ? 'in-browser simulator'
                        : activeProfile.useServerDefault
                          ? 'server .env instance'
                          : formatHostLabel(activeProfile.baseUrl)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-sans">{routeLabel(activeRoute)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-sans">Synced {formatRelativeTime(lastSyncedAt)}</span>
                    {queuedCount > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-sans text-amber-600 dark:text-amber-400 font-medium">
                          {queuedCount} queued
                        </span>
                      </>
                    )}
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 ody-text-muted shrink-0" />
              </button>

              {/* Secondary Workspace Sections */}
              <div className="rounded-2xl border ody-border divide-y ody-border overflow-hidden">
                {MORE_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = activeSection === item.id;
                  const count = getMoreCount(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setMoreOpen(false);
                        onSelectSection(item.id);
                      }}
                      className={`w-full flex items-center justify-between gap-3 px-4 py-3.5 min-h-[54px] text-left transition-colors ${
                        active ? 'ody-surface-muted font-semibold' : 'hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
                      }`}
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <Icon
                          className={`w-5 h-5 shrink-0 ${
                            active ? 'ody-accent-text' : 'ody-text-muted'
                          }`}
                        />
                        <span className="min-w-0">
                          <span className="block text-sm truncate">{item.label}</span>
                          <span className="block text-[11px] font-normal ody-text-muted truncate">
                            {item.subtitle}
                          </span>
                        </span>
                      </span>
                      <span className="flex items-center gap-2 shrink-0">
                        {count !== null && (
                          <span className="font-mono text-xs ody-text-muted tabular-nums">
                            {count}
                          </span>
                        )}
                        <ChevronRight className="w-4 h-4 ody-text-muted opacity-60" />
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Install + Owner Account Footer */}
              <div className="space-y-3 pt-1">
                <PWAInstallButton allowManualGuide />

                {ownerEmail && (
                  <div className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl ody-surface-muted border ody-border text-xs">
                    <span className="flex items-center gap-2 min-w-0 ody-text-muted">
                      <Lock className="w-3.5 h-3.5 shrink-0" />
                      <span className="font-mono truncate">{ownerEmail}</span>
                    </span>
                    {onSignOut && (
                      <button
                        type="button"
                        onClick={() => {
                          setMoreOpen(false);
                          onSignOut();
                        }}
                        className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-lg border ody-border ody-surface font-medium whitespace-nowrap shrink-0"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        Sign out
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
