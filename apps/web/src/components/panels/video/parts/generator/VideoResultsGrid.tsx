import { Download, Star } from 'lucide-react';
import { defined } from '@lofiaistudio/shared';
import { useVideoStore } from '@/stores/videoStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import type { VideoActions } from '../../hooks/useVideoActions';
import { batchDownloadVideos } from '../../hooks/useVideoDownloads';
import { VideoCard } from '../shared/VideoCard';
import { VideoEmptyState } from './VideoEmptyState';
import { VideoGeneratingTile } from './VideoGeneratingTile';

interface VideoResultsGridProps {
  actions: VideoActions;
  /** The empty state's starter cards fill the prompt box. */
  onPickExample: (prompt: string) => void;
}

const TOOL_BUTTON =
  'inline-flex cursor-pointer items-center gap-1 rounded-md border border-transparent bg-transparent px-2 py-1 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]';

/**
 * The generator's result area: the empty state, the in-flight tile and the grid
 * of rendered clips. It replaces the old card-wrapped gallery so the mock's
 * full-width grid fits, and keeps the gallery's capabilities — the starred
 * filter and batch download — as a compact row above it.
 */
export function VideoResultsGrid({ actions, onPickExample }: VideoResultsGridProps) {
  const videos = useVideoStore((s) => s.videos);
  const isGenerating = useVideoStore((s) => s.isGenerating);
  const params = useVideoStore((s) => s.params);
  const isStarred = useVideoStore((s) => s.isStarred);
  const showStarsOnly = useVideoStore((s) => s.showStarsOnly);
  const setShowStarsOnly = useVideoStore((s) => s.setShowStarsOnly);
  const pushToast = useOrchestrationStore((s) => s.pushToast);

  if (videos.length === 0 && !isGenerating) return <VideoEmptyState onPick={onPickExample} />;

  const starredCount = videos.filter((video) => isStarred(video.id)).length;
  const visible = showStarsOnly ? videos.filter((video) => isStarred(video.id)) : videos;

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-2)]">
        <span>
          {visible.length} video{visible.length === 1 ? '' : 's'}
        </span>
        {starredCount > 0 && (
          <button
            type="button"
            aria-pressed={showStarsOnly}
            onClick={() => setShowStarsOnly(!showStarsOnly)}
            className={
              showStarsOnly
                ? 'inline-flex cursor-pointer items-center gap-1 rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 py-1 text-xs font-semibold text-[var(--text-0)]'
                : TOOL_BUTTON
            }
          >
            <Star size={12} />
            Starred
          </button>
        )}
        <span className="flex-1" />
        <button
          type="button"
          className={TOOL_BUTTON}
          disabled={visible.length === 0}
          onClick={() => void batchDownloadVideos(visible, pushToast)}
        >
          <Download size={12} />
          Batch
        </button>
      </div>

      {visible.length === 0 ? (
        <p className="py-8 text-center text-xs text-[var(--text-2)]">No starred videos yet.</p>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] items-start gap-3">
          {isGenerating && (
            <VideoGeneratingTile
              {...defined('width', params.width)}
              {...defined('height', params.height)}
              {...defined('frames', params.frames)}
            />
          )}
          {visible.map((video) => (
            <VideoCard key={video.id} video={video} actions={actions} />
          ))}
        </div>
      )}
    </div>
  );
}
