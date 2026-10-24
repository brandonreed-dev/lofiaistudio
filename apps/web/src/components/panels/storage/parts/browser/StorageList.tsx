import type { StorageFileInfo } from '@lofiaistudio/shared';
import { formatBytes } from '@/components/ui/feedback';
import { capabilitiesFor, fileTypeLabel, formatFileDate } from '../../storageHelpers';
import { STORAGE_CATEGORY_META } from '../../storageCatalog';
import { StorageMenu } from './StorageMenu';
import { CategoryBadge, EntryIcon, FolderIcon, VectorBadge } from '../shared/StorageBadges';
import type { StorageEntryHandlers } from '../../types';

/**
 * The list.
 *
 * Same dataset, same order, same capabilities as the grid — only the layout differs,
 * so the two can never disagree about what a row can do. The row's name is the button
 * (not the row), which is what keeps the checkbox and the ⋯ menu from nesting inside a
 * clickable container.
 */
export function StorageList({ files, handlers }: { files: StorageFileInfo[]; handlers: StorageEntryHandlers }) {
  return (
    <div className="flex flex-col">
      {files.map((file) => {
        const capabilities = capabilitiesFor(file);
        const isDirectory = file.type === 'directory';
        const selected = handlers.isSelected(file);
        return (
          <div
            key={file.path}
            className={`flex items-center gap-3 border-b border-[var(--border-c)] px-3.5 py-2.5 transition-colors last:border-b-0 hover:bg-[var(--bg-2)] ${
              selected ? 'bg-[var(--bg-2)]' : ''
            }`}
          >
            <input
              type="checkbox"
              checked={handlers.isChecked(file)}
              onChange={() => handlers.onToggleCheck(file)}
              aria-label={`Select ${file.name}`}
            />
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-3)]">
              {isDirectory ? <FolderIcon size={16} /> : <EntryIcon category={file.mimeCategory} />}
            </span>

            <button
              type="button"
              className="min-w-0 flex-1 cursor-pointer border-0 bg-transparent p-0 text-left"
              onClick={() => handlers.onPrimary(file)}
              title={file.name}
            >
              <span className="block truncate text-[13px] font-semibold text-[var(--text-0)]">{file.name}</span>
              <span className="mt-0.5 flex flex-wrap items-center gap-2 text-[11.5px] text-[var(--text-2)]">
                <CategoryBadge
                  category={isDirectory ? 'dir' : file.mimeCategory}
                  label={STORAGE_CATEGORY_META[file.mimeCategory].short}
                />
                {!isDirectory && <span>{fileTypeLabel(file, formatBytes(file.size))}</span>}
                <span className="text-[var(--text-3)]">{formatFileDate(file.modifiedAt)}</span>
                {(() => {
                  const state = handlers.vectorState(file);
                  return state ? <VectorBadge stale={state.stale} collections={state.collectionIds.length} /> : null;
                })()}
              </span>
            </button>

            <StorageMenu
              file={file}
              capabilities={capabilities}
              onInspect={() => handlers.onPrimary(file)}
              onOpenFolder={() => handlers.onPrimary(file)}
              onDownload={() => handlers.onDownload(file)}
              onCopyPath={() => handlers.onCopyPath(file)}
              onHandoff={() => handlers.onHandoff(file)}
              onDelete={() => handlers.onDelete(file)}
            />
          </div>
        );
      })}
    </div>
  );
}
