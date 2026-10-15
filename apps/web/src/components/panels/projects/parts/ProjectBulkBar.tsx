import { Archive, Download, Trash2, X } from 'lucide-react';
import { useProjectsStore } from '@/stores/projectsStore';

/**
 * The bulk-action bar the mock pins to the bottom of the gallery.
 *
 * Rendered only while something is ticked. Archive and Export are the mock's two
 * actions; Delete is kept from the old panel (behind a confirm at the call site)
 * rather than silently dropped.
 */
export function ProjectBulkBar({
  onArchive,
  onExport,
  onDelete,
}: {
  onArchive: () => void;
  onExport: () => void;
  onDelete: () => void;
}) {
  const selectedIds = useProjectsStore((state) => state.selectedIds);
  const clearSelected = useProjectsStore((state) => state.clearSelected);

  if (selectedIds.length === 0) return null;

  return (
    <div
      role="toolbar"
      aria-label="Bulk actions"
      className="fixed bottom-6 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2.5 rounded-[14px] bg-[var(--text-0)] px-4 py-2 text-[var(--bg-1)] shadow-[var(--shadow-lg)]"
    >
      <b className="text-[13px] font-semibold">{selectedIds.length} selected</b>
      <button
        type="button"
        onClick={onArchive}
        className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-white/25 bg-transparent px-2.5 text-xs font-semibold text-[var(--bg-1)] transition-colors hover:bg-white/10"
      >
        <Archive size={12} />
        Archive
      </button>
      <button
        type="button"
        onClick={onExport}
        className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-white/25 bg-transparent px-2.5 text-xs font-semibold text-[var(--bg-1)] transition-colors hover:bg-white/10"
      >
        <Download size={12} />
        Export
      </button>
      <button
        type="button"
        onClick={onDelete}
        className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-white/25 bg-transparent px-2.5 text-xs font-semibold text-[var(--bg-1)] transition-colors hover:bg-white/10"
      >
        <Trash2 size={12} />
        Delete
      </button>
      <button
        type="button"
        title="Clear selection"
        aria-label="Clear selection"
        onClick={clearSelected}
        className="grid h-7 w-7 cursor-pointer place-items-center rounded-md text-[var(--bg-1)] transition-colors hover:bg-white/10"
      >
        <X size={13} />
      </button>
    </div>
  );
}
