import type { StorageFileInfo, StorageSource, StorageSourceStats } from '@lofiaistudio/shared';
import type { FileFilter, StorageSort } from '@/stores/storageStore';
import { HANDOFF_FOR_CATEGORY, STORAGE_CATEGORY_META } from './storageCatalog';
import type { FolderStats, StorageEntryCapabilities } from './types';

/**
 * The Storage panel's pure logic.
 *
 * Everything here is a function of its arguments — no store, no query, no DOM —
 * which is what makes the listing's filter, sort, counts and breadcrumbs testable
 * without rendering anything.
 */

/** `a/b/c` → one crumb per segment, each carrying the path that reaches it. */
export function breadcrumbsFor(path: string): { label: string; path: string }[] {
  const crumbs: { label: string; path: string }[] = [];
  let accumulated = '';
  for (const part of path.split('/').filter(Boolean)) {
    accumulated = accumulated ? `${accumulated}/${part}` : part;
    crumbs.push({ label: part, path: accumulated });
  }
  return crumbs;
}

/**
 * Free-text match over a file's name and extension.
 *
 * Name only, deliberately: the mock searches "tags" too, and a file in this app
 * carries no tags — an empty half of a filter is worse than a smaller one, because
 * it makes a miss look like a bug.
 */
export function matchesSearch(file: StorageFileInfo, search: string): boolean {
  const term = search.trim().toLowerCase();
  if (!term) return true;
  return file.name.toLowerCase().includes(term) || file.extension.toLowerCase().includes(term);
}

/**
 * The category filter, plus the search box.
 *
 * Directories are always kept, whatever the pill says — a folder has no MIME
 * category, so filtering it out would make the panel's own navigation disappear the
 * moment you picked "Images".
 */
export function filterFiles(files: StorageFileInfo[], filter: FileFilter, search: string): StorageFileInfo[] {
  return files.filter((file) => {
    if (!matchesSearch(file, search)) return false;
    if (file.type === 'directory') return true;
    if (filter === 'all') return true;
    return file.mimeCategory === filter;
  });
}

/**
 * Order the listing.
 *
 * Directories always come first, whatever the sort says: "largest file" has no
 * meaning for a folder (its own entry size is not its contents), and a sort that
 * interleaved them would scatter the navigation through the list.
 */
export function sortFiles(files: StorageFileInfo[], sort: StorageSort): StorageFileInfo[] {
  return [...files].sort((a, b) => {
    if (a.type !== b.type) return a.type === 'directory' ? -1 : 1;

    switch (sort) {
      case 'date-asc':
        return Date.parse(a.modifiedAt) - Date.parse(b.modifiedAt);
      case 'name-asc':
        return a.name.localeCompare(b.name);
      case 'size-desc':
        return b.size - a.size;
      case 'date-desc':
      default:
        return Date.parse(b.modifiedAt) - Date.parse(a.modifiedAt);
    }
  });
}

/** Filter then sort — the one order the grid, the list and the counts all agree on. */
export function visibleFiles(
  files: StorageFileInfo[],
  filter: FileFilter,
  search: string,
  sort: StorageSort,
): StorageFileInfo[] {
  return sortFiles(filterFiles(files, filter, search), sort);
}

/** Totals for the folder the panel is showing. */
export function folderStats(files: StorageFileInfo[]): FolderStats {
  let bytes = 0;
  let directories = 0;
  let fileCount = 0;
  for (const file of files) {
    if (file.type === 'directory') {
      directories += 1;
      continue;
    }
    fileCount += 1;
    bytes += file.size;
  }
  return { files: fileCount, directories, bytes };
}

/**
 * The URL a file's bytes are served at, or `''` when it is not servable.
 *
 * `mediaUrl` is decided by the server (`routes/api/storage.ts`), so the panel never
 * points an `<img>` at a URL it guessed. An empty string means "not served by the
 * storage mount", which the preview says out loud instead of rendering a broken
 * element.
 */
export function storageFileUrl(file: StorageFileInfo): string {
  return file.mediaUrl ?? '';
}

/** What this entry can do. Read by the card, the row and the ⋯ menu. */
export function capabilitiesFor(file: StorageFileInfo): StorageEntryCapabilities {
  if (file.type === 'directory') {
    return { openFolder: true, inspect: false, download: false };
  }
  const handoff = HANDOFF_FOR_CATEGORY[file.mimeCategory];
  return {
    openFolder: false,
    inspect: true,
    download: true,
    ...(handoff ? { handoff } : {}),
  };
}

/** The badge a card or row shows: `DIR`, or `PNG · 4.6 MB`. */
export function fileTypeLabel(file: StorageFileInfo, formattedSize: string): string {
  if (file.type === 'directory') return 'DIR';
  const extension = file.extension.replace(/^\./, '').toUpperCase();
  return extension ? `${extension} · ${formattedSize}` : formattedSize;
}

/** The category's display label (used by the empty state and the filter caption). */
export function categoryLabel(filter: FileFilter): string {
  return STORAGE_CATEGORY_META[filter].label.toLowerCase();
}

/** Absolute local timestamp — a file listing wants a date, not "2 hours ago". */
export function formatFileDate(iso: string): string {
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return '—';
  return new Date(parsed).toLocaleString();
}

/** Index the per-source totals by source id, for the tabs and the figures. */
export function statsBySource(stats: StorageSourceStats[] | undefined): Record<string, StorageSourceStats> {
  const byId: Record<string, StorageSourceStats> = {};
  for (const entry of stats ?? []) byId[entry.id] = entry;
  return byId;
}

/** A count with thousands separators, for the figures. */
export function formatCount(value: number): string {
  return value.toLocaleString();
}

/** `N of M sources have a directory on disk`, naming the ones that do not. */
export function sourcesCaption(sources: StorageSource[]): string {
  const missing = sources.filter((source) => !source.exists).map((source) => source.label);
  if (missing.length === 0) return 'Every configured source exists on disk';
  return `Not written yet: ${missing.join(', ')}`;
}

/**
 * The coverage rule for a byte total.
 *
 * A source whose walk hit its cap reports a floor rather than a total, and saying so
 * is the difference between a figure and a guess.
 */
export function bytesCaption(entry: StorageSourceStats | undefined, formatted: string): string {
  if (!entry) return 'Reading…';
  if (!entry.exists) return 'Directory not found';
  return entry.truncated ? `${formatted} so far — the walk stopped at its cap` : `${formatted} on disk`;
}

/** `N files · M folders`, or `no items`, for a folder's caption. */
export function folderCaption(stats: FolderStats): string {
  const parts: string[] = [];
  if (stats.files > 0) parts.push(`${formatCount(stats.files)} file${stats.files === 1 ? '' : 's'}`);
  if (stats.directories > 0)
    parts.push(`${formatCount(stats.directories)} folder${stats.directories === 1 ? '' : 's'}`);
  return parts.length > 0 ? parts.join(' · ') : 'no items';
}
