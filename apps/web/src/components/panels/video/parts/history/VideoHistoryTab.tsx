import { useMemo } from 'react';
import { useVideoStore } from '@/stores/videoStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import type { VideoActions } from '../../hooks/useVideoActions';
import { filterAndSortVideoHistory } from '../../videoHistoryFilter';
import { formatClipDuration } from '../../videoParamsHelpers';
import { VideoCard } from '../shared/VideoCard';
import { HistoryToolbar } from './HistoryToolbar';
import { useProjectScope } from '../../../shared/useProjectScope';

/**
 * History tab: the same toolbar as before (search, sort, starred filter, batch
 * download, clear all) over a grid of the shared {@link VideoCard} tiles, which
 * is the mock's layout. The old row list and its inline detail card are gone —
 * the lightbox is where a clip is inspected now, and it is reachable from the
 * generator too.
 */
export function VideoHistoryTab({ actions }: { actions: VideoActions }) {
  const history = useVideoStore((s) => s.history);
  const isStarred = useVideoStore((s) => s.isStarred);
  const getTags = useVideoStore((s) => s.getTags);
  const showStarsOnly = useVideoStore((s) => s.showStarsOnly);
  const searchQuery = useVideoStore((s) => s.searchQuery);
  const sortBy = useVideoStore((s) => s.sortBy);
  const clearHistory = useVideoStore((s) => s.clearHistory);
  const setSelectedVideo = useVideoStore((s) => s.setSelectedVideo);
  const pushToast = useOrchestrationStore((s) => s.pushToast);
  const { isVisible, effectiveScopeId, label } = useProjectScope();

  // A clip is stamped with the project that produced it (see `GeneratedImage.projectId`), so the
  // gallery, its count and the tab badge all narrow to the same list.
  const scoped = useMemo(() => history.filter((video) => isVisible(video)), [history, isVisible]);

  const results = useMemo(
    () => filterAndSortVideoHistory(scoped, { searchQuery, sortBy, showStarsOnly, isStarred, getTags }),
    [scoped, searchQuery, sortBy, showStarsOnly, isStarred, getTags],
  );

  const handleClearAll = () => {
    clearHistory();
    setSelectedVideo(null);
    pushToast('Video history cleared');
  };

  return (
    <div className="flex flex-col gap-3.5">
      <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)]">
        <HistoryToolbar onClearAll={handleClearAll} />
      </div>

      {results.length === 0 ? (
        <p className="py-10 text-center text-[13px] text-[var(--text-2)]">
          {searchQuery
            ? 'No videos match your search.'
            : effectiveScopeId && scoped.length === 0 && history.length > 0
              ? `No clips in ${label}. A clip belongs to the project it was generated in; the rest are in Internal.`
              : history.length > 0
                ? 'No videos match the starred filter.'
                : 'No videos yet — generate one in the Generator tab.'}
        </p>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] items-start gap-3">
          {results.map((video) => (
            <VideoCard
              key={video.id}
              video={video}
              actions={actions}
              caption={`${video.prompt || 'untitled'} · ${formatClipDuration(video.duration)}`}
            />
          ))}
        </div>
      )}
    </div>
  );
}
