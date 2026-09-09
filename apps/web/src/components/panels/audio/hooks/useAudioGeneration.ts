import { useCallback } from 'react';
import { transcribeAudio, synthesizeSpeech } from '@/lib/services/audioService';
import { useAudioStore } from '@/stores/audioStore';

/**
 * Generation actions for the audio panel. All network I/O goes through
 * `lib/services/audioService` (JSON contract: `{ modelId, audioData/text, params }`).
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
  const addTranscription = useAudioStore((s) => s.addTranscription);
  const addSynthesis = useAudioStore((s) => s.addSynthesis);
  const setAudioFile = useAudioStore((s) => s.setAudioFile);
  const setAudioDataUrl = useAudioStore((s) => s.setAudioDataUrl);
  const setText = useAudioStore((s) => s.setText);
  const setIsProcessing = useAudioStore((s) => s.setIsProcessing);
  const setErrorMessage = useAudioStore((s) => s.setErrorMessage);

  const transcribe = useCallback(async () => {
    if (!audioDataUrl || !selectedSttModel) return;
    setIsProcessing(true);
    setErrorMessage(null);
    try {
      const result = await transcribeAudio({
        modelId: selectedSttModel,
        audioDataUrl,
        params: { language: params.language || 'auto', translate: params.translate || false },
      });
      addTranscription({
        id: crypto.randomUUID(),
        text: result.text,
        duration: result.duration ?? 0,
        language: result.language,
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
  }, [audioDataUrl, audioFile, selectedSttModel, params.language, params.translate, addTranscription, setAudioFile, setAudioDataUrl, setIsProcessing, setErrorMessage]);

  const synthesize = useCallback(async () => {
    if (!text.trim() || !selectedTtsModel) return;
    setIsProcessing(true);
    setErrorMessage(null);
    try {
      const result = await synthesizeSpeech({
        modelId: selectedTtsModel,
        text,
        params: {
          speed: params.speed || 1.0,
          pitch: params.pitch || 1.0,
          outputFormat: params.outputFormat || 'wav',
        },
      });
      addSynthesis({
        id: crypto.randomUUID(),
        text,
        voice: result.voice || 'default',
        duration: result.duration ?? 0,
        audioUrl: result.audioUrl || result.audioFile,
        timestamp: new Date(),
      });
      setText('');
    } catch (err) {
      console.error('Synthesis error:', err);
      setErrorMessage(err instanceof Error ? err.message : 'Synthesis failed');
    } finally {
      setIsProcessing(false);
    }
  }, [text, selectedTtsModel, params.speed, params.pitch, params.outputFormat, addSynthesis, setText, setIsProcessing, setErrorMessage]);

  return { transcribe, synthesize };
}
