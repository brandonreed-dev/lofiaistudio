import { useMemo } from 'react';
import type { Model, Modality, RuntimeType } from '@lofiaistudio/shared';
import { useModelsStore } from '@/stores/modelsStore';
import { filterModels } from '../modelPanelHelpers';
import type { ModelFilters } from '../types';

/** The filter axes, in the order the filter bar renders them. */
export interface ModelsFilterState {
  filters: ModelFilters;
  /** The models the table/grid renders. */
  visible: Model[];
  /** Every modality the *list* contains, in canonical order. */
  modalities: Modality[];
  /** Every runtime the list contains — the select offers only these. */
  runtimes: RuntimeType[];
}

const MODALITY_ORDER: Modality[] = ['text', 'image', 'audio', 'video', '3d'];

/**
 * The Installed tab's list derivation.
 *
 * The four filter axes live in `modelsStore` (the filter bar, the list, the
 * counts and the empty state all read them), so this hook only turns them into
 * the visible list and the option lists the selects need. Called once from the
 * tab, which passes `visible` down.
 */
export function useModelFilters(allModels: Model[]): ModelsFilterState {
  const search = useModelsStore((s) => s.search);
  const modality = useModelsStore((s) => s.modality);
  const runtime = useModelsStore((s) => s.runtime);
  const status = useModelsStore((s) => s.status);

  const filters = useMemo<ModelFilters>(
    () => ({ search, modality, runtime, status }),
    [search, modality, runtime, status],
  );

  const visible = useMemo(() => filterModels(allModels, filters), [allModels, filters]);

  const modalities = useMemo(() => {
    const present = new Set(allModels.map((model) => model.modality));
    return MODALITY_ORDER.filter((entry) => present.has(entry));
  }, [allModels]);

  const runtimes = useMemo(() => {
    const present = new Set(allModels.map((model) => model.runtime));
    return [...present].sort() as RuntimeType[];
  }, [allModels]);

  return { filters, visible, modalities, runtimes };
}
