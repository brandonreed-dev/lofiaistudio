import { useMemo, useRef } from 'react';
import { ErrorState, LoadingState } from '@/components/ui/feedback';
import { useCollection } from '@/lib/queries/collections';
import { useAgentListPrefs } from '@/stores/listPrefsStore';
import { useAgentsStore } from '@/stores/agentsStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { useProjectScope } from '../shared/useProjectScope';
import { agentKpis, EMPTY_ASSOCIATIONS, filterAgents, sortAgents, statsForAgents, workingAgents } from './agentHelpers';
import { useAgentActions } from './hooks/useAgentActions';
import { useAgentAssociations } from './hooks/useAgentAssociations';
import { useAgentHotkeys } from './hooks/useAgentHotkeys';
import { useAgentRunsWindow } from './hooks/useAgentRunsWindow';
import { AgentFilterBar } from './parts/AgentFilterBar';
import { AgentGrid, type RosterItemProps } from './parts/AgentGrid';
import { AgentKpiRow } from './parts/AgentKpiRow';
import { AgentList } from './parts/AgentList';
import { AgentScheduleChart } from './parts/AgentScheduleChart';
import { AgentsHeader } from './parts/AgentsHeader';
import { AgentWorkingNow } from './parts/AgentWorkingNow';

/**
 * The Agents panel.
 *
 * One runs request covers the window and the window before it, and every figure is
 * derived from those rows — so the KPI, the per-card stats, the chart and the run list
 * cannot disagree, and a filter click costs no request.
 *
 * The panel reports only what it can measure: agent status and association counts are
 * stored facts, the work figures are recorded runs, and anything nobody measured (a
 * duration for a run that reported none, tokens from a runtime that reports none) shows
 * `—` with a caption rather than a zero.
 *
 * **The panel owns no editor state.** One agent is open at a time, in the tabbed lightbox
 * the shared drawer delegates to, and *which* agent and *which* tab live in the
 * orchestration slice — so a card click, the Edit button, the header button, the hotkey
 * and the command palette all open the same thing by asking the store for it.
 */
export function AgentsPanel() {
  const { data: agents = [], isLoading, isError } = useCollection('agents');
  const { data: schedules = [] } = useCollection('taskSchedules');
  const runsWindow = useAgentRunsWindow();
  // Destructured so the memo dependencies are the plain arrays rather than a fresh
  // object every render (and so the lint rule can see what actually changes).
  const { current: currentRuns, previous: previousRuns, all: allRuns, dayKeys } = runsWindow;
  const associations = useAgentAssociations(agents);
  const actions = useAgentActions();
  const openDrawer = useOrchestrationStore((state) => state.openDrawer);
  const drawerKind = useOrchestrationStore((state) => state.drawerKind);
  const closeDrawer = useOrchestrationStore((state) => state.closeDrawer);
  const { toggleStar, isStarred, getTags } = useAgentListPrefs();

  const status = useAgentsStore((state) => state.status);
  const search = useAgentsStore((state) => state.search);
  const sort = useAgentsStore((state) => state.sort);
  const starredOnly = useAgentsStore((state) => state.starredOnly);
  const view = useAgentsStore((state) => state.view);
  const clearFilters = useAgentsStore((state) => state.clearFilters);

  const searchRef = useRef<HTMLInputElement>(null);
  const { isVisible } = useProjectScope();

  /**
   * The roster under the Studio-wide project scope.
   *
   * Applied **first**, and read by everything the panel draws — the grid, the status tabs, the
   * working-now list, the chart and the KPIs — because a scope that narrowed the cards but not the
   * figures would make the two disagree. An agent with no project attribution resolves to Internal
   * (strict isolation), which is why JAYNE and anything created by the quick-create drawer are
   * visible there.
   */
  const scopedAgents = useMemo(() => agents.filter((agent) => isVisible(agent)), [agents, isVisible]);

  const visible = useMemo(
    () => sortAgents(filterAgents(scopedAgents, { status, search, sort, starredOnly }, { isStarred, getTags }), sort),
    [getTags, isStarred, scopedAgents, search, sort, starredOnly, status],
  );

  const stats = useMemo(() => statsForAgents(currentRuns, dayKeys), [currentRuns, dayKeys]);
  const working = useMemo(() => workingAgents(allRuns, scopedAgents), [allRuns, scopedAgents]);
  const kpis = useMemo(
    () => agentKpis({ agents: scopedAgents, runs: currentRuns, previousRuns, schedules, working: working.length }),
    [currentRuns, previousRuns, schedules, scopedAgents, working.length],
  );

  useAgentHotkeys({
    onFocusSearch: () => searchRef.current?.focus(),
    onNewAgent: () => openDrawer('agent'),
    // Radix handles Escape for the lightbox itself; this is the panel's half, so a
    // keystroke that reaches the page still closes the editor and nothing else.
    onEscape: () => {
      if (drawerKind === 'agent') closeDrawer();
    },
  });

  const items = useMemo<RosterItemProps[]>(
    () =>
      visible.map((agent) => ({
        agent,
        stats: stats.get(agent.id),
        associations: associations.get(agent.id) ?? EMPTY_ASSOCIATIONS,
        isStarred: isStarred(agent.id),
        onToggleStar: () => toggleStar(agent.id),
        onOpen: () => openDrawer('agent', agent.id, 'overview'),
        actions,
      })),
    [actions, associations, isStarred, openDrawer, stats, toggleStar, visible],
  );

  // "Filtered" describes the filter bar's own axes; the project scope is a separate control now, so
  // it is deliberately not part of this flag.
  const filtered = status !== 'all' || Boolean(search) || starredOnly;

  return (
    <div className="relative mx-auto px-7 pb-12 pt-6">
      <AgentsHeader onNewAgent={() => openDrawer('agent')} />

      {isError ? (
        <ErrorState
          title="The agent roster could not be loaded"
          message="The server did not answer /api/agents."
          onRetry={runsWindow.refetch}
        />
      ) : isLoading ? (
        <LoadingState />
      ) : (
        <>
          <AgentKpiRow kpis={kpis} />

          <div className="mb-4 grid gap-3.5 lg:grid-cols-[1.15fr_1fr]">
            <AgentWorkingNow working={working} onStop={(runId) => void actions.cancel(runId)} />
            <AgentScheduleChart agents={scopedAgents} stats={stats} dayKeys={dayKeys} schedules={schedules} />
          </div>

          <AgentFilterBar agents={scopedAgents} searchRef={searchRef} />

          {/* The grid also renders the two empty states, so it handles the no-rows case
              whichever layout is selected — an empty list has nothing to lay out. */}
          {view === 'list' && items.length > 0 ? (
            <AgentList items={items} actions={actions} />
          ) : (
            <AgentGrid
              items={items}
              actions={actions}
              onNewAgent={() => openDrawer('agent')}
              filtered={filtered && scopedAgents.length > 0}
            />
          )}

          {filtered && items.length > 0 && (
            <button
              type="button"
              onClick={clearFilters}
              className="mt-3 cursor-pointer rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-3 py-1 text-xs font-semibold"
            >
              Clear filters
            </button>
          )}
        </>
      )}
    </div>
  );
}
