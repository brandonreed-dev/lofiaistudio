import { useCallback } from 'react';
import { defined, newId, type AudioModel } from '@lofiaistudio/shared';
import { useModels } from '@/lib/queries/models';
import { transcribeAudio, synthesizeSpeech } from '@/lib/services/audioService';
import { useAudioStore } from '@/stores/audioStore';
import { voiceForModel } from './useAudioModels';

/**
 * Generation actions for the audio panel. All network I/O goes through
 * `lib/services/audioService` (JSON contract: `{ modelId, audioData/text, params, runtime }`).
 * `isProcessing` and `errorMessage` live in the store so the recorder, the
 * action card, and the error banner can share them without prop drilling.
 */
export function useAudioGeneration() {
  const audioFile = useAudioStore((s) => s.audioFile);
  const audioDataUrl = useAudioStore((s) => s.audioDataUrl);
  const text = useAudioStore((s) => s.text);
  const params = useAudioStore((s) => s.params);
  const selectedSttModel = useAudioStore((s) => s.selectedSttModel);
  const selectedTtsModel = useAudioStore((s) => s.selectedTtsModel);
  const sttProvider = useAudioStore((s) => s.sttProvider);
  const ttsProvider = useAudioStore((s) => s.ttsProvider);
  const { data: audioModels = [] } = useModels('audio');
  const addTranscription = useAudioStore((s) => s.addTranscription);
  const addSynthesis = useAudioStore((s) => s.addSynthesis);
  const setAudioFile = useAudioStore((s) => s.setAudioFile);
  const setAudioDataUrl = useAudioStore((s) => s.setAudioDataUrl);
  const setText = useAudioStore((s) => s.setText);
  const setIsProcessing = useAudioStore((s) => s.setIsProcessing);
  const setErrorMessage = useAudioStore((s) => s.setErrorMessage);

  /**
   * Runtime that serves a request, paired with the model the request names.
   *
   * The picked provider wins only while it owns that model. A stale id from
   * another runtime (e.g. a Qwen3 model left selected after the panel switched
   * to the built-in engine) would otherwise be looked up on the wrong runtime and
   * fail as "model not found", so the model's own runtime is used instead — the
   * only pairing the server can resolve.
   */
  const runtimeFor = useCallback(
    (provider: string | null, modelId: string | null) => {
      const owner = audioModels.find((model) => model.id === modelId)?.runtime ?? null;
      if (provider && owner && owner !== provider) return owner;
      return provider ?? owner;
    },
    [audioModels],
  );

  const transcribe = useCallback(async () => {
    if (!audioDataUrl || !selectedSttModel) return;
    setIsProcessing(true);
    setErrorMessage(null);
    try {
      const runtime = runtimeFor(sttProvider, selectedSttModel);
      const result = await transcribeAudio({
        modelId: selectedSttModel,
        audioDataUrl,
        params: {
          language: params.language || 'auto',
          translate: params.translate || false,
          // Only the built-in transformers.js engine runs ONNX locally, so it is
          // the only runtime that reads `device`.
          ...(runtime === 'transformers' ? { device: params.device } : {}),
        },
        runtime,
      });
      addTranscription({
        id: newId(),
        text: result.text,
        duration: result.duration ?? 0,
        ...defined('language', result.language),
        // Recorded at generation time: by the time this is read back from history
        // the panel's selection may have moved on, so the model cannot be looked
        // up later. `segments` rides along when an engine reports timing.
        ...defined('modelId', selectedSttModel ?? undefined),
        ...defined('modelName', audioModels.find((candidate) => candidate.id === selectedSttModel)?.name),
        ...defined('segments', result.segments),
        audioFileName: audioFile?.name ?? 'recording.wav',
        timestamp: new Date(),
      });
      setAudioFile(null);
      setAudioDataUrl(null);
    } catch (err) {
      console.error('Transcription error:', err);
      setErrorMessage(err instanceof Error ? err.message : 'Transcription failed');
    } finally {
      setIsProcessing(false);
    }
  }, [
    audioDataUrl,
    audioFile,
    selectedSttModel,
    sttProvider,
    runtimeFor,
    audioModels,
    params.language,
    params.translate,
    params.device,
    addTranscription,
    setAudioFile,
    setAudioDataUrl,
    setIsProcessing,
    setErrorMessage,
  ]);

  const synthesize = useCallback(async () => {
    if (!text.trim() || !selectedTtsModel) return;
    setIsProcessing(true);
    setErrorMessage(null);
    try {
      const runtime = runtimeFor(ttsProvider, selectedTtsModel);
      const activeModel = (audioModels as AudioModel[]).find((model) => model.id === selectedTtsModel) ?? null;
      // Only a pack the selected model advertises may travel. This is the same
      // rule as `useVoiceSync`, applied at request time too: a stale Kokoro voice
      // must never reach a model that has no voice packs.
      const voice = voiceForModel(activeModel, params.voice);
      const result = await synthesizeSpeech({
        modelId: selectedTtsModel,
        text,
        params: {
          speed: params.speed || 1.0,
          pitch: params.pitch || 1.0,
          outputFormat: params.outputFormat || 'wav',
          // Only the built-in transformers.js engine runs ONNX locally, so it is
          // the only runtime that reads `device`.
          ...(runtime === 'transformers' ? { device: params.device } : {}),
          // The model's own voice pack (Kokoro/Supertonic/SpeechT5); models with
          // no packs never receive one.
          ...(voice ? { voice } : {}),
        },
        runtime,
      });
      addSynthesis({
        id: newId(),
        text,
        voice: result.voice || 'default',
        duration: result.duration ?? 0,
        audioUrl: result.audioUrl || result.audioFile,
        timestamp: new Date(),
        // Recorded at generation time (see `addTranscription`), so the card can
        // show `model · speed×` and "Reuse" can restore the same speed.
        ...defined('modelId', selectedTtsModel ?? undefined),
        ...defined('modelName', audioModels.find((candidate) => candidate.id === selectedTtsModel)?.name),
        ...defined('speed', params.speed || 1.0),
      });
      setText('');
    } catch (err) {
      console.error('Synthesis error:', err);
      setErrorMessage(err instanceof Error ? err.message : 'Synthesis failed');
    } finally {
      setIsProcessing(false);
    }
  }, [
    text,
    selectedTtsModel,
    ttsProvider,
    runtimeFor,
    audioModels,
    params.speed,
    params.pitch,
    params.outputFormat,
    params.device,
    // The voice is a request parameter too: without it in this list, a voice picked
    // after mount would never reach the wire (the callback closes over `params`).
    params.voice,
    addSynthesis,
    setText,
    setIsProcessing,
    setErrorMessage,
  ]);

  return { transcribe, synthesize };
}
