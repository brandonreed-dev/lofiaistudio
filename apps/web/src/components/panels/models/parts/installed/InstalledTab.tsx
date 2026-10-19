import { useMemo, type RefObject } from 'react';
import type { Model } from '@lofiaistudio/shared';
import { EmptyState } from '@/components/ui/feedback';
import { useModelsStore } from '@/stores/modelsStore';
import { modelKey, modelStats } from '../../modelPanelHelpers';
import { useModelFilters } from '../../hooks/useModelFilters';
import { useModelMemory } from '../../hooks/useModelMemory';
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
 * It reads its own derivations (`useModelFilters`, `modelStats`, `useModelMemory`)
 * and takes only the two things it cannot own — the model list, which the root
 * fetches once for the header count too, and the drawer's selection.
 */
export function InstalledTab({ allModels, selectedModel, onOpen, searchRef }: InstalledTabProps) {
  const { visible, modalities, runtimes } = useModelFilters(allModels);
  const stats = useMemo(() => modelStats(allModels), [allModels]);
  const memory = useModelMemory();
  const view = useModelsStore((s) => s.view);
  const selectedKey = selectedModel ? modelKey(selectedModel) : null;

  return (
    <>
      <ModelStatsRow stats={stats} memory={memory} />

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
          <ModelGrid models={visible} selectedKey={selectedKey} onOpen={onOpen} />
        ) : (
          <ModelTable models={visible} selectedKey={selectedKey} onOpen={onOpen} />
        )}
      </div>
    </>
  );
}
