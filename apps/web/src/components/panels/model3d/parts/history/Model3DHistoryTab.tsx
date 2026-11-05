import { useMemo } from 'react';
import { useModel3DStore } from '@/stores/model3dStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import type { Model3DActions } from '../../hooks/useModel3DActions';
import { filterAndSortModel3DHistory } from '../../model3dHistoryFilter';
import { Model3DCard } from '../shared/Model3DCard';
import { HistoryToolbar } from './HistoryToolbar';
import { useProjectScope } from '../../../shared/useProjectScope';

/**
 * History tab: the toolbar (search, sort, starred filter, batch download, clear
 * all) over a grid of the shared {@link Model3DCard} tiles — the mock's layout.
 *
 * Clicking a tile opens that model in the generator's viewport rather than a
 * lightbox, because the generator's viewport *is* the full-size viewer; the old
 * row list and its inline detail card are gone, since the details panel beside the
 * viewport now carries the same metadata and actions.
 */
export function Model3DHistoryTab({ actions }: { actions: Model3DActions }) {
  const models = useModel3DStore((s) => s.models);
  const isStarred = useModel3DStore((s) => s.isStarred);
  const showStarsOnly = useModel3DStore((s) => s.showStarsOnly);
  const searchQuery = useModel3DStore((s) => s.searchQuery);
  const sortBy = useModel3DStore((s) => s.sortBy);
  const clearModels = useModel3DStore((s) => s.clearModels);
  const pushToast = useOrchestrationStore((s) => s.pushToast);
  const { isVisible, effectiveScopeId, label } = useProjectScope();

  // Stamped with the project that produced it (see `GeneratedImage.projectId`), so the grid and its
  // empty state narrow to the same list.
  const scoped = useMemo(() => models.filter((model) => isVisible(model)), [models, isVisible]);

  const results = useMemo(
    () => filterAndSortModel3DHistory(scoped, { searchQuery, sortBy, showStarsOnly, isStarred }),
    [scoped, searchQuery, sortBy, showStarsOnly, isStarred],
  );

  const handleClearAll = () => {
    clearModels();
    pushToast('3D history cleared');
  };

  return (
    <div className="flex flex-col gap-3.5">
      <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)]">
        <HistoryToolbar onClearAll={handleClearAll} />
      </div>

      {results.length === 0 ? (
        <p className="py-10 text-center text-[13px] text-[var(--text-2)]">
          {searchQuery
            ? 'No models match your search.'
            : effectiveScopeId && scoped.length === 0 && models.length > 0
              ? `No models in ${label}. A model belongs to the project it was generated in; the rest are in Internal.`
              : models.length > 0
                ? 'No models match the starred filter.'
                : 'Nothing generated yet — your models will appear here.'}
        </p>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] items-start gap-3">
          {results.map((model) => (
            <Model3DCard key={model.id} model={model} actions={actions} caption={model.prompt || 'untitled'} />
          ))}
        </div>
      )}
    </div>
  );
}
