import { useEffect, useMemo, useRef, useState } from 'react';
import { Folder, RefreshCw } from 'lucide-react';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/feedback';
import { useStorageStore } from '@/stores';
import { StorageBreadcrumbs } from './parts/StorageBreadcrumbs';
import { StorageBulkBar } from './parts/StorageBulkBar';
import { StorageDetailRail } from './parts/detail/StorageDetailRail';
import { StorageFilterBar } from './parts/StorageFilterBar';
import { StorageGrid } from './parts/browser/StorageGrid';
import { StorageHeader } from './parts/StorageHeader';
import { StorageKpiRow } from './parts/StorageKpiRow';
import { StorageList } from './parts/browser/StorageList';
import { StorageSourceTabs } from './parts/StorageSourceTabs';
import { VectorIndicesTab } from './parts/vectors/VectorIndicesTab';
import { useStorageActions } from './hooks/useStorageActions';
import { useStorageDirectory } from './hooks/useStorageDirectory';
import { useStorageFileView } from './hooks/useStorageFileView';
import { useStorageHotkeys } from './hooks/useStorageHotkeys';
import { useStorageKpis } from './hooks/useStorageKpis';
import { useStorageVectorStates } from './hooks/useStorageVectorStates';
import { categoryLabel } from './storageHelpers';
import type { StorageEntryHandlers, StoragePanelTab } from './types';
import { INTERNAL_PROJECT_ID } from '@lofiaistudio/shared';
import { useProjectScope } from '../shared/useProjectScope';

/**
 * Storage & Vectors.
 *
 * The root owns only what genuinely crosses components: the listing panel's layout,
 * the two selections' handlers and the search ref the `/` hotkey focuses. Everything
 * else lives where it is used — the browse position and the filter axes in
 * `storageStore`, the listing and the sources in the query cache, the figures in
 * `useStorageKpis`, the writes in `useStorageActions`.
 *
 * See `docs/storage.md` for what each figure measures and `docs/panel-refactor-pattern.md`
 * for the layout this follows.
 */
