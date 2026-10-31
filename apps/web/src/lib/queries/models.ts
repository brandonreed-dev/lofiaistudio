import { useEffect, useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Modality, Model, ModelStatusServerEvent } from '@lofiaistudio/shared';
import { isChatModel, isCloudProvider } from '@lofiaistudio/shared';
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
    // A text list can hold an embedding model (`type: 'embedding'`, classified from the GGUF's
    // architecture), and auto-selecting one leaves the panel with a model that cannot answer.
    const usable = models.filter((model) => isChatModel(model));
    const forProvider = provider ? usable.filter((model) => model.runtime === provider) : [];
    const pool = forProvider.length > 0 ? forProvider : usable;
    const preferred = pool.find((model) => model.status === 'loaded') ?? pool[0];
    if (!preferred) return;

    setSelectedModel(modality, preferred.id);
    if (!provider) setSelectedProvider(modality, preferred.runtime);
  }, [query.data, selected, provider, modality, setSelectedModel, setSelectedProvider]);

  /**
   * Heal a provider selection that cannot work.
   *
   * The provider is persisted; the models are not. So a selection outlives the models it was made for —
   * the reported case: `openai-compatible` chosen while its server was up, the server then gone, and every
   * picker scoped to a provider that now offers nothing while eighteen local models sat unused. The panel
   * said "providers, but no models", which reads as data loss.
   *
   * Repairing rather than rendering that lie is the same rule the auto-select above follows: a selection
   * that cannot be used is not a selection. Repair happens only when the provider is **absent from the
   * list** — a provider that is present with zero models is a different (and honest) state.
   */
  useEffect(() => {
    const models = query.data;
    if (!models || models.length === 0 || !provider) return;
    if (models.some((model) => model.runtime === provider)) return;
    // A cloud provider's models are fetched per provider into `modelStore.cloudModels`, never into this
    // list — so "absent here" means nothing for them, and repairing would silently undo a cloud choice.
    if (isCloudProvider(provider)) return;

    const fallback =
      models.find((model) => model.status === 'loaded' && isChatModel(model)) ?? models.find(isChatModel);
    if (!fallback) return;

    setSelectedProvider(modality, fallback.runtime);
    // The selected id belonged to the runtime that just stopped offering models.
    if (!selected || !models.some((model) => model.id === selected)) setSelectedModel(modality, fallback.id);
  }, [query.data, provider, selected, modality, setSelectedProvider, setSelectedModel]);

  return query;
}

/**
 * The model list for one modality, minus the files that cannot hold a conversation.
 *
 * A picker must not offer an embedder: both kinds share `modality: 'text'`, and only `type` separates them
 * (the runtime reads it from each GGUF's architecture). The Models panel deliberately keeps the raw list,
 * because that is where the embedder is shown — with its role — and offered to the vector index.
 */
export function useChatModels(modality: Modality) {
  const query = useModels(modality);
  const data = useMemo(() => query.data?.filter((model) => isChatModel(model)), [query.data]);
  return { ...query, data };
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
