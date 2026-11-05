import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { TaskSchedule } from '@lofiaistudio/shared';
import { ErrorState, LoadingState } from '@/components/ui/feedback';
import { useAppDialog } from '@/components/ui/dialog';
import { useAgentRuns } from '@/lib/queries/agentRuns';
import { useCollection, useWorkflowRuns } from '@/lib/queries/collections';
import { useJobsStore } from '@/stores/jobsStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { useProjectScope } from '../shared/useProjectScope';
import { useJobActions } from './hooks/useJobActions';
import { useJobClock } from './hooks/useJobClock';
import { useJobHotkeys } from './hooks/useJobHotkeys';
import {
  jobKpis,
  jobReliability,
  jobTabCounts,
  jobsForTab,
  mergeJobRuns,
  runHeatmap,
  upcomingLanes,
} from './jobHelpers';
import type { JobsTab } from './types';
import type { JobMenuAction } from './parts/JobCardMenu';
import { JobRunDrawer } from './parts/JobRunDrawer';
import { JobsHeader } from './parts/JobsHeader';
import { JobsHistoryTab } from './parts/JobsHistoryTab';
import { JobsKpiRow } from './parts/JobsKpiRow';
import { JobsReliability } from './parts/JobsReliability';
import { JobsRunHeatmap } from './parts/JobsRunHeatmap';
import { JobsScheduleList } from './parts/JobsScheduleList';
import { JobsUpcomingTimeline } from './parts/JobsUpcomingTimeline';

/**
 * The Jobs panel: the cron schedules, event triggers and on-demand runs the Studio holds, and the
 * runs they produce.
 *
 * Deliberately thin (see `docs/panel-refactor-pattern.md`): the header, the KPI row, the lists,
 * the rail and the drawers read the store and their own props. What stays here is what genuinely
 * crosses them — the derived figures, the open run, and the one write surface.
 *
 * It reads **two** run collections, because a schedule can name a workflow or an agent and the
 * two record their runs in different places. Merging them is what makes an agent-backed job's
 * activity visible at all, which it was not while the panel read only `workflowRuns`.
 *
 * It is *not* the Tasks panel: a card there has a status and a priority, a job here is a
 * schedule. See `docs/jobs.md`.
 */

/** What an empty job tab says, per trigger. */
const EMPTY: Record<Exclude<JobsTab, 'history'>, { title: string; subtitle: string }> = {
  schedule: {
    title: 'No scheduled jobs yet.',
    subtitle: 'A scheduled job wakes a workflow or an agent on a cron expression — press N, or use New job.',
  },
  event: {
    title: 'No event-driven jobs.',
    subtitle: 'An event-driven job waits for something to happen — a failed run, a runtime going offline, a webhook.',
  },
  manual: {
    title: 'No on-demand jobs.',
    subtitle: 'An on-demand job never fires on its own — it waits for Run.',
  },
};

