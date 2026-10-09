/**
 * The launcher's transport token, as the browser sees it.
 *
 * The API requires it on every request and on the WebSocket upgrade, which is what
 * stops any page that merely knows the port from driving the server (see
 * `apps/server/src/services/transportSecurity.ts`).
 *
 * Two ways in, and both are needed:
 * - **Build/dev time** — `VITE_LOFI_TRANSPORT_TOKEN`, which `scripts/dev.mjs` sets
 *   alongside the server's `LOFIAISTUDIO_LAUNCH_TOKEN`. It is read through
 *   `import.meta.env` rather than a Vite `define`d global on purpose: `define` does
 *   not substitute an identifier the module itself declares, so the previous
 *   `declare const __LOFI_TRANSPORT_TOKEN__` silently left the browser sending no
 *   token at all.
 * - **Runtime** — Electron's preload sets `window.__LOFI_TRANSPORT_TOKEN__`, which is
 *   the only option for a packaged window whose token is minted at launch.
 */

/** Injected by Electron's preload; see the note above. */
function runtimeToken(): string | null {
  if (typeof window === 'undefined') return null;
  const injected = (window as { __LOFI_TRANSPORT_TOKEN__?: unknown }).__LOFI_TRANSPORT_TOKEN__;
  return typeof injected === 'string' && injected ? injected : null;
}

/** Inlined by Vite from `VITE_LOFI_TRANSPORT_TOKEN`; empty when unset. */
function buildToken(): string | null {
  const value = import.meta.env.VITE_LOFI_TRANSPORT_TOKEN;
  return typeof value === 'string' && value ? value : null;
}

export function getTransportToken(): string | null {
  return runtimeToken() ?? buildToken();
}

