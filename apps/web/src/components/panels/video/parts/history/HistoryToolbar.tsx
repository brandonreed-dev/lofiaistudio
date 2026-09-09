import { Film, Search, ArrowUpDown, Download, Star, Trash2 } from 'lucide-react';
import { useVideoStore } from '@/stores/videoStore';
import { batchDownloadVideos } from '../../hooks/useVideoDownloads';

/**
 * History card header + search/sort controls and bulk actions
 * (batch download, clear all). Fully store-driven.
 */
export function HistoryToolbar({ onClearAll }: { onClearAll: () => void }) {
  const history = useVideoStore((s) => s.history);
  const isStarred = useVideoStore((s) => s.isStarred);
  const showStarsOnly = useVideoStore((s) => s.showStarsOnly);
  const setShowStarsOnly = useVideoStore((s) => s.setShowStarsOnly);
  const searchQuery = useVideoStore((s) => s.searchQuery);
  const setSearchQuery = useVideoStore((s) => s.setSearchQuery);
  const sortBy = useVideoStore((s) => s.sortBy);
  const setSortBy = useVideoStore((s) => s.setSortBy);

  const targets = showStarsOnly ? history.filter((v) => isStarred(v.id)) : history;

  return (
    <>
      <div className="orch-card-header">
        <div className="orch-card-title"><Film size={14} />Video History</div>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          {history.some((v) => isStarred(v.id)) && (
            <button className={`orch-btn xs${showStarsOnly ? '' : ' ghost'}`} onClick={() => setShowStarsOnly(!showStarsOnly)}><Star size={12} />Starred</button>
          )}
          {history.length > 0 && (
            <>
              <button className="orch-btn xs ghost" onClick={() => void batchDownloadVideos(targets)}><Download size={12} />Batch</button>
              <button className="orch-btn xs ghost" onClick={onClearAll}><Trash2 size={12} />Clear All</button>
            </>
          )}
        </div>
      </div>
      {history.length > 0 && (
        <div style={{ padding: '8px 14px', borderBottom: '1px solid var(--border-c)', display: 'flex', gap: 8 }}>
          <div style={{ flex: 1, position: 'relative' }}>
            <Search size={12} style={{ position: 'absolute', left: 8, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-2)' }} />
            <input className="orch-input" style={{ paddingLeft: 28, width: '100%' }} placeholder="Search..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} />
          </div>
          <select className="orch-select" value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)}>
            <option value="newest">Newest</option>
            <option value="oldest">Oldest</option>
            <option value="duration-asc">Duration asc</option>
            <option value="duration-desc">Duration desc</option>
          </select>
        </div>
      )}
    </>
  );
}
