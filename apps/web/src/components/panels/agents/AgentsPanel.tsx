import { useMemo, useRef, useState } from 'react';
import type { AgentRun } from '@lofiaistudio/shared';
import { ErrorState, LoadingState } from '@/components/ui/feedback';
import { useCollection } from '@/lib/queries/collections';
import { useAgentListPrefs } from '@/stores/listPrefsStore';
import { useAgentsStore } from '@/stores/agentsStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { agentKpis, filterAgents, runsForAgent, sortAgents, statsForAgents, workingAgents } from './agentHelpers';
import { useAgentActions } from './hooks/useAgentActions';
import { useAgentAssociations } from './hooks/useAgentAssociations';
import { useAgentHotkeys } from './hooks/useAgentHotkeys';
import { useAgentRunsWindow } from './hooks/useAgentRunsWindow';
import { AgentDetailsDrawer } from './parts/AgentDetailsDrawer';
import { AgentFilterBar } from './parts/AgentFilterBar';
import { AgentGrid, type RosterItemProps } from './parts/AgentGrid';
import { AgentKpiRow } from './parts/AgentKpiRow';
import { AgentList } from './parts/AgentList';
import { AgentScheduleChart } from './parts/AgentScheduleChart';
import { AgentsHeader } from './parts/AgentsHeader';
import { AgentWorkingNow } from './parts/AgentWorkingNow';
import type { AgentAssociations } from './types';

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
  const { toggleStar, isStarred, getTags } = useAgentListPrefs();

  const status = useAgentsStore((state) => state.status);
  const search = useAgentsStore((state) => state.search);
  const sort = useAgentsStore((state) => state.sort);
  const project = useAgentsStore((state) => state.project);
  const starredOnly = useAgentsStore((state) => state.starredOnly);
  const view = useAgentsStore((state) => state.view);
  const clearFilters = useAgentsStore((state) => state.clearFilters);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const visible = useMemo(
    () =>
      sortAgents(filterAgents(agents, { status, search, sort, project, starredOnly }, { isStarred, getTags }), sort),
    [agents, getTags, isStarred, project, search, sort, starredOnly, status],
  );

  const stats = useMemo(() => statsForAgents(currentRuns, dayKeys), [currentRuns, dayKeys]);
  const working = useMemo(() => workingAgents(allRuns, agents), [allRuns, agents]);
  const kpis = useMemo(
    () => agentKpis({ agents, runs: currentRuns, previousRuns, schedules, working: working.length }),
    [agents, currentRuns, previousRuns, schedules, working.length],
  );

  const selected = useMemo(() => agents.find((agent) => agent.id === selectedId) ?? null, [agents, selectedId]);
  const selectedRuns = useMemo<AgentRun[]>(
    () => (selected ? runsForAgent(allRuns, selected.id) : []),
    [allRuns, selected],
  );

  useAgentHotkeys({
    onFocusSearch: () => searchRef.current?.focus(),
    onNewAgent: () => openDrawer('agent'),
    onEscape: () => setSelectedId(null),
  });

  const items = useMemo<RosterItemProps[]>(
    () =>
      visible.map((agent) => ({
        agent,
        stats: stats.get(agent.id),
        associations: associations.get(agent.id) ?? EMPTY_ASSOCIATIONS,
        isStarred: isStarred(agent.id),
        onToggleStar: () => toggleStar(agent.id),
        onOpen: () => setSelectedId(agent.id),
        actions,
      })),
    [actions, associations, isStarred, stats, toggleStar, visible],
  );

  const filtered = status !== 'all' || Boolean(search) || Boolean(project) || starredOnly;

  return (
    <div className="relative mx-auto max-w-[1600px] px-7 pb-12 pt-6">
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
            <AgentScheduleChart agents={agents} stats={stats} dayKeys={dayKeys} schedules={schedules} />
          </div>

          <AgentFilterBar agents={agents} searchRef={searchRef} />

          {/* The grid also renders the two empty states, so it handles the no-rows case
              whichever layout is selected — an empty list has nothing to lay out. */}
          {view === 'list' && items.length > 0 ? (
            <AgentList items={items} actions={actions} />
          ) : (
            <AgentGrid
              items={items}
              actions={actions}
              onNewAgent={() => openDrawer('agent')}
              filtered={filtered && agents.length > 0}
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

      {selected && (
        <AgentDetailsDrawer
          agent={selected}
          stats={stats.get(selected.id)}
          associations={associations.get(selected.id) ?? EMPTY_ASSOCIATIONS}
          runs={selectedRuns}
          actions={actions}
          onClose={() => setSelectedId(null)}
        />
      )}
    </div>
  );
}

/**
 * The associations of an agent nothing references.
 *
 * Used when the map has no entry yet — the associations hook reads several collections
 * that may still be loading — so a card renders zeros rather than crashing. Zeros are
 * the honest reading there too: no lookup has found a reference yet.
 */
const EMPTY_ASSOCIATIONS: AgentAssociations = {
  cards: 0,
  cardsDone: 0,
  schedules: 0,
  schedulesEnabled: 0,
  channels: 0,
  rooms: 0,
  workflows: 0,
  projects: 0,
  skillCategories: [],
  skills: 0,
  attachedWorkflows: 0,
};
