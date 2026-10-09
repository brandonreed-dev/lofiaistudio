/**
 * The launcher's transport token, as the browser sees it.
 *
 * The API requires it on every request and on the WebSocket upgrade, which is what
 * stops any page that merely knows the port from driving the server (see
 * `apps/server/src/services/transportSecurity.ts`).
 *
 * Two ways in, and both are needed:
 * - **Build/dev time** — `apps/web/vite.config.ts` inlines `LOFIAISTUDIO_LAUNCH_TOKEN`
 *   as `__LOFI_TRANSPORT_TOKEN__`, which is how `npm run dev` and the packaged web
 *   build get it.
 * - **Runtime** — Electron's preload can set `window.__LOFI_TRANSPORT_TOKEN__`,
 *   which is the only option once the app is a packaged window rather than a page
 *   served by the launcher.
 *
 * The constant is read behind `typeof` so a build without the define (a bare
 * jsdom test, a bundler that does not replace it) yields `null` instead of a
 * `ReferenceError`.
 */

declare const __LOFI_TRANSPORT_TOKEN__: string | undefined;

/** Injected by Electron's preload; see the note above. */
function runtimeToken(): string | null {
  if (typeof window === 'undefined') return null;
  const injected = (window as { __LOFI_TRANSPORT_TOKEN__?: unknown }).__LOFI_TRANSPORT_TOKEN__;
  return typeof injected === 'string' && injected ? injected : null;
}

export function getTransportToken(): string | null {
  return (
    runtimeToken() ??
    (typeof __LOFI_TRANSPORT_TOKEN__ === 'string' && __LOFI_TRANSPORT_TOKEN__ ? __LOFI_TRANSPORT_TOKEN__ : null)
  );
}