export function StoragePanel() {
  const sources = useStorageStore((state) => state.sources);
  const activeSourceId = useStorageStore((state) => state.activeSourceId);
  const setActiveSource = useStorageStore((state) => state.setActiveSource);
  const loadSources = useStorageStore((state) => state.loadSources);
  const viewMode = useStorageStore((state) => state.viewMode);
  const filter = useStorageStore((state) => state.filter);
  const selectedPaths = useStorageStore((state) => state.selectedPaths);
  const toggleSelect = useStorageStore((state) => state.toggleSelect);
  const setSelection = useStorageStore((state) => state.setSelection);
  const clearSelection = useStorageStore((state) => state.clearSelection);
  const selectPath = useStorageStore((state) => state.selectPath);
  const searchRef = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<StoragePanelTab>('files');

  const directory = useStorageDirectory();
  const view = useStorageFileView(directory.files);
  const kpis = useStorageKpis(view.stats, view.narrowed, directory.path);
  const vectorStates = useStorageVectorStates(directory.sourceId, directory.path);
  const actions = useStorageActions();

  useEffect(() => {
    void loadSources();
  }, [loadSources]);

  const { isVisible, effectiveScopeId } = useProjectScope();
  /**
   * The source strip under the current scope.
   *
   * All three output directories are attributed to `Internal` (they are written by the runtimes, not
   * by a project), so a project with no storage of its own shows an empty strip and an explanation
   * instead of the studio-wide directories pretending to belong to it.
   */
  const scopedSources = useMemo(() => sources.filter((source) => isVisible(source)), [sources, isVisible]);

  // Keep the panel browsing something it may show: when the scope excludes the open source, move to
  // the first one it allows (the same auto-selection `loadSources` does on first load).
  useEffect(() => {
    if (scopedSources.length === 0) return;
    if (activeSourceId && scopedSources.some((source) => source.id === activeSourceId)) return;
    const first = scopedSources.find((source) => source.exists) ?? scopedSources[0];
    if (first) setActiveSource(first.id);
  }, [activeSourceId, scopedSources, setActiveSource]);

  const activeSource = sources.find((source) => source.id === activeSourceId);
  /** The vector index is a studio-wide store, so it follows the same attribution as the sources. */
  const vectorsInScope = effectiveScopeId === '' || effectiveScopeId === INTERNAL_PROJECT_ID;
  /** The tab actually rendered: a scope change away from Internal cannot leave the vector view open. */
  const effectiveTab: StoragePanelTab = tab === 'vectors' && !vectorsInScope ? 'files' : tab;
  const hasSources = scopedSources.length > 0;

  const handlers: StorageEntryHandlers = useMemo(
    () => ({
      onToggleCheck: (file) => toggleSelect(file.path),
      onPrimary: (file) =>
        file.type === 'directory' ? directory.openFolder(file.relativePath) : selectPath(file.path),
      onDownload: (file) => void actions.download(file),
      onCopyPath: (file) => void actions.copyPath(file),
      onHandoff: (file) => actions.handoff(file),
      onDelete: (file) => void actions.remove(file),
      isChecked: (file) => selectedPaths.includes(file.path),
      isSelected: (file) => view.selected?.path === file.path,
      vectorState: (file) => (file.type === 'file' ? vectorStates.byPath.get(file.relativePath) : undefined),
    }),
    [actions, directory, selectPath, selectedPaths, toggleSelect, vectorStates, view.selected],
  );

  const allVisibleSelected = view.visible.length > 0 && view.visible.every((file) => selectedPaths.includes(file.path));

  useStorageHotkeys({
    onFocusSearch: () => searchRef.current?.focus(),
    onEscape: () => {
      if (selectedPaths.length > 0) clearSelection();
      else if (view.selected) selectPath(null);
    },
  });

  return (
    <div className="mx-auto flex h-full flex-col px-7 pb-6 pt-6">
      <StorageHeader onUpload={(files) => void actions.upload(files)} />
      <StorageKpiRow kpis={kpis} />
      <StorageSourceTabs
        tab={effectiveTab}
        onTabChange={setTab}
        sources={scopedSources}
        vectorCollections={vectorStates.collectionCount}
        showVectors={vectorsInScope}
        {...(effectiveScopeId
          ? {
              emptyMessage:
                'No storage is attributed to this project. The Studio output directories belong to Internal.',
            }
          : {})}
      />

      {effectiveTab === 'vectors' ? (
        <VectorIndicesTab />
      ) : (
        <>
          {hasSources && activeSource && (
            <StorageBreadcrumbs
              sourceLabel={activeSource.label}
              stats={view.stats}
              shown={view.visible.length}
              narrowed={view.narrowed}
            />
          )}

          <StorageFilterBar searchRef={searchRef} />

          <StorageBulkBar
            selected={view.selectedEntries}
            allVisibleSelected={allVisibleSelected}
            onToggleAll={() => setSelection(allVisibleSelected ? [] : view.visible.map((file) => file.path))}
            onDownload={() => {
              for (const file of view.selectedEntries) {
                if (file.type === 'file') void actions.download(file);
              }
            }}
            onDelete={() => void actions.removeSelected(view.selectedEntries)}
          />
        </>
      )}

      {effectiveTab === 'files' && hasSources && (
        <div className="flex min-h-0 flex-1 gap-3.5 overflow-hidden">
          <section className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)]">
            <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-0)]">
                <Folder size={14} className="text-[var(--text-2)]" aria-hidden />
                {directory.path || activeSource?.label || 'Files'}
              </h2>
              {directory.isLoading && (
                <RefreshCw size={14} className="animate-spin text-[var(--text-2)]" aria-label="Loading" />
              )}
            </div>

            <div className="flex-1 overflow-y-auto">
              {directory.isLoading ? (
                <div className="p-4">
                  <LoadingState />
                </div>
              ) : directory.error ? (
                <div className="p-4">
                  <ErrorState
                    title="Could not read this folder"
                    message={directory.error}
                    onRetry={directory.refetch}
                  />
                </div>
              ) : activeSource && !activeSource.exists ? (
                <div className="p-4">
                  <EmptyState
                    title="Source not found"
                    subtitle={
                      activeSource.path +
                      ' does not exist yet. It appears once the runtime that writes it has produced something.'
                    }
                  />
                </div>
              ) : view.visible.length === 0 ? (
                <div className="p-4">
                  <EmptyState
                    title={view.narrowed ? 'Nothing matches this filter' : 'This folder is empty'}
                    subtitle={
                      view.narrowed
                        ? 'Try another category, or clear the filter.'
                        : 'Generate something, or pick another source above.'
                    }
                  />
                </div>
              ) : viewMode === 'grid' ? (
                <StorageGrid files={view.visible} handlers={handlers} />
              ) : (
                <StorageList files={view.visible} handlers={handlers} />
              )}
            </div>

            {view.narrowed && view.visible.length > 0 && (
              <p className="border-t border-[var(--border-c)] px-4 py-2 text-[11px] text-[var(--text-3)]">
                Showing {view.visible.length} of {view.stats.files + view.stats.directories} items in{' '}
                {categoryLabel(filter)}.
              </p>
            )}
          </section>

          {view.selected && (
            <StorageDetailRail
              file={view.selected}
              actions={actions}
              vectorState={vectorStates.byPath.get(view.selected.relativePath)}
              onClose={() => selectPath(null)}
            />
          )}
        </div>
      )}

      {actions.dialog}
    </div>
  );
}
