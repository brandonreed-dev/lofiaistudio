import { Mic, RotateCcw, Send, Volume2 } from 'lucide-react';
import { useAudioStore, type AudioResult } from '@/stores/audioStore';
import type { AudioActions } from '../../hooks/useAudioActions';
import { dayBucket, formatAudioDuration, resultSubtitle, resultTitle } from '../../audioHelpers';
import { CopyButton } from '../shared/CopyButton';
import { PlayButton } from '../shared/PlayButton';

interface HistoryRowProps {
  result: AudioResult;
  selected: boolean;
  onSelect: (result: AudioResult) => void;
  actions: AudioActions;
}

const ACTION =
  'inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors';

/**
 * One history list row: what it was, how long it ran, when it happened, and what
 * can be done with it.
 *
 * `Reuse` appears only for a synthesis — a transcription's source audio is never
 * persisted (only its text is), so those rows offer `Copy` rather than a button
 * that would restore nothing. `Chat` is on both, because both have text.
 */
export function HistoryRow({ result, selected, onSelect, actions }: HistoryRowProps) {
  const getTags = useAudioStore((s) => s.getTags);
  const isTranscription = result.type === 'transcription';
  const tags = getTags(result.data.id);

  return (
    <div
      className={`flex items-center gap-3 border-b border-[var(--border-c)] px-4 py-3 transition-colors last:border-b-0 hover:bg-[var(--bg-2)] ${
        selected ? 'bg-[var(--bg-2)]' : ''
      }`}
    >
      {/* The row carries its own actions, so the primary action wraps icon + text. */}
      <button
        type="button"
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left"
        onClick={() => onSelect(result)}
      >
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-[var(--accent)]/12 text-[var(--accent)]">
          {isTranscription ? <Mic size={14} /> : <Volume2 size={14} />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13.5px] font-semibold text-[var(--text-0)]">{resultTitle(result)}</span>
          <span className="block truncate text-xs text-[var(--text-2)]">{resultSubtitle(result)}</span>
          {tags.length > 0 && (
            <span className="mt-1 flex flex-wrap gap-1">
              {tags.map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center rounded-full border border-[var(--border-c)] bg-[var(--bg-3)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-1)]"
                >
                  {tag}
                </span>
              ))}
            </span>
          )}
        </span>
      </button>

      <span className="shrink-0 text-xs tabular-nums text-[var(--text-2)]">
        {formatAudioDuration(result.data.duration)} · {dayBucket(result.data.timestamp)}
      </span>

      <div className="flex shrink-0 items-center gap-1">
        {isTranscription ? (
          <CopyButton text={result.data.text} id={result.data.id} />
        ) : (
          <button type="button" className={ACTION} onClick={() => actions.reuse(result.data)}>
            <RotateCcw size={12} />
            Reuse
          </button>
        )}
        <button type="button" className={ACTION} onClick={() => actions.sendToChat(result)}>
          <Send size={12} />
          Chat
        </button>
        {!isTranscription && result.data.audioUrl && <PlayButton audioUrl={result.data.audioUrl} id={result.data.id} />}
      </div>
    </div>
  );
}
