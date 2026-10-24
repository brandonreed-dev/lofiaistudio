import type { RefObject } from 'react';
import { LayoutGrid, List, Search, X } from 'lucide-react';
import { Input, Select } from '@/components/ui/input';
import { useStorageStore } from '@/stores';
import { STORAGE_CATEGORY_META, STORAGE_CATEGORY_ORDER, STORAGE_SORT_OPTIONS } from '../storageCatalog';

const CHIP = 'cursor-pointer rounded-full border px-3 py-[3px] text-[12.5px] font-medium transition-colors';
const VIEW_BUTTON =
  'flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-[var(--text-2)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]';

/**
 * The category pills, the search box, the sort select and the layout toggle.
 *
 * All four live in `storageStore`, so the bar writes them and the listing, the
 * counts and the empty state read them without threading props (the Models panel's
 * filter bar is the same shape).
 *
 * The pills are a real filter group — `aria-pressed` on buttons, not `role="tab"` —
 * because they narrow a list rather than switching views; the source strip above is
 * what switches views.
 */
export function StorageFilterBar({ searchRef }: { searchRef: RefObject<HTMLInputElement> }) {
  const filter = useStorageStore((state) => state.filter);
  const sort = useStorageStore((state) => state.sort);
  const search = useStorageStore((state) => state.search);
  const viewMode = useStorageStore((state) => state.viewMode);
  const setFilter = useStorageStore((state) => state.setFilter);
  const setSort = useStorageStore((state) => state.setSort);
  const setSearch = useStorageStore((state) => state.setSearch);
  const setViewMode = useStorageStore((state) => state.setViewMode);

  const narrowed = filter !== 'all' || search.trim() !== '';

  return (
    <div className="mb-3.5 flex flex-wrap items-center gap-2 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] px-3 py-2">
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by file category">
        {STORAGE_CATEGORY_ORDER.map((entry) => (
          <button
            key={entry}
            type="button"
            aria-pressed={filter === entry}
            className={`${CHIP} ${
              filter === entry
                ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                : 'border-[var(--border-c)] bg-[var(--bg-1)] text-[var(--text-2)] hover:border-[var(--accent)] hover:text-[var(--text-0)]'
            }`}
            onClick={() => setFilter(entry)}
          >
            {STORAGE_CATEGORY_META[entry].label}
          </button>
        ))}
      </div>

      <div className="relative ml-auto min-w-[180px] flex-1 md:max-w-[260px]">
        <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-2)]" aria-hidden />
        <Input
          ref={searchRef}
          className="pl-8"
          aria-label="Filter files by name"
          placeholder="Filter files…  /"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>

      <Select
        className="w-[190px]"
        aria-label="Sort files"
        value={sort}
        onChange={(event) => setSort(event.target.value as typeof sort)}
      >
        {STORAGE_SORT_OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </Select>

      {narrowed && (
        <button
          type="button"
          className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
          onClick={() => {
            setFilter('all');
            setSearch('');
          }}
        >
          <X size={12} />
          Clear
        </button>
      )}

      <div className="flex items-center gap-0.5 rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] p-0.5">
        <button
          type="button"
          className={VIEW_BUTTON}
          aria-pressed={viewMode === 'list'}
          aria-label="List view"
          title="List view"
          onClick={() => setViewMode('list')}
        >
          <List size={14} />
        </button>
        <button
          type="button"
          className={VIEW_BUTTON}
          aria-pressed={viewMode === 'grid'}
          aria-label="Grid view"
          title="Grid view"
          onClick={() => setViewMode('grid')}
        >
          <LayoutGrid size={14} />
        </button>
      </div>
    </div>
  );
}
