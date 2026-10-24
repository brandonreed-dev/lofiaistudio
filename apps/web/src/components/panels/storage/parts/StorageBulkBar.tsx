import { Download, Trash2, X } from 'lucide-react';
import type { StorageFileInfo } from '@lofiaistudio/shared';
import { useStorageStore } from '@/stores';

const BUTTON =
  'inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-2)] disabled:cursor-not-allowed disabled:opacity-50';

/**
 * The bulk selection toolbar.
 *
 * The mock has no bulk selection at all; it is kept because the panel had it, and a
 * redesign that silently drops a capability is a regression however nice it looks
 * (the Board pass kept bulk delete for the same reason).
 *
 * "Select all" is scoped to what the filter is showing, not to the folder, so
 * "select all → delete" cannot reach a file the user cannot see.
 */
export function StorageBulkBar({
  selected,
  allVisibleSelected,
  onToggleAll,
  onDownload,
  onDelete,
}: {
  selected: StorageFileInfo[];
  allVisibleSelected: boolean;
  onToggleAll: () => void;
  onDownload: () => void;
  onDelete: () => void;
}) {
  const clearSelection = useStorageStore((state) => state.clearSelection);
  if (selected.length === 0) return null;

  const downloadable = selected.some((file) => file.type === 'file');

  return (
    <div className="mb-3.5 flex flex-wrap items-center gap-2.5 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] px-3 py-2">
      <label className="flex cursor-pointer items-center gap-1.5 text-[12px] text-[var(--text-1)]">
        <input type="checkbox" checked={allVisibleSelected} onChange={onToggleAll} />
        Select all shown
      </label>
      <strong className="ml-1 text-[13px] text-[var(--text-0)]">{selected.length} selected</strong>
      <div className="ml-auto flex flex-wrap gap-1.5">
        <button type="button" className={BUTTON} onClick={onDownload} disabled={!downloadable}>
          <Download size={12} />
          Download
        </button>
        <button type="button" className={`${BUTTON} text-[var(--red)]`} onClick={onDelete}>
          <Trash2 size={12} />
          Delete
        </button>
        <button
          type="button"
          className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
          onClick={clearSelection}
        >
          <X size={12} />
          Clear
        </button>
      </div>
    </div>
  );
}
