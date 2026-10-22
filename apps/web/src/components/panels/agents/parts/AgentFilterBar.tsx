import type { RefObject } from 'react';
import { LayoutGrid, List as ListIcon, Star } from 'lucide-react';
import type { Agent } from '@lofiaistudio/shared';
import { SubTab } from '@/components/ui/field';
import { Input, Select } from '@/components/ui/input';
import { useAgentsStore } from '@/stores/agentsStore';
import { AGENT_SORT_OPTIONS, AGENT_STATUS_META } from '../agentCatalog';
import { agentProjects, agentStatusTabs } from '../agentHelpers';

/**
 * The roster's filter bar.
 *
 * The five axes live in `agentsStore`, so the counts, the grid and the empty state all
 * read the same values. Status is a sub-tab strip (the repo standard) with live counts;
 * sort offers only real fields — the mock's "most tasks" and "success rate" are absent
 * because they were run-count sorts, and a run count is a figure this panel now
 * measures per window rather than a stored field to sort by.
 */
export function AgentFilterBar({ agents, searchRef }: { agents: Agent[]; searchRef: RefObject<HTMLInputElement> }) {
  const status = useAgentsStore((state) => state.status);
  const search = useAgentsStore((state) => state.search);
  const sort = useAgentsStore((state) => state.sort);
  const project = useAgentsStore((state) => state.project);
  const starredOnly = useAgentsStore((state) => state.starredOnly);
  const view = useAgentsStore((state) => state.view);
  const setStatus = useAgentsStore((state) => state.setStatus);
  const setSearch = useAgentsStore((state) => state.setSearch);
  const setSort = useAgentsStore((state) => state.setSort);
  const setProject = useAgentsStore((state) => state.setProject);
  const setStarredOnly = useAgentsStore((state) => state.setStarredOnly);
  const setView = useAgentsStore((state) => state.setView);

  const tabs = agentStatusTabs(agents);
  const projects = agentProjects(agents);

  return (
    <>
      <div className="mb-3 flex gap-0.5 border-b border-[var(--border-c)]">
        {tabs.map((tab) => (
          <SubTab key={tab.value} active={status === tab.value} onClick={() => setStatus(tab.value)}>
            {tab.value === 'all' ? 'All' : AGENT_STATUS_META[tab.value].label}{' '}
            <span className="rounded-lg bg-[var(--bg-3)] px-1.5 py-px text-[11px] font-semibold text-[var(--text-2)]">
              {tab.count}
            </span>
          </SubTab>
        ))}
      </div>

      <div className="mb-3.5 flex flex-wrap items-center gap-2">
        <Input
          ref={searchRef}
          className="h-8 w-60"
          placeholder="Filter agents…  /"
          aria-label="Filter agents"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <Select
          className="h-8 w-auto"
          aria-label="Sort agents"
          value={sort}
          onChange={(event) => setSort(event.target.value as typeof sort)}
        >
          {AGENT_SORT_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              Sort: {option.label}
            </option>
          ))}
        </Select>
        {projects.length > 0 && (
          <Select
            className="h-8 w-auto"
            aria-label="Filter by project"
            value={project}
            onChange={(event) => setProject(event.target.value)}
          >
            <option value="">All projects</option>
            {projects.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </Select>
        )}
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

        <div className="ml-auto inline-flex rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] p-0.5">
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
          <button
            type="button"
            aria-pressed={view === 'list'}
            aria-label="List view"
            onClick={() => setView('list')}
            className={`cursor-pointer rounded border-0 px-3 py-[5px] transition-colors ${
              view === 'list' ? 'bg-[var(--bg-4)] text-[var(--text-0)]' : 'text-[var(--text-2)]'
            }`}
          >
            <ListIcon size={14} />
          </button>
        </div>
      </div>
    </>
  );
}
