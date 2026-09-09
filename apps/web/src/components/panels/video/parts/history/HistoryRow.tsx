import { Film } from 'lucide-react';
import type { GeneratedVideo } from '@/stores/videoStore';
import { useVideoStore } from '@/stores/videoStore';
import { PlayButton } from '../shared/PlayButton';
import { StarButton } from '../shared/StarButton';

interface HistoryRowProps {
  video: GeneratedVideo;
  selected: boolean;
}

/** One history list row. Selection is written straight to the store. */
export function HistoryRow({ video, selected }: HistoryRowProps) {
  const setSelectedResult = useVideoStore((s) => s.setSelectedResult);

  return (
    <div
      className={`orch-row${selected ? ' active' : ''}`}
      style={{ cursor: 'pointer' }}
      onClick={() => setSelectedResult({ type: 'video', data: video })}
    >
      <div className="orch-row-icon"><Film size={14} /></div>
      <div className="orch-row-main">
        <div className="orch-row-title">{video.prompt.slice(0, 80)}{video.prompt.length > 80 ? '...' : ''}</div>
        <div className="orch-row-sub">{video.duration.toFixed(1)}s</div>
      </div>
      <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
        {video.url && <PlayButton url={video.url} id={video.id} />}
        <StarButton id={video.id} />
      </div>
    </div>
  );
}
