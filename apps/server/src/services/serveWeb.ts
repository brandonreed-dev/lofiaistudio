import express from 'express';
import { existsSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';
import { createLogger } from './logger.js';

const log = createLogger('web');

/**
 * Serves the built web app from the server, so the Studio has a single origin:
 * the Electron window (and a plain `node apps/server/dist/index.js`) loads
 * `http://127.0.0.1:<port>/`, and the existing same-origin token interceptor
 * (`apps/web/src/lib/transportFetch.ts`) keeps working with no change.
 *
 * The document and its assets are **token-exempt** — there is no token to send
 * before the page's script has run — but they still pass through the app-wide
 * `transportSecurity` Host/Origin guard (mounted in `app.ts`), exactly like the
 * `/api/files/**` media exemption. The launch token is enforced where the API is
 * mounted, not here.
 *
 * A strict Content-Security-Policy is attached to the **document** response only.
 * The production bundle has no inline scripts, so `script-src 'self'` holds, and the
 * two relaxations are deliberate:
 *   - `'wasm-unsafe-eval'` for shiki's Oniguruma WASM highlighter — that permits
 *     WebAssembly compilation, not `eval()` of JavaScript;
 *   - `'unsafe-inline'` in `style-src` for the inline *style attributes* that
 *     ReactFlow, CodeMirror and model-viewer set on their nodes.
 *
 * `connect-src 'self'` covers the app's own WebSocket: under CSP3 a `ws://` URL on the
 * document's own host and port matches `'self'`. It deliberately does **not** carry bare
 * `ws:`/`wss:`, which would permit a socket to any host and contradict the License panel's
 * "Outbound traffic: None" claim (S-9 in `docs/refactor/16-security-audit.md`).
 *
 * Resolution: `LOFIAISTUDIO_WEB_DIR` (the packaged build points this at the
 * directory it unpacked), else the monorepo layout `apps/web/dist`. A miss is
 * `null`, and the server then behaves exactly as it did before this module
 * existed — the same "optional, not broken" rule the seed bundle keeps.
 */

export const WEB_DIR_ENV = 'LOFIAISTUDIO_WEB_DIR';

export const WEB_CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "media-src 'self' blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

/** Paths the SPA fallback must never swallow. */
function isReservedPath(pathname: string): boolean {
  return pathname === '/health' || pathname === '/ws' || pathname.startsWith('/api');
}

/** The web build root, or `null` when there is nothing to serve. */
export function webDistDir(): string | null {
  const configured = process.env[WEB_DIR_ENV];
  if (configured === '') return null; // explicitly off (tests, operators)

  if (configured !== undefined) {
    const dir = configured.trim();
    if (!dir) return null;
    if (existsSync(join(dir, 'index.html'))) return dir;
    log.warn(`${WEB_DIR_ENV} points at ${dir}, which has no index.html; the web app will not be served.`);
    return null;
  }

  // Compiled: `apps/server/dist/services` → three hops up → `apps/web/dist`.
  // Source under tsx: `apps/server/src/services` → the same three hops. A shared
  // relative rule rather than a `findUp`, because the web build is a *sibling*
  // under `apps/`, not an ancestor of this module.
  const monorepo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'web', 'dist');
  return existsSync(join(monorepo, 'index.html')) ? monorepo : null;
}

/** Mount the built web app (if any) on `app`, last, so it never shadows `/api`. */
export function serveWeb(app: express.Express): void {
  const dist = webDistDir();
  if (!dist) return;

  // Assets first. `index: false` stops the static middleware from answering `/`
  // itself, so the fallback below always attaches the CSP header to the document.
  app.use(express.static(dist, { index: false }));

  // SPA fallback: a browser navigation to a client route (`/`, `/dashboard`,
  // `/projects/:id`) is extensionless, so it gets the document. A missing asset
  // (`.js`, `.png`, …) keeps its extension and falls through to a normal 404
  // rather than being answered with HTML — which would mask a stale build as a
  // blank page.
  app.get('*', (req, res, next) => {
    if (isReservedPath(req.path)) return next();
    if (/\.[a-zA-Z0-9]+$/.test(req.path)) return next();
    res.setHeader('Content-Security-Policy', WEB_CSP);
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(join(dist, 'index.html'));
  });
}
