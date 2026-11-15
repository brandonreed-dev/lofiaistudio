/**
 * Install the PWA shell worker.
 *
 * The Studio is a local-first app whose **server** does the work; a phone is a client, so the
 * only thing worth caching is the shell itself. Two rules follow from that and both are
 * enforced in `public/sw.js`, not here:
 *
 * - nothing under `/api` is ever stored, so no chat, mail or model data lands in a cache that
 *   outlives the request;
 * - navigations are network-first, so a new build is picked up immediately and the cache only
 *   answers when the host cannot be reached at all (which prints "host unreachable" rather
 *   than a stale screen).
 *
 * Registration is PROD-only: in dev the worker would sit between Vite's HMR socket and the
 * page, which is a known way to spend an afternoon on a phantom bug.
 */
/**
 * Whether this environment should install the shell worker.
 *
 * Pure and exported so the rule is tested rather than implied by a guard inside a side effect:
 * **production only** (in dev the worker would sit between Vite's HMR socket and the page) and
 * only where the browser has `serviceWorker` at all.
 */
export function serviceWorkerAllowed(env: { prod: boolean; hasServiceWorker: boolean }): boolean {
  return env.prod && env.hasServiceWorker;
}

export function registerServiceWorker(): void {
  if (typeof window === 'undefined') return;
  const allowed = serviceWorkerAllowed({
    prod: Boolean(import.meta.env.PROD),
    hasServiceWorker: 'serviceWorker' in navigator,
  });
  if (!allowed) return;

  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => {
      // A worker that fails to register is not an error the user can act on: the app works
      // exactly as before, it just is not installable offline.
    });
  });
}
