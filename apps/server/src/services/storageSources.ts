import { existsSync } from 'fs';
import { isAbsolute, join, relative, resolve, sep } from 'path';
import { INTERNAL_PROJECT_ID } from '@lofiaistudio/shared';
import { resolveComfyUIOutputDir } from './comfyuiPaths.js';
import { resolveUnslothStudioRoot } from './unslothPaths.js';
import { outputsDir } from './paths.js';

/**
 * The storage source table: which directories the Studio browses, and where each is.
 *
 * Two consumers now depend on this and they must agree exactly:
 *
 * - `routes/api/storage.ts`, whose listing carries a `mediaUrl` built from these roots, and
 * - `services/vectors/vectorIndexer.ts`, which walks one of them to build a vector index.
 *
 * The agreement is load-bearing twice over, because the static `/api/files/:sourceId` mount
 * is registered under the same `exists` check these roots are resolved with — so a file the
 * indexer can read is a file the mount can serve, and a source whose directory is missing is
 * reported as missing rather than as empty.
 *
 * **Studio's own outputs resolve through `paths.outputsDir()`**, not through
 * `LOFIAISTUDIO_CONFIG_DIR` alone: that was a real bug, because the mount and the output
 * archiver use `outputsDir()`, so with only `LOFIAISTUDIO_DATA_DIR` set the panel browsed one
 * directory while the mount served another (and every generated asset 404'd).
 */

export interface StorageSourceDefinition {
  id: string;
  label: string;
  /** Absolute path on disk. */
  path: string;
  exists: boolean;
  /**
   * The project the source belongs to.
   *
   * All three sources are **studio-wide** output directories — written by the built-in runtimes, by
   * ComfyUI and by Unsloth — so they are attributed to `Internal`, which is what makes the Storage
   * panel's project picker narrow them honestly instead of claiming a runtime writes per project.
   */
  projectId: string;
}

/** Human-readable labels for the Storage panel's source picker. */
export const SOURCE_LABELS: Record<string, string> = {
  lofiaistudio: 'LoFi AI Studio Outputs',
  comfyui: 'ComfyUI Outputs',
  unsloth: 'Unsloth Outputs',
};

/**
 * One browsable source: id to root directory.
 *
 * A function, not a constant, because `paths.ts` resolves lazily on purpose (so a caller
 * that sets an env var after import still resolves correctly) and because the test suites
 * point the config dir at a temp folder before importing the modules that read this.
 */
export function sourceRoots(): Record<string, string> {
  return {
    lofiaistudio: outputsDir(),
    // Resolved through the shared ComfyUI helper so the Storage panel, the workflow
    // library and the static `/files/comfyui` mount never disagree about where it lives.
    comfyui: resolveComfyUIOutputDir(),
    // Unsloth Desktop persists generated media under `<studio root>/images`, `/videos` and
    // `/audio`; the studio root is browsable as one source.
    unsloth: resolveUnslothStudioRoot(),
  };
}

/** Every source, in the order the panel renders them, with its real existence. */
export function storageSources(): StorageSourceDefinition[] {
  return Object.entries(sourceRoots()).map(([id, path]) => ({
    id,
    label: SOURCE_LABELS[id] ?? id,
    path,
    exists: existsSync(path),
    projectId: INTERNAL_PROJECT_ID,
  }));
}

/** One source, or `undefined` when the id is not a source. */
export function storageSource(id: string): StorageSourceDefinition | undefined {
  const roots = sourceRoots();
  const path = roots[id];
  if (!path) return undefined;
  return {
    id,
    label: SOURCE_LABELS[id] ?? id,
    path,
    exists: existsSync(path),
    projectId: INTERNAL_PROJECT_ID,
  };
}

/**
 * The URL a file under `sourceId` is served at.
 *
 * Each path segment is encoded, so a filename with a `#`, a space or a non-ASCII character
 * resolves to the same file the static mount looks up. `undefined` for an empty path.
 */
export function mediaUrlFor(sourceId: string, relativePath: string): string | undefined {
  const segments = relativePath.split('/').filter(Boolean).map(encodeURIComponent);
  if (segments.length === 0) return undefined;
  return `/api/files/${sourceId}/${segments.join('/')}`;
}

/**
 * True when `target` is the root itself or a descendant of it — **never a sibling**.
 *
 * The rule is `path.relative` + a `..` check rather than a string-prefix comparison,
 * because a prefix test with no separator accepts `<config>/outputs-evil` as "inside"
 * `<config>/outputs`: the two share characters, not a directory. The Code panel's
 * workspace guard (`routes/api/code.ts`) has always used this form; S-3 in
 * `docs/refactor/16-security-audit.md` is the record of this module not doing so.
 *
 * A `..`-prefixed *name* is not a traversal, so the check is against the `..` segment
 * (`rel === '..'` or `rel` starting `..<sep>`) — `..notes.txt` inside the root is a
 * perfectly ordinary file.
 */
export function isInsideRoot(root: string, target: string): boolean {
  const rel = relative(resolve(root), resolve(target));
  if (!rel) return true;
  if (isAbsolute(rel)) return false; // a different drive (Windows) cannot be inside
  return rel !== '..' && !rel.startsWith(`..${sep}`);
}

/**
 * Resolve a sub-path inside a source, refusing anything that escapes it.
 *
 * Returns the source root and the resolved target, or `undefined` when the id is not a
 * source or the path climbs out (`../../etc`) — including the sibling-directory case the
 * previous prefix comparison let through. Every path-taking route and the indexer's walk
 * go through this, so the guard cannot be present in one and missing in another.
 */
export function resolveInsideSource(sourceId: string, subPath: string): { root: string; target: string } | undefined {
  const root = sourceRoots()[sourceId];
  if (!root) return undefined;

  const resolvedRoot = resolve(root);
  const target = resolve(join(resolvedRoot, subPath));
  if (!isInsideRoot(resolvedRoot, target)) return undefined;
  return { root: resolvedRoot, target };
}
