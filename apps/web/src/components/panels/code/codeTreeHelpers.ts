import type { CodeTreeEntry } from '@lofiaistudio/shared';

/**
 * Pure tree operations for the Code panel's explorer.
 *
 * The tree arrives whole from `GET /api/code/tree` (one request, server-capped), so
 * everything here is a derivation over that array — no fetching, no state. Kept
 * separate from the components so each rule is unit-testable without a DOM.
 */

/** Every entry in the tree, depth first, directories included. */
export function flattenTree(entries: CodeTreeEntry[]): CodeTreeEntry[] {
  return entries.flatMap((entry) => [entry, ...flattenTree(entry.children ?? [])]);
}

/** Just the files, for Quick open and the file count. */
export function flattenFiles(entries: CodeTreeEntry[]): CodeTreeEntry[] {
  return flattenTree(entries).filter((entry) => entry.type === 'file');
}

/**
 * The file whose workspace path is `path`, or `null`.
 *
 * Used to decide *how* to open a file — a text file is fetched into a buffer, an
 * image is not fetched at all — and to resolve the buffers a reload wants to
 * restore, which is why it searches the whole tree rather than one directory.
 */
export function findEntry(entries: CodeTreeEntry[], path: string): CodeTreeEntry | null {
  for (const entry of entries) {
    if (entry.path === path) return entry;
    const found = findEntry(entry.children ?? [], path);
    if (found) return found;
  }
  return null;
}

/** The directory part of a workspace path (`''` for a root-level file). */
export function parentDir(path: string): string {
  const cut = path.lastIndexOf('/');
  return cut < 0 ? '' : path.slice(0, cut);
}

/** True when a directory path is `dir` itself or inside it. */
export function isInside(dir: string, path: string): boolean {
  return dir === '' || path === dir || path.startsWith(`${dir}/`);
}

/**
 * The tree filtered to entries matching `query`, with ancestors kept.
 *
 * A matching **directory** keeps everything under it (asking for `images` should
 * show the folder's contents, not an empty folder), while a matching **file** is
 * kept on its own. Ancestors of a match are kept so the row still has somewhere to
 * hang, which is also why the explorer renders every directory open while a filter
 * is active — a match hidden inside a collapsed folder would look like no match.
 */
export function filterTree(entries: CodeTreeEntry[], query: string): CodeTreeEntry[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return entries;

  const walk = (nodes: CodeTreeEntry[]): CodeTreeEntry[] => {
    const kept: CodeTreeEntry[] = [];
    for (const node of nodes) {
      const selfMatches = node.name.toLowerCase().includes(needle) || node.path.toLowerCase().includes(needle);
      if (node.type === 'dir') {
        // A matching folder keeps its whole subtree; otherwise only what matched.
        const children = selfMatches ? (node.children ?? []) : walk(node.children ?? []);
        if (selfMatches || children.length > 0) kept.push({ ...node, children });
      } else if (selfMatches) {
        kept.push(node);
      }
    }
    return kept;
  };

  return walk(entries);
}

/**
 * The tree with one directory's children replaced — what `refreshDir` needs.
 *
 * Refreshing a single folder is one request against `/api/code/files`, so the rest
 * of the tree (and every expanded folder the user is looking at) stays as it was.
 * A path that is no longer in the tree returns the tree unchanged, because a stale
 * refresh must not delete a folder from under the user.
 */
export function replaceDirChildren(entries: CodeTreeEntry[], dir: string, children: CodeTreeEntry[]): CodeTreeEntry[] {
  if (dir === '') return children;

  // Referential identity is preserved for every subtree the refresh did not touch,
  // so the explorer re-renders only the folder that actually changed.
  let changed = false;
  const next = entries.map((entry) => {
    if (entry.type !== 'dir') return entry;
    if (entry.path === dir) {
      changed = true;
      return { ...entry, children };
    }
    const updated = replaceDirChildren(entry.children ?? [], dir, children);
    if (updated === entry.children) return entry;
    changed = true;
    return { ...entry, children: updated };
  });
  return changed ? next : entries;
}

/** Real counts for the explorer footer — never a guessed number. */
export function treeStats(entries: CodeTreeEntry[]): { files: number; dirs: number; bytes: number } {
  let files = 0;
  let dirs = 0;
  let bytes = 0;
  for (const entry of flattenTree(entries)) {
    if (entry.type === 'dir') {
      dirs += 1;
      continue;
    }
    files += 1;
    bytes += entry.size ?? 0;
  }
  return { files, dirs, bytes };
}

/** True when a file can be opened in the editor (rather than previewed). */
export function isEditable(entry: Pick<CodeTreeEntry, 'category' | 'type'>): boolean {
  return entry.type === 'file' && (entry.category === 'text' || entry.category === 'json');
}
