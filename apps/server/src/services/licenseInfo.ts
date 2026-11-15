import { existsSync, readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { PROJECT_INFO, type LicenseFacts } from '@lofiaistudio/shared';
import { createLogger } from './logger.js';

const log = createLogger('license');

/**
 * The licence facts the panel cannot read for itself.
 *
 * The manifest and the `LICENSE` file at the repository root are the source of truth, and
 * only the server can reach them — which is why this is a read, not a setting
 * (`StoragePathsInfo` is the same shape of decision). Two consequences shape everything
 * below:
 *
 * - **A miss is `null`, never a guess.** The Studio is a monorepo (`apps/server` runs while
 *   the root holds `LICENSE`), and a packaged install may ship neither file. When a file
 *   cannot be read the panel says so instead of rendering text nobody read — the same rule
 *   the Models panel applies to an unreported size.
 * - **The file's text is served, not copied.** ~1 KB of MIT text duplicated into the web
 *   bundle is a second copy of a document that changes independently, which is the drift
 *   `docs/panel-refactor-pattern.md` keeps refusing.
 */

/** The file whose directory *is* the repository root, as far as this module is concerned. */
const LICENSE_FILE_NAME = 'LICENSE';

const MANIFEST_FILE_NAME = 'package.json';

/**
 * The `LICENSE` file to read, when the packaged layout places it where a walk-up cannot
 * reach it.
 *
 * The desktop build ships `LICENSE` at `<resources>/LICENSE` — beside `server/`, not above
 * it — so the walk-up from `resources/server/dist/services` never meets it (E-6). The
 * launcher points this variable at the file instead. Semantics match `LOFIAISTUDIO_WEB_DIR`:
 * unset falls through to the walk-up, an empty value means "ship no licence" (the panel then
 * says so), and a configured path that does not exist is reported as a miss rather than
 * papered over with a walk-up hit from a different install.
 */
export const LICENSE_FILE_ENV = 'LOFIAISTUDIO_LICENSE_FILE';

/**
 * How far up from a starting directory a lookup will walk.
 *
 * Compiled, this module lives at `apps/server/dist/services`, so the root is five levels
 * up; running from source under `tsx` it is `apps/server/src/services`, also five. Six
 * leaves one spare without turning the walk into a filesystem crawl.
 */
const MAX_WALK_UP = 6;

/** Where a lookup starts: the module's own directory, then the process's. */
const START_DIRS: readonly string[] = [dirname(fileURLToPath(import.meta.url)), process.cwd()];

/** Walk up from each start directory, returning the first existing `fileName`. */
export function findUp(fileName: string, starts: readonly string[] = START_DIRS): string | null {
  for (const start of starts) {
    let dir = start;
    for (let level = 0; level < MAX_WALK_UP; level += 1) {
      const candidate = join(dir, fileName);
      if (existsSync(candidate)) return candidate;
      const parent = dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  return null;
}

/** A file's text, or `null` when it is missing or unreadable. */
function readText(path: string | null): string | null {
  if (!path) return null;
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}

/** A parsed JSON object, or `null` when the file is missing, unreadable or not an object. */
function readJson(path: string | null): Record<string, unknown> | null {
  const text = readText(path);
  if (text === null) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** A non-empty string field of a parsed record, or `null`. */
function stringField(record: Record<string, unknown> | null, key: string): string | null {
  const value = record?.[key];
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/**
 * The copyright holder, read from the `LICENSE` file's own opening line.
 *
 * The file opens with a comment (`# Copyright @2026 Brandon Reed & LoFi AI Studio
 * Contributors`), so the marker, the word, the `(c)` and the year are stripped and what
 * remains is the holder. Parsing it rather than restating it in code is what stops the panel
 * from attributing the work to somebody the licence does not name.
 *
 * Pure, and exported so the rule is unit-tested rather than implied by the route.
 */
export function copyrightHolderFrom(licenseText: string | null): string | null {
  if (!licenseText) return null;

  const opening = licenseText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  if (!opening) return null;

  const holder = opening
    .replace(/^[\s#*/]+/, '')
    .replace(/[\s*/]+$/, '')
    .replace(/^copyright\b/i, '')
    .replace(/\(c\)|©/gi, '')
    .replace(/@?\b(19|20)\d{2}\b/g, '')
    .replace(/[\s,–—-]+/g, ' ')
    .trim();

  return holder.length > 0 ? holder : null;
}

/**
 * Locate the pair of files.
 *
 * The `LICENSE` is looked up first, and the manifest is taken from **beside it** — walking
 * up for `package.json` alone would find `apps/server/package.json`, which describes a
 * workspace package rather than the product. The fallback walk only runs when there is no
 * `LICENSE` to anchor on.
 *
 * `LOFIAISTUDIO_LICENSE_FILE` short-circuits both lookups. It exists because the packaged
 * desktop layout puts `LICENSE` *beside* the server rather than above it, so a walk-up from
 * `resources/server/dist/services` cannot reach it; the launcher points at the file instead.
 * When the variable is set, the manifest is read from beside that file and **not** walked
 * up for — a fallback there would pair the shipped licence with the developer's repository
 * manifest, which is a different product version.
 */
export function locateLicenseFiles(starts: readonly string[] = START_DIRS): {
  licensePath: string | null;
  manifestPath: string | null;
} {
  const configured = process.env[LICENSE_FILE_ENV];

  if (configured !== undefined) {
    const path = configured.trim();
    if (!path) return { licensePath: null, manifestPath: null }; // explicitly off

    if (!existsSync(path)) {
      log.warn(`${LICENSE_FILE_ENV} points at ${path}, which does not exist; the licence facts will be absent.`);
      return { licensePath: null, manifestPath: null };
    }

    const beside = join(dirname(path), MANIFEST_FILE_NAME);
    return { licensePath: path, manifestPath: existsSync(beside) ? beside : null };
  }

  const licensePath = findUp(LICENSE_FILE_NAME, starts);
  const besideLicense = licensePath ? join(dirname(licensePath), MANIFEST_FILE_NAME) : null;
  const manifestPath = besideLicense && existsSync(besideLicense) ? besideLicense : findUp(MANIFEST_FILE_NAME, starts);
  return { licensePath, manifestPath };
}

/**
 * Read the facts.
 *
 * Never throws: every unreadable field is `null`, and the two facts that are true of the
 * project regardless of what is on disk (`spdx`, `repositoryUrl`) come from the shared
 * `PROJECT_INFO`, where they are documented as facts rather than read from a file that may
 * not exist.
 */
export function readLicenseFacts(starts: readonly string[] = START_DIRS): LicenseFacts {
  const { licensePath, manifestPath } = locateLicenseFiles(starts);
  const manifest = readJson(manifestPath);
  const licenseText = readText(licensePath);

  return {
    spdx: stringField(manifest, 'license') ?? PROJECT_INFO.spdxLicense,
    name: stringField(manifest, 'name') ?? PROJECT_INFO.name,
    version: stringField(manifest, 'version'),
    copyrightHolder: copyrightHolderFrom(licenseText),
    repositoryUrl: PROJECT_INFO.repositoryUrl,
    homepageUrl: stringField(manifest, 'homepage'),
    licensePath,
    licenseText,
  };
}
