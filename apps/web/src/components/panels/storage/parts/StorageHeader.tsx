import { useRef } from 'react';
import { RefreshCw, Upload } from 'lucide-react';
import { PageHeader } from '@/components/ui/feedback';
import { useStorageStats } from '@/lib/queries/storage';
import { useStorageStore } from '@/stores';
import { ProjectScopeSelect } from '../../shared/ProjectScopeSelect';

/**
 * The panel's top bar: title, Refresh and Upload.
 *
 * Refresh invalidates the two reads the panel is built from (the sources and their
 * totals) and re-reads the open directory — the three things that can have changed on
 * disk since the panel mounted.
 *
 * Upload is the one write the old panel had an endpoint for and no button
 * (`POST /api/storage/upload/:sourceId`). It is disabled, with the reason in its
 * title, when no source is selected — an inert-looking button that does nothing is
 * worse than one that says why.
 *
 * There is no theme button: the shell owns theming (`Layout`).
 */
export function StorageHeader({ onUpload }: { onUpload: (files: File[]) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const activeSourceId = useStorageStore((state) => state.activeSourceId);
  const loadSources = useStorageStore((state) => state.loadSources);
  const refetchStats = useStorageStats().refetch;

  return (
    <>
      <PageHeader
        title="Storage & Vectors"
        subtitle="Browse generated outputs, workflow results and files from the connected runtimes."
        actions={
          <>
            <ProjectScopeSelect id="storage-scope" />
            <button
              type="button"
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-2)]"
              onClick={() => {
                void loadSources();
                void refetchStats();
              }}
              title="Re-read the sources, their totals and the open folder"
            >
              <RefreshCw size={14} />
              Refresh
            </button>
            <button
              type="button"
              disabled={!activeSourceId}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white transition-colors hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
              onClick={() => inputRef.current?.click()}
              title={activeSourceId ? 'Upload files into the open folder' : 'Select a source first'}
            >
              <Upload size={14} />
              Upload files
            </button>
          </>
        }
      />
      <input
        ref={inputRef}
        type="file"
        multiple
        aria-label="Upload files into the open storage folder"
        className="hidden"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = '';
          if (files.length > 0) onUpload(files);
        }}
      />
    </>
  );
}
