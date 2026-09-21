import { useMemo } from 'react';
import { useVideoStore, type GeneratedVideo } from '@/stores/videoStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { filterAndSortVideoHistory } from '../../videoHistoryFilter';
import { HistoryToolbar } from './HistoryToolbar';
import { HistoryRow } from './HistoryRow';
import { ResultDetail } from './ResultDetail';

/** History tab: generation history list + detail sidebar. */
export function VideoHistoryTab({ onLoadVideoConfig }: { onLoadVideoConfig: (video: GeneratedVideo) => void }) {
  const history = useVideoStore((s) => s.history);
  const isStarred = useVideoStore((s) => s.isStarred);
  const getTags = useVideoStore((s) => s.getTags);
  const showStarsOnly = useVideoStore((s) => s.showStarsOnly);
  const searchQuery = useVideoStore((s) => s.searchQuery);
  const sortBy = useVideoStore((s) => s.sortBy);
  const selectedResult = useVideoStore((s) => s.selectedResult);
  const setSelectedResult = useVideoStore((s) => s.setSelectedResult);
  const clearHistory = useVideoStore((s) => s.clearHistory);
  const pushToast = useOrchestrationStore((s) => s.pushToast);

  const filteredAndSortedHistory = useMemo(
    () => filterAndSortVideoHistory(history, { searchQuery, sortBy, showStarsOnly, isStarred, getTags }),
    [history, searchQuery, sortBy, showStarsOnly, isStarred, getTags]
  );

  const handleClearAll = () => {
    clearHistory();
    setSelectedResult(null);
    pushToast('Video history cleared');
  };

  return (
    <div className="orch-grid" style={{ gridTemplateColumns: selectedResult ? '1fr 320px' : '1fr', gap: 14 }}>
      <div className="orch-card">
        <HistoryToolbar onClearAll={handleClearAll} />
        <div className="orch-list">
          {filteredAndSortedHistory.length === 0 ? (
            <div style={{ padding: 32, textAlign: 'center', color: 'var(--text-2)' }}>
              {searchQuery ? 'No videos match your search.' : 'No videos generated yet.'}
            </div>
          ) : filteredAndSortedHistory.map((video) => (
            <HistoryRow
              key={video.id}
              video={video}
              selected={selectedResult?.data.id === video.id}
            />
          ))}
        </div>
      </div>
      <ResultDetail onLoadVideoConfig={onLoadVideoConfig} />
    </div>
  );
}
