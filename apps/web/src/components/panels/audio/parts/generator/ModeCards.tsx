import { Mic, Volume2 } from 'lucide-react';
import type { AudioMode } from '@/stores/audioStore';

interface ModeCardsProps {
  /** Owned by the panel: the generator's input card and run row follow it. */
  mode: AudioMode;
  setMode: (mode: AudioMode) => void;
}

const MODES = [
  { id: 'stt' as AudioMode, label: 'Speech to Text', hint: 'Transcribe a file or a recording', Icon: Mic },
  { id: 'tts' as AudioMode, label: 'Text to Speech', hint: 'Turn text into a spoken WAV', Icon: Volume2 },
];

/**
 * The two direction cards. The store's `mode` stays the single source of truth —
 * the input card, the run row and the results all follow it.
 */
export function ModeCards({ mode, setMode }: ModeCardsProps) {
  return (
    <div className="grid gap-2.5 sm:grid-cols-2">
      {MODES.map((entry) => {
        const active = mode === entry.id;
        return (
          <button
            key={entry.id}
            type="button"
            aria-label={entry.label}
            aria-pressed={active}
            onClick={() => setMode(entry.id)}
            className={`flex cursor-pointer items-center gap-3 rounded-[14px] border-[1.5px] bg-[var(--bg-1)] px-4 py-3 text-left transition-colors ${
              active
                ? 'border-[var(--accent)] bg-[var(--accent)]/12'
                : 'border-[var(--border-c)] hover:border-[var(--accent)]'
            }`}
          >
            <span className="grid h-[38px] w-[38px] shrink-0 place-items-center rounded-[10px] bg-[var(--accent)] text-white">
              <entry.Icon size={18} />
            </span>
            <span className="min-w-0">
              <span className="block text-[13.5px] font-semibold text-[var(--text-0)]">{entry.label}</span>
              <span className="block text-[12.5px] text-[var(--text-2)]">{entry.hint}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
