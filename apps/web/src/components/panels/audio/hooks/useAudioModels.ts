import { useEffect, useMemo } from 'react';
import type { AudioModel } from '@lofiaistudio/shared';
import { useAudioStore } from '@/stores/audioStore';
import { useModelStore } from '@/stores';

/** Derives the STT/TTS model lists and the active models from the stores. */
export function useAudioModelLists() {
  const models = useModelStore((s) => s.models);
  const selectedSttModel = useAudioStore((s) => s.selectedSttModel);
  const selectedTtsModel = useAudioStore((s) => s.selectedTtsModel);

  return useMemo(() => {
    const audioModels = (models.audio ?? []) as AudioModel[];
    const sttModels = audioModels.filter((model) => model.type === 'stt');
    const ttsModels = audioModels.filter((model) => model.type === 'tts');
    return {
      sttModels,
      ttsModels,
      activeSttModel: sttModels.find((model) => model.id === selectedSttModel) ?? null,
      activeTtsModel: ttsModels.find((model) => model.id === selectedTtsModel) ?? null,
    };
  }, [models.audio, selectedSttModel, selectedTtsModel]);
}

/**
 * Model a direction should use: the chosen provider's first model when a
 * provider is picked, else the first model of the server's local-first listing.
 */
function pickModel(models: AudioModel[], provider: string | null): AudioModel | undefined {
  return provider ? models.find((model) => model.runtime === provider) : models[0];
}

/**
 * Selection a direction should end up with.
 *
 * A model that was deleted, or one that belongs to a runtime *other* than the
 * chosen provider, can never be resolved against that provider server-side — the
 * request comes back as `Audio TTS model not found: <id>`. That happens easily
 * because the provider and the model are separate selections, so a model picked
 * before the provider was switched stays behind. Such a selection is replaced by
 * the provider's first model, or cleared while the provider has none (the
 * Parameters panel then shows the "download a model" hint, and the run button
 * stays disabled instead of firing a doomed request).
 *
 * Exported for testing; {@link useAudioModels} wires it to the store.
 */
export function resolveSelection(
  models: AudioModel[],
  provider: string | null,
  selected: string | null,
): string | null {
  const resolvable = models.some(
    (model) => model.id === selected && (!provider || model.runtime === provider),
  );
  if (resolvable) return selected;
  return pickModel(models, provider)?.id ?? null;
}

/** Keeps one direction's selection resolvable whenever the lists change. */
function useSelectionSync(
  models: AudioModel[],
  provider: string | null,
  selected: string | null,
  setSelected: (modelId: string | null) => void,
) {
  useEffect(() => {
    const next = resolveSelection(models, provider, selected);
    // Guarded so an empty catalog cannot spin: re-setting the same value would
    // rebuild the memoised model lists and re-run this effect.
    if (next !== selected) setSelected(next);
  }, [models, provider, selected, setSelected]);
}

/**
 * Panel-level audio model wiring: fetches the audio model catalog, keeps each
 * direction's selection valid for the chosen provider, and picks a model as soon
 * as the catalog (or a freshly downloaded model) provides one.
 * Call once from the panel root; use {@link useAudioModelLists} in leaves.
 */
export function useAudioModels() {
  const fetchModels = useModelStore((s) => s.fetchModels);
  const selectedSttModel = useAudioStore((s) => s.selectedSttModel);
  const selectedTtsModel = useAudioStore((s) => s.selectedTtsModel);
  const setSelectedSttModel = useAudioStore((s) => s.setSelectedSttModel);
  const setSelectedTtsModel = useAudioStore((s) => s.setSelectedTtsModel);
  const sttProvider = useAudioStore((s) => s.sttProvider);
  const ttsProvider = useAudioStore((s) => s.ttsProvider);
  const { sttModels, ttsModels } = useAudioModelLists();

  useEffect(() => {
    fetchModels('audio');
  }, [fetchModels]);

  useSelectionSync(sttModels, sttProvider, selectedSttModel, setSelectedSttModel);
  useSelectionSync(ttsModels, ttsProvider, selectedTtsModel, setSelectedTtsModel);
}
