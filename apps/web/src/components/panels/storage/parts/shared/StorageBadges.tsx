import {
  Box,
  Code,
  File as FileIcon,
  FileText,
  Folder,
  Image as ImageIcon,
  Music,
  Video,
  type LucideIcon,
} from 'lucide-react';
import type { FileCategory } from '@lofiaistudio/shared';
import { STORAGE_CATEGORY_META } from '../../storageCatalog';
import type { StorageKpiTone } from '../../types';

/**
 * The one icon table for the panel.
 *
 * The mock draws emoji per file type; these are Lucide icons so the cards, the rows
 * and the detail rail all draw the same glyph at the same weight (the Projects pass
 * made the same substitution). Colour comes from the category's tone, so an icon and
 * its badge can never disagree.
 */

const ICON_FOR_CATEGORY: Record<FileCategory, LucideIcon> = {
  image: ImageIcon,
  video: Video,
  audio: Music,
  model3d: Box,
  json: Code,
  text: FileText,
  other: FileIcon,
};

const TONE_CLASS: Record<StorageKpiTone, string> = {
  accent: 'text-[var(--accent)]',
  green: 'text-[var(--green)]',
  blue: 'text-[var(--blue)]',
  amber: 'text-[var(--amber)]',
  muted: 'text-[var(--text-3)]',
};

/** The icon for a file's category, in its category's tone. */
export function EntryIcon({ category, size = 16 }: { category: FileCategory; size?: number }) {
  const Icon = ICON_FOR_CATEGORY[category] ?? FileIcon;
  return <Icon size={size} className={TONE_CLASS[STORAGE_CATEGORY_META[category].tone]} />;
}

/** A muted icon for a category, for the "no preview available" placeholder. */
export function EntryIconLarge({ category, size = 32 }: { category: FileCategory; size?: number }) {
  const Icon = ICON_FOR_CATEGORY[category] ?? FileIcon;
  return <Icon size={size} className="opacity-40" />;
}

/** A folder glyph, in the accent's second tone (the app's folder colour). */
export function FolderIcon({ size = 16 }: { size?: number }) {
  return <Folder size={size} className="text-[var(--accent-2)]" />;
}

const BADGE =
  'inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-px text-[10.5px] font-semibold';

/** The type badge a card or row shows (`DIR`, `IMAGE`, `3D`…). */
export function CategoryBadge({ category, label }: { category: FileCategory | 'dir'; label: string }) {
  if (category === 'dir') {
    return <span className={`${BADGE} border-[var(--border-c)] bg-[var(--bg-3)] text-[var(--text-2)]`}>DIR</span>;
  }
  return <span className={`${BADGE} border-[var(--border-c)] bg-[var(--bg-3)] text-[var(--text-2)]`}>{label}</span>;
}

/** A pill for a measured figure's caption or a coverage note. */
export function CoverageNote({ children }: { children: React.ReactNode }) {
  return <span className="text-[11px] text-[var(--text-3)]">{children}</span>;
}

/**
 * Whether a file's text is in a vector index — and whether the indexed copy is still current.
 *
 * `stale` is the honest half: a file whose bytes changed since it was indexed is *not* searchable
 * as it is now, so it says so rather than carrying a tick that would be wrong.
 */
export function VectorBadge({ stale, collections }: { stale: boolean; collections: number }) {
  const tone = stale
    ? 'border-[var(--amber)] bg-[var(--amber)]/10 text-[var(--amber)]'
    : 'border-[var(--green)] bg-[var(--green)]/10 text-[var(--green)]';
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-px text-[10.5px] font-semibold ${tone}`}
      title={
        stale
          ? `Indexed in ${collections} collection(s), but the file has changed since — re-index to search the current version`
          : `Indexed in ${collections} collection(s)`
      }
    >
      {stale ? 'Index stale' : 'Indexed'}
    </span>
  );
}
