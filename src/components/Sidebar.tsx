import React from 'react';
import {
  Activity,
  Bot,
  CalendarClock,
  Cpu,
  FileText,
  Layers,
  Lock,
  LogOut,
  SlidersHorizontal,
  Smartphone,
  X,
} from 'lucide-react';
import { ActiveRouteMode, InstanceProfile, NavSection } from '../types/odysseus';
import { formatHostLabel, formatRelativeTime } from '../utils/format';
import { PWAInstallButton } from './PWAInstallButton';

interface SidebarProps {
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
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onOpenConnect: () => void;
  ownerEmail?: string;
  onSignOut?: () => void;
}

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Overview', icon: Activity },
  { id: 'chat', label: 'Chat & Agents', icon: Bot },
  { id: 'tasks', label: 'Tasks & Scheduler', icon: CalendarClock },
  { id: 'models', label: 'Models & Cookbook', icon: Cpu },
  { id: 'skills', label: 'Skills & Memory', icon: Layers },
  { id: 'documents', label: 'Documents & Notes', icon: FileText },
  { id: 'bridge', label: 'Phone Bridge', icon: Smartphone },
  { id: 'config', label: 'Config & Appearance', icon: SlidersHorizontal },
];

export function Sidebar({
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
  mobileOpen,
  onCloseMobile,
  onOpenConnect,
  ownerEmail,
  onSignOut,
}: SidebarProps) {
  const getCount = (id: NavSection): number | null => {
    if (id === 'chat') return counts.sessions || null;
    if (id === 'tasks') return counts.tasks || null;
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
        ? 'Local Simulator'
        : connectionState === 'syncing'
          ? 'Syncing'
          : connectionState === 'error'
            ? 'Unreachable'
            : 'Disconnected';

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

  const content = (
    <div className="flex h-full flex-col ody-surface border-r ody-border">
      {/* Brand header */}
      <div className="flex h-14 items-center justify-between px-5 border-b ody-border shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <svg
            width="22"
            height="22"
            viewBox="0 0 32 32"
            fill="none"
            className="ody-accent-text shrink-0"
            aria-hidden="true"
          >
            <path d="M16 4L16 22L6 22Z" fill="currentColor" />
            <path d="M16 8L16 22L24 22Z" fill="currentColor" opacity="0.6" />
            <path
              d="M4 24Q10 20 16 24Q22 28 28 24"
              stroke="currentColor"
              strokeWidth="2.5"
              fill="none"
              strokeLinecap="round"
            />
          </svg>
          <span className="font-display text-[15px] font-bold tracking-tight whitespace-nowrap truncate">
            Odysseus On-the-Fly
          </span>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          className="lg:hidden p-1.5 rounded-md ody-text-muted hover:opacity-100 focus-visible:outline-2"
          aria-label="Close navigation"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Primary navigation */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1" aria-label="Workspace">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          const badgeCount = getCount(item.id);
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectSection(item.id);
                onCloseMobile();
              }}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-[13.5px] font-medium transition-colors duration-150 focus-visible:outline-2 ${
                active
                  ? 'ody-surface-muted font-semibold'
                  : 'ody-text-muted hover:bg-black/[0.04] dark:hover:bg-white/[0.05]'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'ody-accent-text' : 'opacity-70'}`} />
                <span className="truncate whitespace-nowrap">{item.label}</span>
              </span>
              {badgeCount !== null ? (
                <span className="font-mono text-[11px] tabular-nums opacity-65 shrink-0">
                  {badgeCount}
                </span>
              ) : item.id === 'bridge' && bridgeLive && !killswitchActive ? (
                <span className="text-[10px] font-medium text-emerald-600 dark:text-emerald-400 shrink-0">
                  Live
                </span>
              ) : null}
            </button>
          );
        })}
      </nav>

      {/* Instance connection summary footer */}
      <div className="p-4 border-t ody-border shrink-0 space-y-2.5">
        <PWAInstallButton allowManualGuide />
        <button
          type="button"
          onClick={onOpenConnect}
          className="w-full text-left rounded-lg p-3 ody-surface-muted border ody-border hover:brightness-95 dark:hover:brightness-110 transition-all focus-visible:outline-2"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold truncate">{activeProfile.name}</span>
            <span className={`text-[11px] font-medium whitespace-nowrap shrink-0 ${stateColor}`}>
              {stateLabel}
            </span>
          </div>
          <div className="mt-1 font-mono text-[11px] ody-text-muted truncate">
            {activeProfile.transport === 'sandbox'
              ? 'in-browser simulator'
              : activeProfile.useServerDefault
                ? 'server .env instance'
                : formatHostLabel(activeProfile.baseUrl)}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] ody-text-muted tabular-nums">
            <span
              className={
                activeRoute === 'tunnel_failover'
                  ? 'ody-accent-text font-medium'
                  : undefined
              }
            >
              {activeRoute === 'tunnel_failover'
                ? 'HTTPS Tunnel Failover'
                : activeRoute === 'relay'
                  ? 'Server Relay'
                  : activeRoute === 'sandbox'
                    ? 'Simulator'
                    : activeRoute === 'direct_https'
                      ? 'Direct LAN (HTTPS)'
                      : 'Direct LAN (HTTP)'}
            </span>
            <span aria-hidden="true">·</span>
            <span>Synced {formatRelativeTime(lastSyncedAt)}</span>
            {queuedCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-600 dark:text-amber-400 font-medium">
                  {queuedCount} queued
                </span>
              </>
            )}
          </div>
        </button>
        {ownerEmail && (
          <div className="flex items-center justify-between gap-2 pt-1 px-0.5 text-[11px] ody-text-muted">
            <span className="flex items-center gap-1.5 min-w-0 truncate" title={ownerEmail}>
              <Lock className="w-3 h-3 shrink-0 opacity-75" />
              <span className="truncate font-mono">{ownerEmail}</span>
            </span>
            {onSignOut && (
              <button
                type="button"
                onClick={onSignOut}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md hover:bg-black/5 dark:hover:bg-white/10 font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2"
                title="Sign out and lock workspace"
              >
                <LogOut className="w-3 h-3" />
                Sign out
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block w-64 shrink-0 h-screen sticky top-0">{content}</aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/55 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-72 max-w-[85vw] h-full">{content}</aside>
        </div>
      )}
    </>
  );
}
