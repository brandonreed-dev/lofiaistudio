import { isAbsolute, relative, resolve, sep } from 'node:path';
import { craftRootProblem } from '@lofiaistudio/shared';

/**
 * The **resolved** half of a folder grant's validation.
 *
 * `craftRootProblem` (shared) answers what needs no filesystem: a blank value, a `..` segment, a
 * drive root. It cannot answer "does this folder contain the Studio's own data directory" — that
 * needs a resolved path — so it is here, with the same reasoning as `resolveInsideSource`:
 *
 * - a grant that **contains** the data or config directory hands a third-party CLI the SQLite store,
 *   the encryption key and `.env`, which is an arbitrary file read by another name;
 * - a grant *inside* those directories is allowed to be refused too, because nothing good comes of
 *   pointing a creative app at the encryption key's folder — but only the containment case is a
 *   security boundary, so only it is described that way.
 *
 * Pure and synchronous: the caller supplies the protected paths, so this module imports nothing
 * from `paths.ts` and a test can describe any layout.
 */

/** True when `parent` contains `child` (or is it), comparing resolved paths. */
function contains(parent: string, child: string): boolean {
  const from = resolve(parent);
  const to = resolve(child);
  const rel = relative(from, to);
  return rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel));
}

/**
 * What is wrong with a folder grant once it is resolved, or `undefined`.
 *
 * `protectedPaths` are the directories a CLI must never be handed: the data root, the config root,
 * the database directory.
 */
export function craftGrantProblem(root: string, protectedPaths: readonly string[]): string | undefined {
  const syntactic = craftRootProblem(root);
  if (syntactic) return syntactic;

  for (const guarded of protectedPaths) {
    if (!guarded) continue;
    if (contains(root, guarded)) {
      return 'That folder contains the Studio’s own data, database and encryption key — grant a narrower folder.';
    }
  }
  return undefined;
}

/** The first problem across a list of grants, naming its field. */
export function craftGrantsProblem(
  grants: { readRoots?: readonly string[]; writeRoots?: readonly string[]; paths?: readonly string[] },
  protectedPaths: readonly string[],
): string | undefined {
  for (const [field, roots] of [
    ['readRoots', grants.readRoots],
    ['writeRoots', grants.writeRoots],
    ['paths', grants.paths],
  ] as const) {
    for (const root of roots ?? []) {
      const problem = craftGrantProblem(root, protectedPaths);
      if (problem) return `${field}: ${problem}`;
    }
  }
  return undefined;
}
