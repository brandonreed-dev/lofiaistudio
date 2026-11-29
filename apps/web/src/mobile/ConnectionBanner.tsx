import { useCallback, useEffect, useRef, useState } from 'react';
import { getStudioOrigin } from '@/lib/studioOrigin';
import { isStudioReachable } from './connection';

/** How often a connected shell re-checks the Studio while it is in the foreground. */
const DEFAULT_INTERVAL_MS = 15_000;

/**
 * A slim banner for the one failure the UI cannot render around: the Studio is gone.
 *
 * The shell keeps its own assets, so the app still looks alive when the computer sleeps,
 * the Wi-Fi drops or the Studio is restarted. Without this, every panel would show its own
 * stale error; the banner says the one true thing and offers a Retry. It is mounted only in
 * the connected view (the connect screen already owns the unreachable address).
 *
 * `/health` is polled only while the document is visible; `online` and a return to the
 * foreground trigger an immediate check instead of waiting for the interval.
 */
export function ConnectionBanner({ intervalMs = DEFAULT_INTERVAL_MS }: { intervalMs?: number }) {
  const origin = getStudioOrigin();
  const [offline, setOffline] = useState(false);
  const [checking, setChecking] = useState(false);
  const inFlight = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const check = useCallback(async () => {
    if (!origin || inFlight.current) return;
    inFlight.current = true;
    setChecking(true);
    const reachable = await isStudioReachable(origin);
    inFlight.current = false;
    if (!mounted.current) return;
    setOffline(!reachable);
    setChecking(false);
  }, [origin]);

  useEffect(() => {
    if (!origin) return;

    void check();
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') void check();
    }, intervalMs);

    const onOnline = () => void check();
    const onOffline = () => setOffline(true);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void check();
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [origin, intervalMs, check]);

  if (!origin || !offline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-0 top-0 z-[80] flex items-center justify-center gap-3 border-b border-[var(--amber)]/40 bg-[var(--amber)]/15 px-4 py-2 text-[12px] text-[var(--amber)] backdrop-blur"
      style={{ paddingTop: 'calc(env(safe-area-inset-top) + 0.5rem)' }}
    >
      <span className="truncate">Can’t reach your Studio at {origin}.</span>
      <button
        type="button"
        onClick={() => void check()}
        disabled={checking}
        className="shrink-0 cursor-pointer rounded border border-[var(--amber)]/50 px-2 py-0.5 font-semibold disabled:cursor-wait disabled:opacity-60"
      >
        {checking ? 'Checking…' : 'Retry'}
      </button>
    </div>
  );
}
