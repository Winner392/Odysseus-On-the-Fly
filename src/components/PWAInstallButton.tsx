import React, { useState } from 'react';
import { Check, Copy, Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  /** Show a guided install button even before beforeinstallprompt fires (useful in sidebar/settings) */
  allowManualGuide?: boolean;
  compact?: boolean;
}

export function PWAInstallButton({
  allowManualGuide = false,
  compact = false,
}: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  // Suppress automatically once already running as a standalone installed app
  if (isInstalled) {
    return null;
  }

  const handlePrimaryClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  // In header/compact mode, render when natively installable, on iOS, or when manual guide is enabled
  if (!isInstallable && !isIOS && !allowManualGuide) {
    return null;
  }

  const currentUrl = typeof window !== 'undefined' ? window.location.origin : '';

  const copyAppUrl = async () => {
    try {
      await navigator.clipboard.writeText(currentUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handlePrimaryClick()}
        className={
          compact
            ? 'inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium ody-surface-muted border ody-border rounded-lg hover:brightness-95 dark:hover:brightness-110 transition-all whitespace-nowrap shrink-0'
            : 'w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold ody-surface-muted border ody-border rounded-lg hover:brightness-95 dark:hover:brightness-110 transition-all whitespace-nowrap'
        }
        title="Install Odysseus On-the-Fly as a standalone phone app"
      >
        <Download className="w-3.5 h-3.5 ody-accent-text shrink-0" />
        <span>{isInstallable ? 'Install App' : isIOS ? 'Install on iOS' : 'Install on Phone'}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-guide-title"
        >
          <div className="w-full max-w-md rounded-xl ody-surface border ody-border shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b ody-border flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <Smartphone className="w-4 h-4 ody-accent-text shrink-0" />
                <h3 id="pwa-install-guide-title" className="font-display text-sm font-bold truncate">
                  Install Odysseus On-the-Fly on Your Phone
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="p-1.5 rounded-md ody-text-muted hover:opacity-100"
                aria-label="Close install guide"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <p className="ody-text-muted leading-relaxed">
                Install this Progressive Web App directly to your home screen for full-screen
                standalone launch, offline shell caching, and native Android permission prompts.
              </p>

              {isIOS ? (
                <div className="rounded-lg ody-surface-muted border ody-border p-3.5 space-y-2">
                  <div className="font-semibold flex items-center gap-1.5">
                    <Share className="w-3.5 h-3.5 ody-accent-text" />
                    iPhone / iPad (Safari)
                  </div>
                  <ol className="list-decimal list-inside space-y-1 ody-text-muted">
                    <li>Open this app URL in Safari.</li>
                    <li>
                      Tap the <strong className="text-[var(--ody-fg)]">Share</strong> button in the
                      bottom toolbar.
                    </li>
                    <li>
                      Scroll down and tap{' '}
                      <strong className="text-[var(--ody-fg)]">Add to Home Screen</strong>.
                    </li>
                  </ol>
                </div>
              ) : (
                <div className="rounded-lg ody-surface-muted border ody-border p-3.5 space-y-2">
                  <div className="font-semibold">
                    {isAndroid ? 'Android (Chrome / Edge)' : 'Android & Mobile Chrome'}
                  </div>
                  <ol className="list-decimal list-inside space-y-1 ody-text-muted">
                    <li>Open the app directly in Chrome on your Android phone (not an embedded preview).</li>
                    <li>
                      Tap <strong className="text-[var(--ody-fg)]">Install App</strong> in the top
                      bar, or open the browser menu (<strong className="text-[var(--ody-fg)]">⋮</strong>)
                      and choose{' '}
                      <strong className="text-[var(--ody-fg)]">Install app</strong> /{' '}
                      <strong className="text-[var(--ody-fg)]">Add to Home screen</strong>.
                    </li>
                    <li>
                      Launch <strong className="text-[var(--ody-fg)]">Odysseus</strong> from your
                      app drawer as a self-contained app.
                    </li>
                  </ol>
                </div>
              )}

              {currentUrl && (
                <div className="rounded-lg ody-surface-muted border ody-border p-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] ody-text-muted">Standalone App URL</div>
                    <div className="font-mono text-xs truncate mt-0.5">{currentUrl}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void copyAppUrl()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md ody-surface border ody-border text-[11px] font-medium whitespace-nowrap shrink-0"
                  >
                    {copiedUrl ? (
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedUrl ? 'Copied' : 'Copy'}
                  </button>
                </div>
              )}
            </div>

            <div className="px-5 py-3 border-t ody-border flex justify-end">
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="px-4 py-2 text-xs font-semibold ody-accent-bg rounded-lg whitespace-nowrap"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
