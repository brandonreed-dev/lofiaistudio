import { useEffect, useMemo } from 'react';
import { useModels } from '@/lib/queries/models';
import type { AudioModel, AudioParams, Patch } from '@lofiaistudio/shared';
import { useAudioStore } from '@/stores/audioStore';

/** Derives the STT/TTS model lists and the active models from the stores. */
export function useAudioModelLists() {
  const { data: audioModels = [] } = useModels('audio');
  const selectedSttModel = useAudioStore((s) => s.selectedSttModel);
  const selectedTtsModel = useAudioStore((s) => s.selectedTtsModel);

  return useMemo(() => {
    const list = audioModels as AudioModel[];
    const sttModels = list.filter((model) => model.type === 'stt');
    const ttsModels = list.filter((model) => model.type === 'tts');
    return {
      sttModels,
      ttsModels,
      activeSttModel: sttModels.find((model) => model.id === selectedSttModel) ?? null,
      activeTtsModel: ttsModels.find((model) => model.id === selectedTtsModel) ?? null,
    };
  }, [audioModels, selectedSttModel, selectedTtsModel]);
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
  const resolvable = models.some((model) => model.id === selected && (!provider || model.runtime === provider));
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
 * The voice a model can actually speak with.
 *
 * A model with no voice packs ignores the parameter entirely; a stale name is
 * replaced by the model's first pack. Exported so the generation hook can apply
 * the same rule at request time, not only when the selection effect runs.
 */
export function voiceForModel(model: AudioModel | null, voice: string | undefined): string | undefined {
  const voices = model?.voices ?? [];
  if (voices.length === 0) return undefined;
  return voice && voices.includes(voice) ? voice : voices[0];
}

/**
 * Keeps the chosen voice valid for the selected TTS model.
 *
 * A voice belongs to the *model* (Kokoro's or Supertonic's `<voice>.bin` packs),
 * so switching models can leave a name behind that the new one does not have —
 * which the server refuses. A model with no packs clears the value instead of
 * keeping it: a leftover Kokoro name must never be resolved against a different
 * family's voice directory.
 *
 * This runs at the panel root rather than in the parameters rail, because the rail
 * can be closed — a request must never carry a voice the selected model lacks.
 */
function useVoiceSync(
  model: AudioModel | null,
  voice: string | undefined,
  setParams: (patch: Patch<AudioParams>) => void,
) {
  useEffect(() => {
    const next = voiceForModel(model, voice);
    if (next !== voice) setParams({ voice: next });
  }, [model, voice, setParams]);
}

/**
 * Panel-level audio model wiring: fetches the audio model catalog, keeps each
 * direction's selection valid for the chosen provider, and picks a model as soon
 * as the catalog (or a freshly downloaded model) provides one.
 * Call once from the panel root; use {@link useAudioModelLists} in leaves.
 */
export function useAudioModels() {
  const selectedSttModel = useAudioStore((s) => s.selectedSttModel);
  const selectedTtsModel = useAudioStore((s) => s.selectedTtsModel);
  const setSelectedSttModel = useAudioStore((s) => s.setSelectedSttModel);
  const setSelectedTtsModel = useAudioStore((s) => s.setSelectedTtsModel);
  const sttProvider = useAudioStore((s) => s.sttProvider);
  const ttsProvider = useAudioStore((s) => s.ttsProvider);
  const voice = useAudioStore((s) => s.params.voice);
  const setParams = useAudioStore((s) => s.setParams);
  const { sttModels, ttsModels, activeTtsModel } = useAudioModelLists();

  useSelectionSync(sttModels, sttProvider, selectedSttModel, setSelectedSttModel);
  useSelectionSync(ttsModels, ttsProvider, selectedTtsModel, setSelectedTtsModel);
  useVoiceSync(activeTtsModel, voice, setParams);
}
