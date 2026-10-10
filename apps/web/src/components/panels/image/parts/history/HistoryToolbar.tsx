import { Image as ImageIcon, Search, Download, Star, Trash2 } from 'lucide-react';
import { useImageStore } from '@/stores/imageStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { batchDownloadImages } from '../../hooks/useImageDownloads';

/**
 * History card header + search/sort controls and bulk actions
 * (batch download, clear all). Fully store-driven.
 */
export function HistoryToolbar({ onClearAll }: { onClearAll: () => void }) {
  const images = useImageStore((s) => s.images);
  const isStarred = useImageStore((s) => s.isStarred);
  const showStarsOnly = useImageStore((s) => s.showStarsOnly);
  const setShowStarsOnly = useImageStore((s) => s.setShowStarsOnly);
  const searchQuery = useImageStore((s) => s.searchQuery);
  const setSearchQuery = useImageStore((s) => s.setSearchQuery);
  const sortBy = useImageStore((s) => s.sortBy);
  const setSortBy = useImageStore((s) => s.setSortBy);
  const pushToast = useOrchestrationStore((s) => s.pushToast);

  const targets = showStarsOnly ? images.filter((img) => isStarred(img.id)) : images;

  return (
    <>
      <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">
          <ImageIcon size={14} />
          Image History
        </div>
        <div className="flex items-center gap-1.5">
          {images.some((img) => isStarred(img.id)) && (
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
          {images.length > 0 && (
            <>
              <button
                className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
                onClick={() => void batchDownloadImages(targets, pushToast)}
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
      {images.length > 0 && (
        <div className="flex gap-2 border-b border-[var(--border-c)] px-3.5 py-2">
          <div className="relative flex-1">
            <Search size={12} className="absolute left-2 top-1/2 -translate-y-1/2 text-[var(--text-2)]" />
            <input
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] py-2 pl-7 pr-2.5 text-[13px] text-[var(--text-0)] outline-none transition-colors"
              placeholder="Search by prompt or tag..."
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
            <option value="seed-asc">Seed asc</option>
            <option value="seed-desc">Seed desc</option>
            <option value="resolution-asc">Resolution asc</option>
            <option value="resolution-desc">Resolution desc</option>
          </select>
        </div>
      )}
    </>
  );
}
