import { join, resolve } from 'node:path';

/** The port the server binds when `PORT` is unset (matches `apps/server/src/config.ts`). */
export const DEFAULT_PORT = 3001;

/**
 * The port to launch the server on. A `PORT` that is not a valid integer in
 * 1..65535 falls back to the default rather than producing a bind error that
 * names nothing actionable.
 */
export function portFrom(env: NodeJS.ProcessEnv, fallback: number = DEFAULT_PORT): number {
  const raw = env.PORT?.trim();
  if (!raw) return fallback;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 && parsed < 65536 ? parsed : fallback;
}

/**
 * The server's compiled entry point.
 *
 * - **Packaged** (`resourcesPath` set): `<resources>/server/dist/index.js` — the
 *   layout electron-builder unpacks into.
 * - **Dev** (monorepo): `apps/desktop/{src,dist}` → two hops up → `apps`, then
 *   `server/dist/index.js`. Both the source and compiled directories are two
 *   levels below `apps`, so one rule serves both.
 */
export function serverEntry(moduleDir: string, resourcesPath?: string): string {
  if (resourcesPath) return join(resourcesPath, 'server', 'dist', 'index.js');
  return resolve(moduleDir, '..', '..', 'server', 'dist', 'index.js');
}

/**
 * The packaged web build, if one is laid out beside the server. Returned so the
 * launcher can set `LOFIAISTUDIO_WEB_DIR` — the server's own walk-up resolution
 * cannot reach a sibling directory in the packaged layout.
 */
export function webDir(resourcesPath?: string): string | undefined {
  return resourcesPath ? join(resourcesPath, 'web', 'dist') : undefined;
}

/**
 * The packaged default-content bundle, if present. Same reasoning as `webDir`:
 * `defaults/` sits beside `server/` under resources, not above it.
 */
export function bundleDir(resourcesPath?: string): string | undefined {
  return resourcesPath ? join(resourcesPath, 'defaults') : undefined;
}

/**
 * The packaged licence, if present (E-6).
 *
 * `LICENSE` ships at `<resources>/LICENSE` — beside `server/`, not above it — so the
 * server's walk-up cannot find it and the License panel would report no holder and no
 * version in a packaged install. Same shape as `webDir`/`bundleDir`: the launcher passes
 * the path and the server reads it.
 */
export function licenseFile(resourcesPath?: string): string | undefined {
  return resourcesPath ? join(resourcesPath, 'LICENSE') : undefined;
}
