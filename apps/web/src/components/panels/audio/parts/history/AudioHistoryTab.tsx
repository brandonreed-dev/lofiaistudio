import { useMemo } from 'react';
import { useAudioStore } from '@/stores/audioStore';
import { filterAndSortAudioHistory } from '../../historyFilter';
import { HistoryToolbar } from './HistoryToolbar';
import { HistoryRow } from './HistoryRow';
import { ResultDetail } from './ResultDetail';

/** History tab layout orchestrator: filtered list + detail sidebar. */
export function AudioHistoryTab() {
  const history = useAudioStore((s) => s.history);
  const isStarred = useAudioStore((s) => s.isStarred);
  const getTags = useAudioStore((s) => s.getTags);
  const showStarsOnly = useAudioStore((s) => s.showStarsOnly);
  const searchQuery = useAudioStore((s) => s.searchQuery);
  const sortBy = useAudioStore((s) => s.sortBy);
  const selectedResult = useAudioStore((s) => s.selectedResult);
  const setSelectedResult = useAudioStore((s) => s.setSelectedResult);

  const filteredAndSortedHistory = useMemo(
    () => filterAndSortAudioHistory(history, { searchQuery, sortBy, showStarsOnly, isStarred, getTags }),
    [history, searchQuery, sortBy, showStarsOnly, isStarred, getTags],
  );

  return (
    <div className={`grid gap-3.5 ${selectedResult ? 'grid-cols-[1fr_320px]' : ''}`}>
      <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
        <HistoryToolbar />
        <div className="flex flex-col">
          {filteredAndSortedHistory.length === 0 ? (
            <div className="p-8 text-center text-[var(--text-2)]">
              {searchQuery
                ? 'No results match your search.'
                : 'No audio history yet. Go to the Generator tab to create some.'}
            </div>
          ) : (
            filteredAndSortedHistory.map((result) => (
              <HistoryRow
                key={result.data.id}
                result={result}
                selected={selectedResult?.data.id === result.data.id}
                onSelect={setSelectedResult}
              />
            ))
          )}
        </div>
      </div>
      <ResultDetail />
    </div>
  );
}
