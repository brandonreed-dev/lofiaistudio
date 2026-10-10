import { Mic, Volume2, RefreshCw } from 'lucide-react';
import { useAudioStore } from '@/stores/audioStore';
import { useAppStore } from '@/stores';
import { useAudioModelLists } from '../../hooks/useAudioModels';

interface ActionCardProps {
  onTranscribe: () => void;
  onSynthesize: () => void;
}

/** Run button + execution mode display. */
export function ActionCard({ onTranscribe, onSynthesize }: ActionCardProps) {
  const mode = useAudioStore((s) => s.mode);
  const isProcessing = useAudioStore((s) => s.isProcessing);
  const audioDataUrl = useAudioStore((s) => s.audioDataUrl);
  const text = useAudioStore((s) => s.text);
  const executionMode = useAppStore((s) => s.executionMode);
  const { activeSttModel, activeTtsModel } = useAudioModelLists();

  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors p-3.5">
      <div className="flex items-center justify-between">
        <span className="text-xs text-[var(--text-2)]">Mode: {executionMode}</span>
        <button
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
          onClick={mode === 'stt' ? onTranscribe : onSynthesize}
          disabled={
            isProcessing || (mode === 'stt' ? !audioDataUrl || !activeSttModel : !text.trim() || !activeTtsModel)
          }
        >
          {isProcessing ? (
            <>
              <RefreshCw size={16} className="animate-spin" /> {mode === 'stt' ? 'Transcribing...' : 'Synthesizing...'}
            </>
          ) : (
            <>
              {mode === 'stt' ? <Mic size={16} /> : <Volume2 size={16} />}{' '}
              {mode === 'stt' ? 'Transcribe' : 'Synthesize Speech'}
            </>
          )}
        </button>
      </div>
    </div>
  );
}
