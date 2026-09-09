import { Mic, Volume2 } from 'lucide-react';
import { useAudioStore } from '@/stores/audioStore';

/** STT/TTS mode toggle. Mode state lives in the audio store. */
export function ModeToggle() {
  const mode = useAudioStore((s) => s.mode);
  const setMode = useAudioStore((s) => s.setMode);

  return (
    <div className="orch-card" style={{ padding: '8px 14px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <div style={{ display: 'flex', gap: 1, background: 'var(--bg-3)', borderRadius: 8, padding: 2 }}>
          <button
            className={`orch-btn sm${mode === 'stt' ? '' : ' ghost'}`}
            onClick={() => setMode('stt')}
            style={mode === 'stt' ? { background: 'var(--accent)', color: '#fff' } : undefined}
          >
            <Mic size={14} />Speech to Text
          </button>
          <button
            className={`orch-btn sm${mode === 'tts' ? '' : ' ghost'}`}
            onClick={() => setMode('tts')}
            style={mode === 'tts' ? { background: 'var(--accent)', color: '#fff' } : undefined}
          >
            <Volume2 size={14} />Text to Speech
          </button>
        </div>
      </div>
    </div>
  );
}
