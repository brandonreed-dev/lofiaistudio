import { useState } from 'react';
import type { StorageFileInfo } from '@lofiaistudio/shared';
import { formatBytes } from '@/components/ui/feedback';
import { getStudioOrigin } from '@/lib/studioOrigin';
import { studioMediaProps } from '@/lib/studioUrl';
import { capabilitiesFor, fileTypeLabel, storageFileUrl } from '../../storageHelpers';
import { STORAGE_CATEGORY_META } from '../../storageCatalog';
import { StorageMenu } from './StorageMenu';
import { CategoryBadge, EntryIconLarge, FolderIcon, VectorBadge } from '../shared/StorageBadges';
import type { StorageEntryHandlers } from '../../types';

/**
 * The grid.
 *
 * A card's **name is the button** that opens the folder or the detail rail; the card
 * itself is not a click target, so nothing nests inside another control (the
 * Models/Tasks rule) — the checkbox in the caption and the ⋯ menu are siblings of it.
 *
 * Thumbnails come from the server's `mediaUrl`, so a card either shows the real image
 * or its type icon; it never points an `<img>` at a URL the server did not offer. An
 * image that fails to load falls back to the icon rather than showing a broken frame.
 */
export function StorageGrid({ files, handlers }: { files: StorageFileInfo[]; handlers: StorageEntryHandlers }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-3 p-3">
      {files.map((file) => (
        <StorageGridCard key={file.path} file={file} handlers={handlers} />
      ))}
    </div>
  );
}

function StorageGridCard({ file, handlers }: { file: StorageFileInfo; handlers: StorageEntryHandlers }) {
  const [imageFailed, setImageFailed] = useState(false);
  const capabilities = capabilitiesFor(file);
  const url = storageFileUrl(file);
  const origin = getStudioOrigin();
  const isDirectory = file.type === 'directory';
  const selected = handlers.isSelected(file);

  return (
    <div
      className={`flex flex-col overflow-hidden rounded-[8px] border bg-[var(--bg-2)] transition-[border-color] ${
        selected ? 'border-[var(--accent)]' : 'border-[var(--border-c)]'
      }`}
    >
      <button
        type="button"
        className="block h-[110px] w-full cursor-pointer border-0 bg-[var(--bg-3)] p-0 text-left"
        onClick={() => handlers.onPrimary(file)}
      >
        {isDirectory ? (
          <span className="flex h-full items-center justify-center">
            <FolderIcon size={34} />
          </span>
        ) : file.mimeCategory === 'image' && url && !imageFailed ? (
          <img
            {...studioMediaProps(origin, url)}
            alt={file.name}
            loading="lazy"
            className="h-full w-full object-cover"
            onError={() => setImageFailed(true)}
          />
        ) : (
          <span className="flex h-full items-center justify-center">
            <EntryIconLarge category={file.mimeCategory} />
          </span>
        )}
      </button>

      <div className="flex items-start gap-1.5 px-2 py-1.5">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={handlers.isChecked(file)}
          onChange={() => handlers.onToggleCheck(file)}
          aria-label={`Select ${file.name}`}
        />
        <div className="min-w-0 flex-1">
          <button
            type="button"
            className="block w-full cursor-pointer truncate border-0 bg-transparent p-0 text-left text-[12px] font-medium text-[var(--text-1)] hover:text-[var(--text-0)]"
            onClick={() => handlers.onPrimary(file)}
            title={file.name}
          >
            {file.name}
          </button>
          <div className="mt-0.5 flex items-center gap-1.5">
            <CategoryBadge
              category={isDirectory ? 'dir' : file.mimeCategory}
              label={STORAGE_CATEGORY_META[file.mimeCategory].short}
            />
            <span className="truncate text-[11px] text-[var(--text-3)]">
              {fileTypeLabel(file, formatBytes(file.size))}
            </span>
          </div>
          {(() => {
            const state = handlers.vectorState(file);
            return state ? (
              <div className="mt-1">
                <VectorBadge stale={state.stale} collections={state.collectionIds.length} />
              </div>
            ) : null;
          })()}
        </div>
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
    </div>
  );
}
