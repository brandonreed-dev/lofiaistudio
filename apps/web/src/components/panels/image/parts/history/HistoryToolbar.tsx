import { Image as ImageIcon, Search, ArrowUpDown, Download, Star, Trash2 } from 'lucide-react';
import { useImageStore, type ImageSortOption } from '@/stores/imageStore';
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
      <div className="orch-card-header">
        <div className="orch-card-title"><ImageIcon size={14} />Image History</div>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          {images.some((img) => isStarred(img.id)) && (
            <button className={`orch-btn xs${showStarsOnly ? '' : ' ghost'}`} onClick={() => setShowStarsOnly(!showStarsOnly)}><Star size={12} />Starred</button>
          )}
          {images.length > 0 && (
            <>
              <button className="orch-btn xs ghost" onClick={() => void batchDownloadImages(targets, pushToast)}><Download size={12} />Batch</button>
              <button className="orch-btn xs ghost" onClick={onClearAll}><Trash2 size={12} />Clear All</button>
            </>
          )}
        </div>
      </div>
      {images.length > 0 && (
        <div style={{ padding: '8px 14px', borderBottom: '1px solid var(--border-c)', display: 'flex', gap: 8 }}>
          <div style={{ flex: 1, position: 'relative' }}>
            <Search size={12} style={{ position: 'absolute', left: 8, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-2)' }} />
            <input className="orch-input" style={{ paddingLeft: 28, width: '100%' }} placeholder="Search by prompt or tag..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} />
          </div>
          <select className="orch-select" value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)}>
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
