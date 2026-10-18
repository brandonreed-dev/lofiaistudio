import { Download, Search, Star, Trash2 } from 'lucide-react';
import { Input, Select } from '@/components/ui/input';
import { useModel3DStore } from '@/stores/model3dStore';
import { batchDownloadModel3Ds } from '../../hooks/useModel3DDownloads';

/**
 * History toolbar: search, sort, the starred filter and the bulk actions
 * (batch download, clear all). Fully store-driven — the sort/filter state lives
 * in the store's `createSortFilterSlice`, which the grid's filter applies.
 */
export function HistoryToolbar({ onClearAll }: { onClearAll: () => void }) {
  const models = useModel3DStore((s) => s.models);
  const isStarred = useModel3DStore((s) => s.isStarred);
  const showStarsOnly = useModel3DStore((s) => s.showStarsOnly);
  const setShowStarsOnly = useModel3DStore((s) => s.setShowStarsOnly);
  const searchQuery = useModel3DStore((s) => s.searchQuery);
  const setSearchQuery = useModel3DStore((s) => s.setSearchQuery);
  const sortBy = useModel3DStore((s) => s.sortBy);
  const setSortBy = useModel3DStore((s) => s.setSortBy);

  const targets = showStarsOnly ? models.filter((model) => isStarred(model.id)) : models;

  const GHOST =
    'inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]';

  return (
    <>
      <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">3D History</div>
        <div className="flex items-center gap-1.5">
          {models.some((model) => isStarred(model.id)) && (
            <button
              type="button"
              aria-pressed={showStarsOnly}
              className={
                showStarsOnly
                  ? 'inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors'
                  : GHOST
              }
              onClick={() => setShowStarsOnly(!showStarsOnly)}
            >
              <Star size={12} />
              Starred
            </button>
          )}
          {models.length > 0 && (
            <>
              <button type="button" className={GHOST} onClick={() => void batchDownloadModel3Ds(targets)}>
                <Download size={12} />
                Batch
              </button>
              <button type="button" className={GHOST} onClick={onClearAll}>
                <Trash2 size={12} />
                Clear All
              </button>
            </>
          )}
        </div>
      </div>
      {models.length > 0 && (
        <div className="flex gap-2 border-b border-[var(--border-c)] px-3.5 py-2">
          <div className="relative flex-1">
            <Search size={12} className="absolute left-2 top-1/2 -translate-y-1/2 text-[var(--text-2)]" />
            <Input
              className="pl-7 pr-2.5"
              placeholder="Search prompts, models, formats…"
              aria-label="Search history"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
            />
          </div>
          <Select
            aria-label="Sort history"
            value={sortBy}
            onChange={(event) => setSortBy(event.target.value as typeof sortBy)}
          >
            <option value="newest">Newest</option>
            <option value="oldest">Oldest</option>
            <option value="steps-desc">Most steps</option>
            <option value="steps-asc">Fewest steps</option>
          </Select>
        </div>
      )}
    </>
  );
}
