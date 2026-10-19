import { useEffect, useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Modality, Model, ModelStatusServerEvent } from '@lofiaistudio/shared';
import { api } from '@/lib/api';
import { queryClient } from '@/lib/queryClient';
import { useModelStore } from '@/stores/modelStore';

/**
 * The model lists: server state, so they live in the query cache rather than in
 * `modelStore`.
 *
 * `useModels(modality)` also keeps the *selection* valid, exactly as the store's
 * `fetchModels` did — five panels rely on a usable model being selected without the user
 * touching a picker. Selection itself stays in the store, because it is persisted client
 * state rather than server data, so this hook is the seam between the two.
 */

export const modelKeys = {
  forModality: (modality: Modality) => ['models', modality] as const,
  all: ['models'] as const,
};

/** The model list for one modality, keeping the selection usable. */
export function useModels(modality: Modality) {
  const query = useQuery({
    queryKey: modelKeys.forModality(modality),
    queryFn: () => api<Model[]>(`/api/models/${modality}`),
  });

  const selected = useModelStore((s) => s.selectedModel[modality]);
  const provider = useModelStore((s) => s.selectedProvider[modality]);
  const setSelectedModel = useModelStore((s) => s.setSelectedModel);
  const setSelectedProvider = useModelStore((s) => s.setSelectedProvider);

  useEffect(() => {
    const models = query.data;
    if (!models || models.length === 0 || selected) return;

    // Prefer a model from the selected provider, then an actively loaded one, else the
    // first listed — otherwise a panel defaults to an arbitrary (often tiny) first entry
    // while a useful model sits unused.
    const forProvider = provider ? models.filter((model) => model.runtime === provider) : [];
    const pool = forProvider.length > 0 ? forProvider : models;
    const preferred = pool.find((model) => model.status === 'loaded') ?? pool[0];
    if (!preferred) return;

    setSelectedModel(modality, preferred.id);
    if (!provider) setSelectedProvider(modality, preferred.runtime);
  }, [query.data, selected, provider, modality, setSelectedModel, setSelectedProvider]);

  return query;
}

/** Every modality's list, for panels that show them together. */
export function useAllModels(): Record<Modality, Model[]> {
  const text = useModels('text');
  const image = useModels('image');
  const audio = useModels('audio');
  const video = useModels('video');
  const models3d = useModels('3d');

  return useMemo(
    () => ({
      text: text.data ?? [],
      image: image.data ?? [],
      audio: audio.data ?? [],
      video: video.data ?? [],
      '3d': models3d.data ?? [],
    }),
    [text.data, image.data, audio.data, video.data, models3d.data],
  );
}

/** Unload a model, then refresh that modality's list (its status changed). */
export function useUnloadModel() {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (model: Model) =>
      api<boolean>(`/api/models/${model.runtime}/${encodeURIComponent(model.id)}/unload`, { method: 'POST' }),
    onSuccess: (_result, model) => {
      void client.invalidateQueries({ queryKey: modelKeys.forModality(model.modality) });
    },
  });
}

/** Load a model, then refresh that modality's list. */
export function useLoadModel() {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (model: Model) =>
      api<boolean>(`/api/models/${model.runtime}/${encodeURIComponent(model.id)}/load`, { method: 'POST' }),
    onSuccess: (_result, model) => {
      void client.invalidateQueries({ queryKey: modelKeys.forModality(model.modality) });
    },
  });
}

/**
 * Apply a `/ws` `model_status` frame to the cached lists.
 *
 * The frame carries no modality, so every list is patched — the same sweep the store
 * used to do. Frames that finish loading also reconcile with the server listing, which
 * carries richer metadata (e.g. resolved file sizes).
 */
export function applyModelStatusEvent(event: ModelStatusServerEvent['payload']): void {
  const { runtime, modelId, state: stateName } = event;

  for (const modality of ['text', 'image', 'audio', 'video', '3d'] as Modality[]) {
    queryClient.setQueryData(modelKeys.forModality(modality), (models: Model[] = []) =>
      models.map((model) =>
        model.runtime === runtime && model.id === modelId ? { ...model, status: stateName } : model,
      ),
    );
  }

  if (stateName !== 'loading') {
    void queryClient.invalidateQueries({ queryKey: modelKeys.all });
  }
}
