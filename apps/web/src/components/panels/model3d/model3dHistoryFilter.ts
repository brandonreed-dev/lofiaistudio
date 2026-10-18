import type { GeneratedModel3D, Model3DSortOption } from '@/stores/model3dStore';
import { formatLabel } from './model3dParamsHelpers';

/**
 * Pure history filtering/sorting for the 3D panel. The sort/filter *state* lives
 * in the store's `createSortFilterSlice`; this module only applies it.
 */
export interface Model3DHistoryFilterOptions {
  searchQuery: string;
  sortBy: Model3DSortOption;
  showStarsOnly: boolean;
  isStarred: (id: string) => boolean;
}

/**
 * Search matches the prompt, the model id and the output format — the three
 * things a card shows — so "ply" finds every PLY export and "hunyuan" finds every
 * run of that checkpoint.
 */
export function filterAndSortModel3DHistory(
  models: GeneratedModel3D[],
  { searchQuery, sortBy, showStarsOnly, isStarred }: Model3DHistoryFilterOptions,
): GeneratedModel3D[] {
  let results = [...models];
  if (showStarsOnly) results = results.filter((model) => isStarred(model.id));

  const query = searchQuery.trim().toLowerCase();
  if (query) {
    results = results.filter(
      (model) =>
        model.prompt.toLowerCase().includes(query) ||
        model.modelId.toLowerCase().includes(query) ||
        formatLabel(model.params.format).toLowerCase().includes(query),
    );
  }

  results.sort((a, b) => {
    switch (sortBy) {
      case 'oldest':
        return new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime();
      case 'steps-asc':
        return (a.params.steps ?? 0) - (b.params.steps ?? 0);
      case 'steps-desc':
        return (b.params.steps ?? 0) - (a.params.steps ?? 0);
      default:
        return new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime();
    }
  });
  return results;
}
