import { Download, Send, Trash2 } from 'lucide-react';
import type { AudioResult } from '@/stores/audioStore';
import type { AudioActions } from '../../hooks/useAudioActions';
import { useAudioPlaybackProgress } from '../../hooks/useAudioPlayback';
import { useAudioWaveform } from '../../hooks/useAudioWaveform';
import { formatAudioDuration, resultMeta, resultTitle, transcriptExport, transcriptLines } from '../../audioHelpers';
import { AudioWaveform } from '../shared/AudioWaveform';
import { CopyButton } from '../shared/CopyButton';
import { PlayButton } from '../shared/PlayButton';

interface AudioResultCardProps {
  result: AudioResult;
  actions: AudioActions;
}

const ACTION =
  'inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors disabled:cursor-not-allowed disabled:opacity-50';
const DESTRUCTIVE =
  'grid h-7 w-7 cursor-pointer place-items-center rounded-md text-[var(--text-2)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--red)]';

/**
 * One result card — a transcript with its rows, or a clip with its waveform.
 *
 * Everything it shows comes from the result itself (its recorded model, its own
 * timing), never from the panel's current selection, so scrolling back through
 * yesterday's results cannot relabel them. The transcript's export button takes
 * its label from `transcriptExport`, which is why it reads "TXT" today and will
 * read "SRT" the day an engine reports segments.
 */
export function AudioResultCard({ result, actions }: AudioResultCardProps) {
  const audioUrl = result.type === 'synthesis' ? result.data.audioUrl : null;
  const peaks = useAudioWaveform(audioUrl);
  const progress = useAudioPlaybackProgress(result.data.id);
  const exported = result.type === 'transcription' ? transcriptExport(result.data) : null;

  return (
    <div className="rounded-2xl border border-[var(--border-c)] bg-[var(--bg-1)] p-3.5 transition-colors">
      <div className="mb-2 flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-[13.5px] font-semibold text-[var(--text-0)]">
          {resultTitle(result)}
        </span>
        {result.type === 'transcription' && result.data.language && (
          <span className="shrink-0 rounded-full bg-[var(--accent)]/12 px-2 py-0.5 text-[11px] font-bold text-[var(--accent)]">
            {result.data.language}
          </span>
        )}
        <span className="shrink-0 text-xs text-[var(--text-2)]">{resultMeta(result)}</span>
      </div>

      {result.type === 'transcription' ? (
        <>
          <div className="mb-2.5 flex flex-col">
            {transcriptLines(result.data).map((line, index) => (
              <div key={index} className="flex gap-2.5 rounded-lg px-1.5 py-1">
                {line.at && <span className="shrink-0 pt-0.5 font-mono text-xs text-[var(--accent)]">{line.at}</span>}
                <span className="text-[13px] leading-[1.5] text-[var(--text-1)]">{line.text}</span>
              </div>
            ))}
          </div>
          <div className="flex items-center gap-1.5">
            <CopyButton text={result.data.text} id={result.data.id} variant="button" />
            {exported && (
              <button
                type="button"
                className={ACTION}
                title={`Download the transcript as .${exported.label.toLowerCase()}`}
                onClick={() => actions.exportTranscript(result.data)}
              >
                <Download size={12} />
                {exported.label}
              </button>
            )}
            <button type="button" className={ACTION} onClick={() => actions.sendToChat(result)}>
              <Send size={12} />
              Chat
            </button>
            <span className="flex-1" />
            <button
              type="button"
              className={DESTRUCTIVE}
              aria-label="Remove this result"
              title="Remove this result"
              onClick={() => actions.remove(result)}
            >
              <Trash2 size={13} />
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="mb-2.5 flex items-center gap-3">
            <PlayButton audioUrl={result.data.audioUrl} id={result.data.id} variant="round" />
            <AudioWaveform peaks={peaks} progress={progress} className="min-w-0 flex-1" />
            <span className="shrink-0 text-xs tabular-nums text-[var(--text-2)]">
              {formatAudioDuration(result.data.duration)}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button type="button" className={ACTION} onClick={() => actions.download(result.data)}>
              <Download size={12} />
              WAV
            </button>
            <button type="button" className={ACTION} onClick={() => actions.reuse(result.data)}>
              Reuse
            </button>
            <button
              type="button"
              className={ACTION}
              disabled={!actions.canSaveToStorage || actions.savingToStorage}
              title={
                actions.canSaveToStorage
                  ? 'Copy this clip into your active Storage source'
                  : 'Add a Storage source to save clips there'
              }
              onClick={() => actions.saveToStorage(result.data)}
            >
              {actions.savingToStorage ? 'Saving…' : 'To Storage'}
            </button>
            <span className="flex-1" />
            <button
              type="button"
              className={DESTRUCTIVE}
              aria-label="Remove this result"
              title="Remove this result"
              onClick={() => actions.remove(result)}
            >
              <Trash2 size={13} />
            </button>
          </div>
        </>
      )}
    </div>
  );
}
