import { Mic, Volume2, Trash2 } from 'lucide-react';
import { useAudioStore } from '@/stores/audioStore';
import type { AudioResult } from '@/stores/audioStore';
import { PlayButton } from '../shared/PlayButton';
import { StarButton } from '../shared/StarButton';
import { CopyButton } from '../shared/CopyButton';

/** Current-session results gallery (grid). Reads everything from the store. */
export function ResultList() {
  const mode = useAudioStore((s) => s.mode);
  const transcriptions = useAudioStore((s) => s.transcriptions);
  const syntheses = useAudioStore((s) => s.syntheses);
  const clearTranscriptions = useAudioStore((s) => s.clearTranscriptions);
  const clearSyntheses = useAudioStore((s) => s.clearSyntheses);
  const setSelectedResult = useAudioStore((s) => s.setSelectedResult);

  const results: AudioResult[] =
    mode === 'stt'
      ? transcriptions.map((data) => ({ type: 'transcription', data }))
      : syntheses.map((data) => ({ type: 'synthesis', data }));
  const count = results.length;

  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors flex flex-1 flex-col">
      <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">
          {mode === 'stt' ? <Mic size={14} /> : <Volume2 size={14} />}
          {mode === 'stt' ? 'Transcriptions' : 'Generated Audio'}
        </div>
        <div className="flex items-center gap-1.5">
          <span className="text-xs text-[var(--text-2)]">
            {count} result{count !== 1 ? 's' : ''}
          </span>
          <button
            className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--red)] transition-colors hover:bg-[var(--bg-3)]"
            onClick={mode === 'stt' ? clearTranscriptions : clearSyntheses}
          >
            <Trash2 size={12} />
            Clear
          </button>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto p-3">
        {count === 0 ? (
          <div className="p-10 text-center text-[var(--text-2)]">
            {mode === 'stt' ? (
              <Mic size={40} className="mb-3 opacity-30" />
            ) : (
              <Volume2 size={40} className="mb-3 opacity-30" />
            )}
            <p className="mb-1 text-sm font-semibold">
              {mode === 'stt' ? 'No transcriptions yet' : 'No audio generated yet'}
            </p>
            <p className="text-[13px]">
              {mode === 'stt'
                ? 'Upload or record audio and click Transcribe'
                : 'Enter text and click Synthesize Speech'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-2.5">
            {results.map((result) => (
              <div
                key={result.data.id}
                className="flex flex-col items-stretch rounded-lg border border-[var(--border-c)] p-3"
              >
                {/*
                  The card holds Play/Star/Copy, so the primary action wraps the
                  text and the action row stays a sibling.
                */}
                <button
                  type="button"
                  className="mb-2 cursor-pointer text-left"
                  onClick={() => setSelectedResult(result)}
                >
                  <span className="line-clamp-3 block text-[13px] leading-[1.4]">{result.data.text}</span>
                </button>
                <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-2)]">
                  <span>{result.data.duration.toFixed(1)}s</span>
                  <div className="ml-auto flex gap-0.5">
                    {result.type === 'synthesis' && <PlayButton audioUrl={result.data.audioUrl} id={result.data.id} />}
                    <StarButton id={result.data.id} />
                    <CopyButton text={result.data.text} id={result.data.id} />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
