import { Mic, Volume2 } from 'lucide-react';
import { useAudioStore } from '@/stores/audioStore';

/** STT/TTS mode toggle. Mode state lives in the audio store. */
export function ModeToggle() {
  const mode = useAudioStore((s) => s.mode);
  const setMode = useAudioStore((s) => s.setMode);

  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors px-3.5 py-2">
      <div className="flex items-center gap-2">
        <div className="flex gap-0.5 rounded-lg bg-[var(--bg-3)] p-0.5">
          <button
            className={
              mode === 'stt'
                ? 'inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--accent)] px-2.5 text-[12.5px] font-semibold text-white transition-colors'
                : 'inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2.5 text-[12.5px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]'
            }
            onClick={() => setMode('stt')}
          >
            <Mic size={14} />
            Speech to Text
          </button>
          <button
            className={
              mode === 'tts'
                ? 'inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--accent)] px-2.5 text-[12.5px] font-semibold text-white transition-colors'
                : 'inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2.5 text-[12.5px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]'
            }
            onClick={() => setMode('tts')}
          >
            <Volume2 size={14} />
            Text to Speech
          </button>
        </div>
      </div>
    </div>
  );
}
