import { Box, Download, ExternalLink, Eye, RefreshCw, Trash2, X } from 'lucide-react';
import type { FileCategory, StorageFileInfo, VectorFileState } from '@lofiaistudio/shared';
import { Field } from '@/components/ui/field';
import { formatBytes } from '@/components/ui/feedback';
import { getStudioOrigin } from '@/lib/studioOrigin';
import { studioMediaProps, studioMediaUrl } from '@/lib/studioUrl';
import { Model3DViewer, isViewable3DFormat } from '@/components/panels/model3d/Model3DViewer';
import { useStorageFileContent } from '@/lib/queries/storage';
import { useStorageStore } from '@/stores/storageStore';
import { STORAGE_CATEGORY_META } from '../../storageCatalog';
import { capabilitiesFor, formatCount, formatFileDate, storageFileUrl } from '../../storageHelpers';
import { EntryIconLarge, VectorBadge } from '../shared/StorageBadges';
import type { StorageActions } from '../../hooks/useStorageActions';

const ACTION =
  'inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 text-[12.5px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-2)]';

/** The categories with a rendered preview, as opposed to a text buffer. */
const MEDIA_CATEGORIES = new Set<FileCategory>(['image', 'video', 'audio', 'model3d']);

/**
 * The detail rail: the mock's inspector, stacked rather than tabbed.
 *
 * The mock puts Preview / Metadata / Vector-indexing behind three tabs in a
 * full-screen lightbox. In a ~340 px rail, tabs would hide the metadata behind a click
 * for no gain, so the sections are stacked under the mock's own headings — and the
 * vector section is absent, because nothing in this build indexes anything.
 *
 * Every preview branch is preserved from the panel this replaces: an image, a video, an
 * audio player, an interactive 3D viewer for the formats `model-viewer` can load (and a
 * download card for the ones it cannot), and a text/JSON buffer read from the server. A
 * file whose `mediaUrl` is absent says so instead of rendering a broken element.
 */
