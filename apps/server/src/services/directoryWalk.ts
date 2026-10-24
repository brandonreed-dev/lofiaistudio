import { readdirSync, statSync, type Dirent } from 'fs';
import { join } from 'path';

/**
 * The one table of directories a walk refuses to descend into, plus the bounded
 * counting walk the Storage panel's per-source totals use.
 *
 * Two walks exist — the Code panel's tree (`routes/api/code.ts`) and the Storage
 * panel's totals — and a filter that differed between them would mean a folder
 * counted by one and invisible in the other. Their *shapes* genuinely differ (a
 * nested tree that is returned, vs. a count), so only the rule and the counting
 * walk are shared.
 */

/** Build output and vendor trees: never interesting, sometimes enormous. */
export const SKIPPED_DIR_NAMES = new Set(['node_modules', '.git', '.next', '.cache', 'dist', 'out', 'build']);

/**
 * True when a walk must ignore this entry: dotfiles, build/vendor directories, and
 * symlinks.
 *
 * Symlinks are excluded because a walk recurses — following one could leave the
 * root or loop for ever, and a tree of generated outputs has no legitimate use
 * for them.
 */
export function isSkippedEntry(entry: Dirent): boolean {
  return entry.name.startsWith('.') || SKIPPED_DIR_NAMES.has(entry.name) || entry.isSymbolicLink();
}

export interface DirectoryTotals {
  files: number;
  directories: number;
  /** Sum of file sizes actually stat-able. A file that vanished contributes nothing. */
  bytes: number;
  /**
   * True when a cap stopped the walk, so the caller can present the total as a
   * floor. A number that silently stopped counting is indistinguishable from a
   * small directory.
   */
  truncated: boolean;
}

export interface MeasureDirectoryOptions {
  /** Nesting the walk descends before it stops. */
  maxDepth?: number;
  /** Entries the walk visits before it stops. */
  maxEntries?: number;
}

/** Nesting a walk descends before it stops, shared so every walk in the app agrees. */
export const WALK_MAX_DEPTH = 8;

/** Entries the counting walk visits before it stops. */
const DEFAULT_MAX_ENTRIES = 20_000;

/**
 * Count a directory's files, sub-directories and bytes, within bounds.
 *
 * Synchronous on purpose: the caps keep it to a few milliseconds for any real
 * outputs directory, and the callers are Express handlers that already read the
 * filesystem synchronously (the listing does).
 */
export function measureDirectory(root: string, options: MeasureDirectoryOptions = {}): DirectoryTotals {
  const maxDepth = options.maxDepth ?? WALK_MAX_DEPTH;
  const maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
  const totals: DirectoryTotals = { files: 0, directories: 0, bytes: 0, truncated: false };
  let visited = 0;

  const walk = (dir: string, depth: number): void => {
    if (totals.truncated) return;
    if (depth > maxDepth) {
      totals.truncated = true;
      return;
    }

    let entries: Dirent[];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      // A directory that vanished (or is unreadable) contributes nothing.
      return;
    }

    for (const entry of entries) {
      if (isSkippedEntry(entry)) continue;
      if (visited >= maxEntries) {
        totals.truncated = true;
        return;
      }
      visited += 1;

      if (entry.isDirectory()) {
        totals.directories += 1;
        walk(join(dir, entry.name), depth + 1);
      } else if (entry.isFile()) {
        totals.files += 1;
        try {
          totals.bytes += statSync(join(dir, entry.name)).size;
        } catch {
          // Skip a file we cannot stat; the count of files stays correct.
        }
      }
    }
  };

  walk(root, 1);
  return totals;
}
