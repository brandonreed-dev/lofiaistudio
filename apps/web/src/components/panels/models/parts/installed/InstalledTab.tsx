import { useEffect, useMemo, useState, type RefObject } from 'react';
import type { Model } from '@lofiaistudio/shared';
import { EmptyState } from '@/components/ui/feedback';
import { Pagination, pageCountFor, pageSlice } from '@/components/ui/pagination';
import { useModelsStore } from '@/stores/modelsStore';
import { useSystemResources } from '@/lib/queries/system';
import { modelKey, modelStats } from '../../modelPanelHelpers';
import { useModelFilters } from '../../hooks/useModelFilters';
import { ModelFilterBar } from './ModelFilterBar';
import { ModelGrid } from './ModelGrid';
import { ModelStatsRow } from './ModelStatsRow';
import { ModelTable } from './ModelTable';

interface InstalledTabProps {
  /** Every model, across modalities — the stats count these, the list filters them. */
  allModels: Model[];
  selectedModel: Model | null;
  onOpen: (model: Model) => void;
  /** The root owns this ref so the `/` hotkey can focus the search box. */
  searchRef: RefObject<HTMLInputElement>;
}

/**
 * The Installed tab: the stat row, the filter bar and the list/grid.
 *
 * It reads its own derivations (`useModelFilters`, `modelStats`, `useSystemResources`)
 * and takes only the two things it cannot own — the model list, which the root
 * fetches once for the header count too, and the drawer's selection.
 */
export function InstalledTab({ allModels, selectedModel, onOpen, searchRef }: InstalledTabProps) {
  const { visible, modalities, runtimes } = useModelFilters(allModels);
  const stats = useMemo(() => modelStats(allModels), [allModels]);
  const { data: resources } = useSystemResources();
  const view = useModelsStore((s) => s.view);
  const selectedKey = selectedModel ? modelKey(selectedModel) : null;
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 10;
  const { rows: pageRows, page: currentPage } = pageSlice(visible, page, PAGE_SIZE);
  const pages = pageCountFor(visible.length, PAGE_SIZE);

  // A filter change is a new list; keeping page 4 would show an arbitrary slice of it.
  useEffect(() => setPage(1), [visible.length, modalities, runtimes]);

  return (
    <>
      <ModelStatsRow stats={stats} resources={resources} />

      <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
        <ModelFilterBar
          modalities={modalities}
          runtimes={runtimes}
          searchRef={searchRef}
          shown={visible.length}
          total={allModels.length}
        />

        {visible.length === 0 ? (
          <div className="p-3">
            <EmptyState
              title="No models match these filters."
              subtitle="Clear the filters, or search the Catalog to download one."
            />
          </div>
        ) : view === 'grid' ? (
          <ModelGrid models={pageRows} selectedKey={selectedKey} onOpen={onOpen} />
        ) : (
          <ModelTable models={pageRows} selectedKey={selectedKey} onOpen={onOpen} />
        )}

        {pages > 1 && (
          <Pagination
            page={currentPage}
            pageCount={pages}
            onPage={setPage}
            label="Installed model pages"
            className="border-t border-[var(--border-c)] px-3 py-2.5"
          />
        )}
      </div>
    </>
  );
}
