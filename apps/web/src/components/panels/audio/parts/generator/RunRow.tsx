import { Mic, RefreshCw, Volume2 } from 'lucide-react';
import { useAppStore } from '@/stores';
import { useAudioStore } from '@/stores/audioStore';
import { useAudioModelLists } from '../../hooks/useAudioModels';
import { runModeCopy } from '../../audioHelpers';

interface RunRowProps {
  onTranscribe: () => void;
  onSynthesize: () => void;
}

/**
 * The run row: what the studio is about to do, and the button that does it.
 *
 * The caption comes from `runModeCopy`, so a cloud execution mode cannot keep
 * claiming nothing leaves the machine. The button is disabled for exactly the
 * reasons the request would fail — no clip or model for speech, no text or model
 * for spoken audio — which is what the old card did, minus the duplicated model
 * lookups.
 */
export function RunRow({ onTranscribe, onSynthesize }: RunRowProps) {
  const mode = useAudioStore((s) => s.mode);
  const isProcessing = useAudioStore((s) => s.isProcessing);
  const audioDataUrl = useAudioStore((s) => s.audioDataUrl);
  const text = useAudioStore((s) => s.text);
  const executionMode = useAppStore((s) => s.executionMode);
  const { activeSttModel, activeTtsModel } = useAudioModelLists();

  const isStt = mode === 'stt';
  const ready = isStt ? Boolean(audioDataUrl && activeSttModel) : Boolean(text.trim() && activeTtsModel);

  return (
    <div className="flex items-center gap-2.5 rounded-2xl border border-[var(--border-c)] bg-[var(--bg-1)] px-4 py-3 transition-colors">
      <span className="text-xs text-[var(--text-2)]">{runModeCopy(executionMode)}</span>
      <span className="flex-1" />
      <button
        type="button"
        className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff] disabled:cursor-not-allowed disabled:opacity-50"
        onClick={isStt ? onTranscribe : onSynthesize}
        disabled={isProcessing || !ready}
      >
        {isProcessing ? (
          <RefreshCw size={16} className="animate-spin" />
        ) : isStt ? (
          <Mic size={16} />
        ) : (
          <Volume2 size={16} />
        )}
        {isProcessing ? (isStt ? 'Transcribing…' : 'Synthesizing…') : isStt ? 'Transcribe' : 'Synthesize speech'}
        {!isProcessing && <span className="text-[11px] opacity-70">Ctrl+↵</span>}
      </button>
    </div>
  );
}
