import React, { useEffect, useMemo } from 'react';

type BrowserFamily = 'chrome' | 'edge' | 'firefox' | 'safari';

function detectBrowserFamily(): BrowserFamily {
  if (typeof navigator === 'undefined') return 'chrome';
  const ua = navigator.userAgent || '';
  if (/\bEdg(?:A|iOS)?\//i.test(ua)) return 'edge';
  if (/\b(?:Firefox|FxiOS)\//i.test(ua)) return 'firefox';
  if (/\bSafari\//i.test(ua) && !/\b(?:Chrome|Chromium|CriOS|OPR|OPT)\//i.test(ua)) {
    return 'safari';
  }
  return 'chrome';
}

export function StealthNotFound() {
  const browser = useMemo(() => detectBrowserFamily(), []);
  const currentUrl = typeof window !== 'undefined' ? window.location.href : '/';
  const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';
  const currentPath =
    typeof window !== 'undefined' ? `${window.location.pathname}${window.location.search}` : '/';

  useEffect(() => {
    const previousTitle = document.title;
    document.title =
      browser === 'firefox' ? '404 Not Found' : browser === 'safari' ? '404 Not Found' : currentHost || '404 Not Found';
    return () => {
      document.title = previousTitle;
    };
  }, [browser, currentHost]);

  const handleReload = () => {
    window.location.reload();
  };

  if (browser === 'firefox') {
    return (
      <div className="min-h-screen bg-[#f9f9fb] dark:bg-[#1c1b22] text-[#15141a] dark:text-[#fbfbfe] flex items-center justify-center px-6 py-16 font-sans">
        <div className="w-full max-w-[540px] space-y-5">
          <div className="flex items-start gap-4">
            <svg
              width="36"
              height="36"
              viewBox="0 0 24 24"
              fill="none"
              className="shrink-0 mt-0.5 text-[#5b5b66] dark:text-[#cfcfd8]"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeWidth="1.5" />
              <path
                d="M12 7.5v5.5M12 16.25h.01"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            </svg>
            <div className="space-y-2">
              <h1 className="text-[28px] font-light tracking-tight leading-snug">
                404 — File not found
              </h1>
              <p className="text-[14px] text-[#5b5b66] dark:text-[#cfcfd8] leading-relaxed">
                Firefox can’t find the resource at{' '}
                <span className="font-mono break-all">{currentUrl}</span>.
              </p>
            </div>
          </div>

          <ul className="pl-[52px] list-disc space-y-1.5 text-[13.5px] text-[#5b5b66] dark:text-[#b1b1b3]">
            <li>Check the address for typing errors such as capitalization or missing characters.</li>
            <li>Check to see if the page has been moved, renamed, or deleted.</li>
          </ul>

          <div className="pl-[52px] pt-2">
            <button
              type="button"
              onClick={handleReload}
              className="px-4 py-2 rounded text-[13px] font-semibold bg-[#0060df] hover:bg-[#0250bb] text-white dark:bg-[#00ddff] dark:hover:bg-[#80ebff] dark:text-[#15141a] transition-colors"
            >
              Try Again
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (browser === 'safari') {
    return (
      <div className="min-h-screen bg-[#f5f5f7] dark:bg-[#1d1d1f] text-[#1d1d1f] dark:text-[#f5f5f7] flex items-center justify-center px-6 py-16">
        <div className="w-full max-w-[460px] text-center space-y-3">
          <h1 className="text-[22px] font-semibold tracking-tight text-[#424245] dark:text-[#e5e5ea]">
            404 Not Found
          </h1>
          <p className="text-[14px] text-[#86868b] leading-relaxed">
            Safari cannot find the requested resource{' '}
            <span className="font-mono break-all">{currentPath}</span> on this server.
          </p>
        </div>
      </div>
    );
  }

  if (browser === 'edge') {
    return (
      <div className="min-h-screen bg-[#f7f7f7] dark:bg-[#202020] text-[#262626] dark:text-[#e8e8e8] flex items-center justify-center px-6 py-16">
        <div className="w-full max-w-[540px] space-y-5">
          <svg
            width="44"
            height="44"
            viewBox="0 0 48 48"
            fill="none"
            className="text-[#666666] dark:text-[#a6a6a6]"
            aria-hidden="true"
          >
            <path
              d="M12 6h16l10 10v26H12V6Z"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinejoin="round"
            />
            <path d="M28 6v10h10" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" />
            <path
              d="M19 25l10 10M29 25L19 35"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          </svg>

          <div className="space-y-2">
            <h1 className="text-[22px] font-semibold tracking-tight">
              This {currentHost || 'site'} page can’t be found
            </h1>
            <p className="text-[14px] text-[#595959] dark:text-[#b3b3b3] leading-relaxed">
              No webpage was found for the web address:{' '}
              <span className="font-semibold break-all">{currentUrl}</span>
            </p>
            <p className="text-[12px] tracking-wide text-[#767676] dark:text-[#999999] pt-1">
              HTTP ERROR 404
            </p>
          </div>

          <div className="pt-2">
            <button
              type="button"
              onClick={handleReload}
              className="px-4 py-1.5 rounded-[4px] text-[13px] font-medium bg-[#0078d4] hover:bg-[#106ebe] text-white transition-colors"
            >
              Refresh
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Default: Chrome / Chromium / Android Chrome HTTP ERROR 404 page
  return (
    <div className="min-h-screen bg-white dark:bg-[#202124] text-[#202124] dark:text-[#e8eaed] flex items-center justify-center px-6 py-16">
      <div className="w-full max-w-[560px] space-y-6">
        <svg
          width="48"
          height="48"
          viewBox="0 0 48 48"
          fill="none"
          className="text-[#5f6368] dark:text-[#9aa0a6]"
          aria-hidden="true"
        >
          <path
            d="M10 6h18l10 10v26H10V6Z"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinejoin="miter"
          />
          <path d="M28 6v10h10" stroke="currentColor" strokeWidth="2.5" />
          <rect x="17" y="21" width="3" height="3" fill="currentColor" />
          <rect x="28" y="21" width="3" height="3" fill="currentColor" />
          <path
            d="M18 33c1.8-2.4 4-3.5 6-3.5s4.2 1.1 6 3.5"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="square"
          />
        </svg>

        <div className="space-y-2.5">
          <h1 className="text-[22px] font-medium tracking-tight leading-snug">
            This {currentHost || 'site'} page can’t be found
          </h1>
          <p className="text-[14px] text-[#5f6368] dark:text-[#9aa0a6] leading-relaxed">
            No webpage was found for the web address:{' '}
            <strong className="font-semibold text-[#202124] dark:text-[#bdc1c6] break-all">
              {currentUrl}
            </strong>
          </p>
          <p className="text-[12px] tracking-wider text-[#5f6368] dark:text-[#9aa0a6] pt-1">
            HTTP ERROR 404
          </p>
        </div>

        <div className="pt-3">
          <button
            type="button"
            onClick={handleReload}
            className="px-4 py-2 rounded-[4px] text-[13px] font-medium bg-[#1a73e8] hover:bg-[#1765cc] text-white dark:bg-[#8ab4f8] dark:hover:bg-[#aecbfa] dark:text-[#202124] transition-colors"
          >
            Reload
          </button>
        </div>
      </div>
    </div>
  );
}
