import type { RefObject } from 'react';
import { LayoutGrid, Rows3, Star } from 'lucide-react';
import type { Skill } from '@lofiaistudio/shared';
import { Input, Select } from '@/components/ui/input';
import { useSkillsStore } from '@/stores/skillsStore';
import { SKILL_EXECUTION_META, SKILL_EXECUTION_ORDER, SKILL_SORT_OPTIONS, SKILL_STATUS_META } from '../../skillCatalog';
import { skillCategoryOptions, skillExecutionOptions, skillStatusOptions } from '../../skillHelpers';
import type { SkillEntry } from '../../types';

/**
 * The list's filter bar.
 *
 * Every axis lives in `skillsStore`, so the counts, the table, the grid and the empty state all
 * read the same values. The category and execution selects are built from the data, and the status
 * select offers **only** the statuses something is actually in — a filter that can match nothing is
 * a dead end.
 */
export function SkillFilterBar({
  skills,
  entries,
  searchRef,
}: {
  skills: Skill[];
  entries: SkillEntry[];
  searchRef: RefObject<HTMLInputElement>;
}) {
  const search = useSkillsStore((state) => state.search);
  const category = useSkillsStore((state) => state.category);
  const execution = useSkillsStore((state) => state.execution);
  const status = useSkillsStore((state) => state.status);
  const sort = useSkillsStore((state) => state.sort);
  const starredOnly = useSkillsStore((state) => state.starredOnly);
  const view = useSkillsStore((state) => state.view);
  const setSearch = useSkillsStore((state) => state.setSearch);
  const setCategory = useSkillsStore((state) => state.setCategory);
  const setExecution = useSkillsStore((state) => state.setExecution);
  const setStatus = useSkillsStore((state) => state.setStatus);
  const setSort = useSkillsStore((state) => state.setSort);
  const setStarredOnly = useSkillsStore((state) => state.setStarredOnly);
  const setView = useSkillsStore((state) => state.setView);
  const clearFilters = useSkillsStore((state) => state.clearFilters);

  const categories = skillCategoryOptions(skills);
  const executions = skillExecutionOptions(skills);
  const statuses = skillStatusOptions(entries);
  const filtered = Boolean(search || category || execution || starredOnly || status !== 'all');

  return (
    <div className="mb-3.5 flex flex-wrap items-center gap-2">
      <Input
        ref={searchRef}
        className="h-8 w-60"
        placeholder="Search skills…  /"
        aria-label="Search skills"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />

      {categories.length > 1 && (
        <Select
          className="h-8 w-auto"
          aria-label="Filter by category"
          value={category}
          onChange={(event) => setCategory(event.target.value)}
        >
          <option value="">All categories</option>
          {categories.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </Select>
      )}

      {executions.length > 1 && (
        <Select
          className="h-8 w-auto"
          aria-label="Filter by execution type"
          value={execution}
          onChange={(event) => setExecution(event.target.value)}
        >
          <option value="">All execution</option>
          {SKILL_EXECUTION_ORDER.filter((type) => executions.includes(type)).map((type) => (
            <option key={type} value={type}>
              {SKILL_EXECUTION_META[type].label}
            </option>
          ))}
        </Select>
      )}

      {statuses.length > 1 && (
        <Select
          className="h-8 w-auto"
          aria-label="Filter by status"
          value={status}
          onChange={(event) => setStatus(event.target.value as typeof status)}
        >
          {statuses.map((value) => (
            <option key={value} value={value}>
              {SKILL_STATUS_META[value].label}
            </option>
          ))}
        </Select>
      )}

      <Select
        className="h-8 w-auto"
        aria-label="Sort skills"
        value={sort}
        onChange={(event) => setSort(event.target.value as typeof sort)}
      >
        {SKILL_SORT_OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>
            Sort: {option.label}
          </option>
        ))}
      </Select>

      <button
        type="button"
        aria-pressed={starredOnly}
        onClick={() => setStarredOnly(!starredOnly)}
        className={`inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 text-xs font-semibold transition-colors ${
          starredOnly
            ? 'border-[var(--accent)] bg-[var(--bg-3)] text-[var(--accent)]'
            : 'border-[var(--border-c)] bg-[var(--bg-1)] text-[var(--text-1)] hover:bg-[var(--bg-3)]'
        }`}
      >
        <Star size={12} fill={starredOnly ? 'currentColor' : 'none'} />
        Starred
      </button>

      {filtered && (
        <button
          type="button"
          onClick={clearFilters}
          className="h-8 cursor-pointer rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-2.5 text-xs font-semibold text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)]"
        >
          Clear
        </button>
      )}

      <div className="ml-auto inline-flex rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] p-0.5">
        <button
          type="button"
          aria-pressed={view === 'table'}
          aria-label="Table view"
          onClick={() => setView('table')}
          className={`cursor-pointer rounded border-0 px-3 py-[5px] transition-colors ${
            view === 'table' ? 'bg-[var(--bg-4)] text-[var(--text-0)]' : 'text-[var(--text-2)]'
          }`}
        >
          <Rows3 size={14} />
        </button>
        <button
          type="button"
          aria-pressed={view === 'grid'}
          aria-label="Grid view"
          onClick={() => setView('grid')}
          className={`cursor-pointer rounded border-0 px-3 py-[5px] transition-colors ${
            view === 'grid' ? 'bg-[var(--bg-4)] text-[var(--text-0)]' : 'text-[var(--text-2)]'
          }`}
        >
          <LayoutGrid size={14} />
        </button>
      </div>
    </div>
  );
}
