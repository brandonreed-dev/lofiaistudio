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
      className={
        selected
          ? 'flex items-center gap-3 border-b border-[var(--border-c)] px-4 py-3 transition-colors hover:bg-[var(--bg-2)] last:border-b-0 bg-[var(--bg-2)]'
          : 'flex items-center gap-3 border-b border-[var(--border-c)] px-4 py-3 transition-colors hover:bg-[var(--bg-2)] last:border-b-0'
      }
    >
      {/* The row carries Play/Star, so the primary action wraps icon + text. */}
      <button
        type="button"
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left"
        onClick={() => setSelectedResult({ type: 'video', data: video })}
      >
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-3)] text-[var(--text-1)]">
          <Film size={14} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-[13.5px] font-semibold">
            {video.prompt.slice(0, 80)}
            {video.prompt.length > 80 ? '...' : ''}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-2)]">
            {video.duration.toFixed(1)}s
          </div>
        </div>
      </button>
      <div className="flex items-center gap-1">
        {video.url && <PlayButton url={video.url} id={video.id} />}
        <StarButton id={video.id} />
      </div>
    </div>
  );
}
