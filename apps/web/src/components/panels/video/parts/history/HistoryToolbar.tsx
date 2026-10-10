import { Film, Search, Download, Star, Trash2 } from 'lucide-react';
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
      <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">
          <Film size={14} />
          Video History
        </div>
        <div className="flex items-center gap-1.5">
          {history.some((v) => isStarred(v.id)) && (
            <button
              className={
                showStarsOnly
                  ? 'inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors'
                  : 'inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]'
              }
              onClick={() => setShowStarsOnly(!showStarsOnly)}
            >
              <Star size={12} />
              Starred
            </button>
          )}
          {history.length > 0 && (
            <>
              <button
                className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
                onClick={() => void batchDownloadVideos(targets)}
              >
                <Download size={12} />
                Batch
              </button>
              <button
                className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
                onClick={onClearAll}
              >
                <Trash2 size={12} />
                Clear All
              </button>
            </>
          )}
        </div>
      </div>
      {history.length > 0 && (
        <div className="flex gap-2 border-b border-[var(--border-c)] px-3.5 py-2">
          <div className="relative flex-1">
            <Search size={12} className="absolute left-2 top-1/2 -translate-y-1/2 text-[var(--text-2)]" />
            <input
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] py-2 pl-7 pr-2.5 text-[13px] text-[var(--text-0)] outline-none transition-colors"
              placeholder="Search..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <select
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
          >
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
