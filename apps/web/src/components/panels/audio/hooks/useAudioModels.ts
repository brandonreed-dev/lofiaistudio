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
 * Panel-level audio model wiring: fetches the audio model catalog and
 * auto-selects the first available STT/TTS model when nothing is selected.
 * Call once from the panel root; use {@link useAudioModelLists} in leaves.
 */
export function useAudioModels() {
  const fetchModels = useModelStore((s) => s.fetchModels);
  const selectedSttModel = useAudioStore((s) => s.selectedSttModel);
  const selectedTtsModel = useAudioStore((s) => s.selectedTtsModel);
  const setSelectedSttModel = useAudioStore((s) => s.setSelectedSttModel);
  const setSelectedTtsModel = useAudioStore((s) => s.setSelectedTtsModel);
  const { sttModels, ttsModels } = useAudioModelLists();

  useEffect(() => {
    fetchModels('audio');
  }, [fetchModels]);

  useEffect(() => {
    if (!selectedSttModel && sttModels.length > 0) {
      setSelectedSttModel(sttModels[0].id);
    }
  }, [selectedSttModel, setSelectedSttModel, sttModels]);

  useEffect(() => {
    if (!selectedTtsModel && ttsModels.length > 0) {
      setSelectedTtsModel(ttsModels[0].id);
    }
  }, [selectedTtsModel, setSelectedTtsModel, ttsModels]);
}
