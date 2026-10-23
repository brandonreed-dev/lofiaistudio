import { Search } from 'lucide-react';
import { Select } from '@/components/ui/input';
import { INTEGRATION_SORTS, STATUS_FILTER_OPTIONS } from '../integrationCatalog';
import type { IntegrationFilters, IntegrationStatus, IntegrationViewMode } from '../types';

/**
 * The filter bar: search, status, sort and the layout toggle.
 *
 * The layout is the only axis that persists (it is in `integrationsStore`); the
 * other three reset on mount, because a stale search that hides every integration
 * is a worse greeting than a full list.
 */
export function IntegrationFilterBar({
  search,
  status,
  sort,
  view,
  resultCount,
  onSearch,
  onStatus,
  onSort,
  onView,
  inputRef,
}: {
  search: string;
  status: IntegrationFilters['status'];
  sort: IntegrationFilters['sort'];
  view: IntegrationViewMode;
  resultCount: number;
  onSearch: (value: string) => void;
  onStatus: (value: IntegrationStatus | 'all') => void;
  onSort: (value: IntegrationFilters['sort']) => void;
  onView: (value: IntegrationViewMode) => void;
  /** A ref *callback*: React 18's `RefObject<T|null>` is not assignable to `ref`. */
  inputRef?: (node: HTMLInputElement | null) => void;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2.5">
      <label className="flex min-w-[220px] flex-1 items-center gap-2 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] px-3 py-1.5 focus-within:border-[var(--accent)]">
        <Search size={14} className="text-[var(--text-3)]" aria-hidden="true" />
        <span className="sr-only">Filter integrations</span>
        <input
          ref={inputRef}
          type="search"
          value={search}
          onChange={(event) => onSearch(event.target.value)}
          placeholder="Filter integrations, keys, relays…  /"
          className="w-full border-0 bg-transparent text-[13px] text-[var(--text-0)] outline-none placeholder:text-[var(--text-3)]"
        />
      </label>

      <Select
        aria-label="Filter by status"
        className="w-auto"
        value={status}
        onChange={(event) => onStatus(event.target.value as IntegrationStatus | 'all')}
      >
        {STATUS_FILTER_OPTIONS.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </Select>

      <span className="flex-1" />

      <Select
        aria-label="Sort integrations"
        className="w-auto"
        value={sort}
        onChange={(event) => onSort(event.target.value as IntegrationFilters['sort'])}
      >
        {INTEGRATION_SORTS.map((option) => (
          <option key={option.id} value={option.id}>
            Sort: {option.label}
          </option>
        ))}
      </Select>

      <span className="text-xs text-[var(--text-2)]">{resultCount} shown</span>

      <div role="group" aria-label="Layout" className="flex gap-0.5 rounded-[10px] bg-[var(--bg-3)] p-[3px]">
        <LayoutButton active={view === 'grid'} label="Grid layout" onClick={() => onView('grid')}>
          ▦
        </LayoutButton>
        <LayoutButton active={view === 'list'} label="List layout" onClick={() => onView('list')}>
          ☰
        </LayoutButton>
      </div>
    </div>
  );
}

function LayoutButton({
  active,
  label,
  onClick,
  children,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      className={`cursor-pointer rounded-lg px-2.5 py-1 text-[13px] transition-colors ${
        active
          ? 'bg-[var(--bg-1)] font-semibold text-[var(--text-0)] shadow-[0_1px_3px_rgba(0,0,0,0.12)]'
          : 'text-[var(--text-2)] hover:text-[var(--text-0)]'
      }`}
    >
      {children}
    </button>
  );
}