export function StorageDetailRail({
  file,
  actions,
  vectorState,
  onClose,
}: {
  file: StorageFileInfo;
  actions: StorageActions;
  /** This file's vector-index state, when it has one. */
  vectorState?: VectorFileState | undefined;
  onClose: () => void;
}) {
  const url = storageFileUrl(file);
  const origin = getStudioOrigin();
  const capabilities = capabilitiesFor(file);
  // The rail reads the source from the store rather than taking it as a prop: `file` came
  // from that source's listing, and the read route names the source explicitly now.
  const sourceId = useStorageStore((state) => state.activeSourceId);
  const content = useStorageFileContent(sourceId, file);
  const readable = file.mimeCategory === 'json' || file.mimeCategory === 'text';

  return (
    <aside className="flex h-fit max-h-full w-[340px] shrink-0 flex-col overflow-hidden rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)]">
      <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-3.5 py-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-0)]">
          <Eye size={14} className="text-[var(--text-2)]" aria-hidden />
          Preview
        </h2>
        <button
          type="button"
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
          onClick={onClose}
          aria-label="Close the preview"
          title="Close"
        >
          <X size={14} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto">
        <div className="p-3">
          {!url && (
            <p className="rounded-[8px] border border-dashed border-[var(--border-c)] bg-[var(--bg-2)] p-4 text-center text-[12px] text-[var(--text-2)]">
              This file is not served by the storage mount, so it cannot be previewed here.
            </p>
          )}

          {url && file.mimeCategory === 'image' && (
            <img
              {...studioMediaProps(origin, url)}
              alt={file.name}
              className="max-h-[240px] w-full rounded-[8px] object-contain"
            />
          )}

          {url && file.mimeCategory === 'video' && (
            <video controls {...studioMediaProps(origin, url)} className="max-h-[200px] w-full rounded-[8px]">
              Your browser does not support the video tag.
            </video>
          )}

          {url && file.mimeCategory === 'audio' && (
            <audio controls {...studioMediaProps(origin, url)} className="w-full">
              Your browser does not support the audio tag.
            </audio>
          )}

          {url && file.mimeCategory === 'model3d' && (
            <>
              {isViewable3DFormat(file.extension.replace(/^\./, '').toLowerCase()) ? (
                <Model3DViewer
                  src={studioMediaUrl(origin, url)}
                  alt={file.name}
                  className="h-[240px] w-full rounded-[8px] bg-[var(--bg-2)]"
                />
              ) : (
                <div className="flex flex-col items-center justify-center gap-2 rounded-[8px] border border-dashed border-[var(--border-c)] bg-[var(--bg-2)] p-6 text-center">
                  <Box size={32} className="opacity-40" aria-hidden />
                  <span className="text-[12px] text-[var(--text-2)]">
                    {file.extension.toUpperCase()} cannot be previewed in the browser. Download it to open in your 3D
                    editor.
                  </span>
                </div>
              )}
            </>
          )}

          {readable && (
            <>
              {content.isLoading && (
                <p className="flex items-center gap-2 p-3 text-[12px] text-[var(--text-2)]">
                  <RefreshCw size={13} className="animate-spin" aria-hidden /> Reading the file…
                </p>
              )}
              {content.error && (
                <p className="p-3 text-[12px] text-[var(--red)]">
                  {content.error instanceof Error ? content.error.message : 'Could not read this file.'}
                </p>
              )}
              {content.data && (
                <pre className="m-0 max-h-[300px] overflow-auto whitespace-pre-wrap break-all rounded-[6px] bg-[var(--bg-2)] p-2.5 text-[11px] leading-[1.5] text-[var(--text-1)]">
                  {typeof content.data.content === 'string'
                    ? content.data.content
                    : JSON.stringify(content.data.content, null, 2)}
                </pre>
              )}
            </>
          )}

          {url && !readable && !MEDIA_CATEGORIES.has(file.mimeCategory) && (
            <div className="flex flex-col items-center justify-center gap-2 rounded-[8px] border border-dashed border-[var(--border-c)] bg-[var(--bg-2)] p-6 text-center">
              <EntryIconLarge category={file.mimeCategory} />
              <span className="text-[12px] text-[var(--text-2)]">
                No preview for this format. Download it to open it locally.
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-2 border-t border-[var(--border-c)] p-3.5">
          <h3 className="text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--text-3)]">
            Metadata &amp; path
          </h3>
          <Field label="Name">
            <div className="break-all text-[12px] text-[var(--text-1)]">{file.name}</div>
          </Field>
          <Field label="Type">
            <div className="text-[12px] text-[var(--text-1)]">
              {STORAGE_CATEGORY_META[file.mimeCategory].label}
              {file.extension ? ` · ${file.extension.replace(/^\./, '').toUpperCase()}` : ''}
            </div>
          </Field>
          <Field label="Size">
            <div className="text-[12px] text-[var(--text-1)]">{formatBytes(file.size)}</div>
          </Field>
          <Field label="Modified">
            <div className="text-[12px] text-[var(--text-1)]">{formatFileDate(file.modifiedAt)}</div>
          </Field>
          <Field label="Path">
            <div className="break-all text-[11px] text-[var(--text-2)]">{file.relativePath}</div>
          </Field>
        </div>

        {/*
          The vector section, when this file has one. It reports the collections that hold this
          file and whether their copy is current — a file that changed after being indexed is
          still searchable as its *old* text, which is what `stale` says.
        */}
        {vectorState && (
          <div className="flex flex-col gap-2 border-t border-[var(--border-c)] p-3.5">
            <h3 className="text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--text-3)]">Vector index</h3>
            <div className="flex flex-wrap items-center gap-1.5">
              <VectorBadge stale={vectorState.stale} collections={vectorState.collectionIds.length} />
              <span className="text-[11.5px] text-[var(--text-2)]">
                {formatCount(vectorState.chunks)} chunk{vectorState.chunks === 1 ? '' : 's'}
              </span>
            </div>
            <p className="text-[11px] leading-relaxed text-[var(--text-3)]">
              {vectorState.stale
                ? 'The indexed copy is older than the file, so a search returns the previous version. Re-index the collection to update it.'
                : 'This file’s current text is searchable in the collections below.'}
            </p>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5 border-t border-[var(--border-c)] p-3.5">
        <button
          type="button"
          className="inline-flex h-7 flex-1 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-2.5 text-[12.5px] font-semibold text-white transition-colors hover:brightness-110"
          onClick={() => void actions.download(file)}
        >
          <Download size={12} />
          Download
        </button>
        {capabilities.handoff && (
          <button
            type="button"
            className={ACTION}
            onClick={() => actions.handoff(file)}
            title={`Open in the ${capabilities.handoff.label} panel`}
          >
            <ExternalLink size={12} />
            {capabilities.handoff.label}
          </button>
        )}
        {url && (
          <button
            type="button"
            className={ACTION}
            onClick={() => window.open(url, '_blank', 'noopener')}
            aria-label="Open in a new tab"
            title="Open in a new tab"
          >
            <ExternalLink size={12} />
          </button>
        )}
        <button type="button" className={ACTION} onClick={() => void actions.copyPath(file)}>
          Copy path
        </button>
        <button
          type="button"
          className={ACTION + ' text-[var(--red)]'}
          onClick={() => void actions.remove(file)}
          aria-label={`Delete ${file.name}`}
          title="Delete"
        >
          <Trash2 size={12} />
        </button>
      </div>
    </aside>
  );
}