export function JobsPanel() {
  const dialog = useAppDialog();
  const actions = useJobActions();
  const now = useJobClock();

  const { data: allSchedules = [], isLoading, isError } = useCollection('taskSchedules');
  const { data: workflows = [] } = useCollection('workflows');
  const { data: agents = [] } = useCollection('agents');
  const { data: allWorkflowRuns = [] } = useWorkflowRuns();
  // Only schedule-triggered agent runs are job runs: `agentRuns` also holds chat, channel and
  // room work that no job produced.
  const { data: allAgentRuns = [] } = useAgentRuns({ trigger: 'schedule', limit: 500 });
  const { isVisible } = useProjectScope();

  /**
   * The scope, applied once, before anything derives from it.
   *
   * A job carries its own project (stamped when it is created), and the two run sources are filtered
   * by theirs — so the cards, the upcoming timeline, the heatmap, the reliability table and the
   * history all describe the same project. A job whose workflow was later re-scoped keeps its own
   * attribution: the job is the record.
   */
  const schedules = useMemo(() => allSchedules.filter((schedule) => isVisible(schedule)), [allSchedules, isVisible]);
  const workflowRuns = useMemo(() => allWorkflowRuns.filter((run) => isVisible(run)), [allWorkflowRuns, isVisible]);
  const agentRuns = useMemo(() => allAgentRuns.filter((run) => isVisible(run)), [allAgentRuns, isVisible]);

  const tab = useJobsStore((state) => state.tab);
  const setTab = useJobsStore((state) => state.setTab);
  const selectedRunId = useJobsStore((state) => state.selectedRunId);
  const selectRun = useJobsStore((state) => state.selectRun);
  const drawerKind = useOrchestrationStore((state) => state.drawerKind);
  const openDrawer = useOrchestrationStore((state) => state.openDrawer);

  const searchRef = useRef<HTMLInputElement>(null);
  const wantsSearchFocus = useRef(false);

  const runs = useMemo(
    () => mergeJobRuns(workflowRuns, agentRuns, schedules, agents),
    [workflowRuns, agentRuns, schedules, agents],
  );
  const kpis = useMemo(() => jobKpis(schedules, runs, now), [schedules, runs, now]);
  const counts = useMemo(() => jobTabCounts(schedules, runs.length), [schedules, runs.length]);
  const lanes = useMemo(() => upcomingLanes(schedules, now), [schedules, now]);
  const heatmap = useMemo(() => runHeatmap(runs, now), [runs, now]);
  const reliability = useMemo(() => jobReliability(schedules, runs), [schedules, runs]);
  const selectedRun = useMemo(() => runs.find((run) => run.id === selectedRunId) ?? null, [runs, selectedRunId]);
  const jobs = useMemo(() => jobsForTab(schedules, tab), [schedules, tab]);

  const openEditor = useCallback(
    (schedule: TaskSchedule | null) => openDrawer('job', schedule ? schedule.id : null),
    [openDrawer],
  );

  const onCardAction = useCallback(
    async (action: JobMenuAction, schedule: TaskSchedule) => {
      if (action === 'run') return void actions.run(schedule);
      if (action === 'edit') return openEditor(schedule);
      if (action === 'duplicate') return void actions.duplicate(schedule);
      if (action === 'copy-cron') return void actions.copyCron(schedule);
      if (action === 'toggle') return void actions.toggle(schedule);

      const confirmed = await dialog.confirm({
        title: `Delete “${schedule.name}”?`,
        message: 'The job stops running. Its run history stays in History.',
        confirmLabel: 'Delete',
        danger: true,
      });
      if (confirmed) await actions.remove(schedule);
    },
    [actions, dialog, openEditor],
  );

  // The search box only exists on the History tab, so `/` switches tab first and focuses on the
  // render that follows — a focus call in the same tick would find no element.
  useEffect(() => {
    if (tab === 'history' && wantsSearchFocus.current) {
      wantsSearchFocus.current = false;
      searchRef.current?.focus();
    }
  }, [tab]);

  useJobHotkeys({
    onFocusSearch: () => {
      wantsSearchFocus.current = true;
      setTab('history');
    },
    onNewJob: () => openEditor(null),
    // Topmost first: while the editor is open it owns Escape — that overlay is not the panel's.
    onEscape: () => {
      if (drawerKind === 'job') return;
      if (selectedRunId) selectRun(null);
    },
  });

  return (
    <div className="mx-auto px-7 pb-12 pt-6">
      {dialog.dialog}

      <JobsHeader counts={counts} />
      <JobsKpiRow kpis={kpis} />

      {isLoading ? (
        <LoadingState />
      ) : isError ? (
        <ErrorState title="Could not load jobs" message="The taskSchedules collection did not respond." />
      ) : tab === 'history' ? (
        <JobsHistoryTab runs={runs} jobs={schedules} now={now} searchRef={searchRef} onOpenRun={selectRun} />
      ) : (
        <>
          {tab === 'schedule' ? <JobsUpcomingTimeline lanes={lanes} now={now} /> : null}

          <div className="grid items-start gap-3.5 xl:grid-cols-[minmax(0,1fr)_360px]">
            <JobsScheduleList
              jobs={jobs}
              workflows={workflows}
              agents={agents}
              runs={runs}
              now={now}
              onAction={(action, schedule) => void onCardAction(action, schedule)}
              emptyTitle={EMPTY[tab].title}
              emptySubtitle={EMPTY[tab].subtitle}
            />

            <div className="flex flex-col gap-3.5">
              {tab === 'schedule' ? <JobsRunHeatmap heatmap={heatmap} /> : null}
              <JobsReliability rows={reliability} />
            </div>
          </div>
        </>
      )}

      {selectedRun ? (
        <JobRunDrawer
          run={selectedRun}
          onClose={() => selectRun(null)}
          onRetry={(jobId) => {
            const schedule = schedules.find((entry) => entry.id === jobId);
            if (schedule) void actions.run(schedule);
          }}
        />
      ) : null}
    </div>
  );
}
