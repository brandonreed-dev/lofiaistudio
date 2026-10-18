import { useNavigate } from 'react-router-dom';
import { useAudioStore, type AudioResult, type SynthesisResult, type TranscriptionResult } from '@/stores/audioStore';
import { useChatStore } from '@/stores/chatStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { synthesisFilename, transcriptExport } from '../audioHelpers';
import { downloadAudio, downloadText } from './useAudioDownloads';
import { useAudioSaveToStorage } from './useAudioSaveToStorage';

/**
 * Everything the panel does *to* a result, in one place.
 *
 * The generator's result cards and the history rows offer the same actions, so
 * they share one hook rather than two near-copies — the same reasoning as
 * `useImageActions`. Called once at the panel root and handed down as a single
 * typed object, so the storage lookup and the chat prefill exist once rather
 * than once per card.
 */
export interface AudioActions {
  /** Restore a synthesis's text and speed into the generator. */
  reuse: (result: SynthesisResult) => void;
  /** Download a generated clip as WAV. */
  download: (result: SynthesisResult) => void;
  /** Download a transcript — a real `.srt` when it is timed, `.txt` otherwise. */
  exportTranscript: (result: TranscriptionResult) => void;
  /** Download the text currently in the text-to-speech box. */
  saveText: (text: string) => void;
  /** Copy a generated clip into a Storage source. */
  saveToStorage: (result: SynthesisResult) => void;
  /** Add a result's text to the Chat composer and open the Chat panel. */
  sendToChat: (result: AudioResult) => void;
  /** Drop a result from the session history. */
  remove: (result: AudioResult) => void;
  savingToStorage: boolean;
  canSaveToStorage: boolean;
}

export function useAudioActions(): AudioActions {
  const navigate = useNavigate();
  const setText = useAudioStore((s) => s.setText);
  const setMode = useAudioStore((s) => s.setMode);
  const setParams = useAudioStore((s) => s.setParams);
  const removeFromHistory = useAudioStore((s) => s.removeFromHistory);
  const selectedResult = useAudioStore((s) => s.selectedResult);
  const setSelectedResult = useAudioStore((s) => s.setSelectedResult);
  const setInput = useChatStore((s) => s.setInput);
  const pushToast = useOrchestrationStore((s) => s.pushToast);
  const storage = useAudioSaveToStorage();

  return {
    reuse: (result) => {
      setMode('tts');
      setText(result.text);
      if (result.speed !== undefined) setParams({ speed: result.speed });
      pushToast('Text restored into the generator');
    },

    download: (result) => downloadAudio(result.audioUrl, synthesisFilename(result)),

    exportTranscript: (result) => {
      const exported = transcriptExport(result);
      downloadText(
        exported.content,
        exported.filename,
        exported.label === 'SRT' ? 'application/x-subrip' : 'text/plain',
      );
      pushToast(`Exported ${exported.filename}`);
    },

    saveText: (text) => {
      if (!text.trim()) return;
      downloadText(text, `speech-${new Date().toISOString().slice(0, 10)}.txt`);
      pushToast('Text saved');
    },

    saveToStorage: (result) =>
      void storage.save({ id: result.id, url: result.audioUrl, filename: synthesisFilename(result) }),

    sendToChat: (result) => {
      const text = result.data.text.trim();
      if (!text) return;
      // Read the draft from the store rather than subscribing to it: the panel
      // must not re-render on every keystroke in the Chat composer. An existing
      // draft is appended to, never replaced.
      const draft = useChatStore.getState().input.trim();
      setInput(draft ? `${draft}\n\n${text}` : text);
      pushToast('Added to the Chat composer');
      navigate('/text');
    },

    remove: (result) => {
      removeFromHistory(result.data.id);
      if (selectedResult?.data.id === result.data.id) setSelectedResult(null);
      pushToast('Removed from history');
    },

    savingToStorage: storage.saving,
    canSaveToStorage: storage.canSave,
  };
}
