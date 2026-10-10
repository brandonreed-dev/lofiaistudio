import { Mic, Volume2 } from 'lucide-react';
import type { AudioResult } from '@/stores/audioStore';
import { useAudioStore } from '@/stores/audioStore';
import { PlayButton } from '../shared/PlayButton';
import { StarButton } from '../shared/StarButton';
import { CopyButton } from '../shared/CopyButton';

interface HistoryRowProps {
  result: AudioResult;
  selected: boolean;
  onSelect: (result: AudioResult) => void;
}

/** One history list row. Tags render beneath the subtitle. */
export function HistoryRow({ result, selected, onSelect }: HistoryRowProps) {
  const getTags = useAudioStore((s) => s.getTags);
  const id = result.data.id;
  const isTranscription = result.type === 'transcription';

  return (
    <div
      className={
        selected
          ? 'flex items-center gap-3 border-b border-[var(--border-c)] px-4 py-3 transition-colors hover:bg-[var(--bg-2)] last:border-b-0 bg-[var(--bg-2)]'
          : 'flex items-center gap-3 border-b border-[var(--border-c)] px-4 py-3 transition-colors hover:bg-[var(--bg-2)] last:border-b-0'
      }
    >
      {/* The row carries Play/Star/Copy, so the primary action wraps icon + text. */}
      <button
        type="button"
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left"
        onClick={() => onSelect(result)}
      >
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-3)] text-[var(--text-1)]">
          {isTranscription ? <Mic size={14} /> : <Volume2 size={14} />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-[13.5px] font-semibold">
            {result.data.text.slice(0, 80)}
            {result.data.text.length > 80 ? '...' : ''}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-2)]">
            {result.data.duration.toFixed(1)}s · {isTranscription ? result.data.audioFileName : result.data.voice}
            {isTranscription && result.data.language && <> · {result.data.language}</>}
          </div>
          {getTags(id).length > 0 && (
            <div className="mt-1 flex gap-1">
              {getTags(id).map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-c)] bg-[var(--bg-3)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-1)]"
                >
                  {tag}
                </span>
              ))}
            </div>
          )}
        </div>
      </button>
      <div className="flex items-center gap-1">
        {!isTranscription && result.data.audioUrl && <PlayButton audioUrl={result.data.audioUrl} id={id} />}
        <StarButton id={id} />
        <CopyButton text={result.data.text} id={id} />
      </div>
    </div>
  );
}
