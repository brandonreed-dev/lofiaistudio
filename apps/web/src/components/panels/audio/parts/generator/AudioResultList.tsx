import { Trash2 } from 'lucide-react';
import { useAppDialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/feedback';
import { useAudioStore, type AudioResult } from '@/stores/audioStore';
import type { AudioActions } from '../../hooks/useAudioActions';
import { AudioResultCard } from './AudioResultCard';

interface AudioResultListProps {
  actions: AudioActions;
}

const GHOST_DANGER =
  'inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--red)] transition-colors hover:bg-[var(--bg-3)]';

/**
 * Current-session results for the active direction.
 *
 * Reads everything from the store, so the list follows the mode toggle on its
 * own. `Clear` asks first: it wipes the session list, and for a recording that
 * was never saved anywhere else a mis-click is unrecoverable.
 */
export function AudioResultList({ actions }: AudioResultListProps) {
  const mode = useAudioStore((s) => s.mode);
  const transcriptions = useAudioStore((s) => s.transcriptions);
  const syntheses = useAudioStore((s) => s.syntheses);
  const clearTranscriptions = useAudioStore((s) => s.clearTranscriptions);
  const clearSyntheses = useAudioStore((s) => s.clearSyntheses);
  const setSelectedResult = useAudioStore((s) => s.setSelectedResult);
  const { dialog, confirm } = useAppDialog();

  const isStt = mode === 'stt';
  const results: AudioResult[] = isStt
    ? transcriptions.map((data) => ({ type: 'transcription', data }))
    : syntheses.map((data) => ({ type: 'synthesis', data }));

  const handleClear = async () => {
    const confirmed = await confirm({
      title: `Clear ${isStt ? 'transcriptions' : 'generated audio'}?`,
      message: 'This clears the list for this session. Anything you starred is still in History.',
      confirmLabel: 'Clear',
      danger: true,
    });
    if (!confirmed) return;
    if (isStt) clearTranscriptions();
    else clearSyntheses();
    setSelectedResult(null);
  };

  return (
    <div className="flex flex-1 flex-col">
      {dialog}
      <div className="mb-2.5 flex items-center gap-2">
        <h3 className="text-sm font-semibold text-[var(--text-0)]">{isStt ? 'Transcriptions' : 'Generated audio'}</h3>
        <span className="text-xs text-[var(--text-2)]">
          {results.length} result{results.length === 1 ? '' : 's'}
        </span>
        <span className="flex-1" />
        {results.length > 0 && (
          <button type="button" className={GHOST_DANGER} onClick={() => void handleClear()}>
            <Trash2 size={12} />
            Clear
          </button>
        )}
      </div>

      {results.length === 0 ? (
        <EmptyState
          title={isStt ? 'No transcriptions yet' : 'No audio yet'}
          subtitle={isStt ? 'Record or drop an audio file, then Transcribe.' : 'Enter text and Synthesize speech.'}
        />
      ) : (
        <div className="flex flex-col gap-2.5">
          {results.map((result) => (
            <AudioResultCard key={result.data.id} result={result} actions={actions} />
          ))}
        </div>
      )}
    </div>
  );
}
