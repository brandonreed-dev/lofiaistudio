import { dirname, join } from 'path';
import { existsSync } from 'fs';
import { findUp } from './licenseInfo.js';
import { createLogger } from './logger.js';

const log = createLogger('bundle');

/**
 * Where the shipped default content lives.
 *
 * The bundle is a **directory of content** — `skills/*.skill.json`, `workflows/*.workflow.json`
 * and, optionally, `models/<modality>/…` — resolved once at boot. It is deliberately not code:
 * adding a default skill is adding a file, and a reviewer reads the diff as content.
 *
 * Three ways to answer, in order:
 *
 * 1. **`LOFIAISTUDIO_BUNDLE_DIR` set to a value** — that directory, provided it holds the marker
 *    file. A directory without one is a misconfiguration rather than a bundle, so it is refused
 *    with a log line and the boot continues with no defaults (a bad path must never stop the
 *    server).
 * 2. **`LOFIAISTUDIO_BUNDLE_DIR` set to an empty string** — *explicitly off*. This is the flag the
 *    test suite sets: without it every server test that boots the app would inherit the real
 *    content and its seed assertions would drift with the files. An empty value must therefore be
 *    distinguishable from an absent one, which is why the check is `=== ''` rather than `!value`.
 * 3. **Unset** — walk up for `defaults/bundle.json`, so a checkout of this repository finds its own
 *    bundle from `apps/server/src` (dev) or `apps/server/dist` (built) alike.
 *
 * `null` means "there is no bundle", which is the ordinary case for a packaged install and the
 * behaviour every consumer must handle as "today's defaults, unchanged".
 */
export const BUNDLE_DIR_ENV = 'LOFIAISTUDIO_BUNDLE_DIR';

/** The file that makes a directory a bundle. Content is never read from a directory without it. */
export const BUNDLE_MARKER = 'bundle.json';

/** Where the marker sits relative to the repository root. */
const BUNDLE_RELATIVE_MARKER = join('defaults', BUNDLE_MARKER);

/** True when the operator (or the test runner) switched bundling off on purpose. */
export function isBundleDisabled(): boolean {
  return process.env[BUNDLE_DIR_ENV] === '';
}

/**
 * The bundle root, or `null` when there is none.
 *
 * Resolution is lazy (a function, not a constant) for the same reason `paths.ts` is: a caller that
 * sets the env var after import — a test, the dev launcher — still resolves correctly.
 */
export function bundleDir(): string | null {
  const configured = process.env[BUNDLE_DIR_ENV];
  if (configured === '') return null;

  if (configured !== undefined) {
    const dir = configured.trim();
    if (!dir) return null;
    if (existsSync(join(dir, BUNDLE_MARKER))) return dir;
    log.warn(`${BUNDLE_DIR_ENV} points at ${dir}, which has no ${BUNDLE_MARKER}; no defaults will load.`);
    return null;
  }

  const marker = findUp(BUNDLE_RELATIVE_MARKER);
  return marker ? dirname(marker) : null;
}

/** A sub-directory of the bundle (`skills`, `workflows`, `models`), or `null` when there is none. */
export function bundleSubdir(name: string): string | null {
  const dir = bundleDir();
  return dir ? join(dir, name) : null;
}

/** `<bundle>/bundle.json`, or `null` when there is no bundle. */
export function bundleMarkerPath(): string | null {
  const dir = bundleDir();
  return dir ? join(dir, BUNDLE_MARKER) : null;
}
