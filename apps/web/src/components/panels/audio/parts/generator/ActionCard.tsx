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
    <div className="orch-card" style={{ padding: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span style={{ fontSize: 12, color: 'var(--text-2)' }}>Mode: {executionMode}</span>
        <button
          className="orch-btn primary"
          onClick={mode === 'stt' ? onTranscribe : onSynthesize}
          disabled={isProcessing || (mode === 'stt' ? !audioDataUrl || !activeSttModel : !text.trim() || !activeTtsModel)}
        >
          {isProcessing ? (
            <><RefreshCw size={16} className="animate-spin" /> {mode === 'stt' ? 'Transcribing...' : 'Synthesizing...'}</>
          ) : (
            <>{mode === 'stt' ? <Mic size={16} /> : <Volume2 size={16} />} {mode === 'stt' ? 'Transcribe' : 'Synthesize Speech'}</>
          )}
        </button>
      </div>
    </div>
  );
}
