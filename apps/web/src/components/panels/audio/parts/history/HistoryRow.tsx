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
      className={`orch-row${selected ? ' selected' : ''}`}
      onClick={() => onSelect(result)}
    >
      <div className="orch-row-icon">{isTranscription ? <Mic size={14} /> : <Volume2 size={14} />}</div>
      <div className="orch-row-main">
        <div className="orch-row-title">{result.data.text.slice(0, 80)}{result.data.text.length > 80 ? '...' : ''}</div>
        <div className="orch-row-sub">
          {result.data.duration.toFixed(1)}s · {isTranscription ? result.data.audioFileName : result.data.voice}
          {isTranscription && result.data.language && <> · {result.data.language}</>}
        </div>
        {getTags(id).length > 0 && (
          <div style={{ display: 'flex', gap: 4, marginTop: 4 }}>
            {getTags(id).map((tag) => (<span key={tag} className="orch-chip">{tag}</span>))}
          </div>
        )}
      </div>
      <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
        {!isTranscription && result.data.audioUrl && (
          <PlayButton audioUrl={result.data.audioUrl} id={id} />
        )}
        <StarButton id={id} />
        <CopyButton text={result.data.text} id={id} />
      </div>
    </div>
  );
}
