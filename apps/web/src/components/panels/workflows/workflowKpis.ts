import type { Workflow, WorkflowRun } from '@lofiaistudio/shared';
import { formatDuration } from '@/lib/format';
import { runDurationMs } from './workflowEditorHelpers';

export type WorkflowKpiId = 'workflows' | 'active' | 'runs' | 'success' | 'duration';

export interface WorkflowKpi {
  id: WorkflowKpiId;
  label: string;
  value: string;
  detail: string;
  color: string;
  /** Daily run counts, oldest → newest, for the Runs card's mini chart. */
  trend?: number[];
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** The last seven local calendar days' run counts, oldest first. */
export function workflowRunTrend(runs: WorkflowRun[], now = Date.now()): number[] {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  return Array.from({ length: 7 }, (_, index) => {
    const start = today.getTime() - (6 - index) * DAY_MS;
    const end = start + DAY_MS;
    return runs.filter((run) => {
      const started = Date.parse(run.startedAt);
      return Number.isFinite(started) && started >= start && started < end;
    }).length;
  });
}

/**
 * The Workflows panel's top figures.
 *
 * Every value is derived from the scoped collections: the counts cannot contradict the list
 * below, and "success rate" is computed only from runs that actually finished (a running run is
 * not a success). The 7-day window matches the label and the mini chart.
 */
export function workflowKpis(workflows: Workflow[], runs: WorkflowRun[], now = Date.now()): WorkflowKpi[] {
  const weekStart = now - 7 * DAY_MS;
  const weekRuns = runs.filter((run) => {
    const started = Date.parse(run.startedAt);
    return Number.isFinite(started) && started >= weekStart;
  });
  const finished = weekRuns.filter((run) => run.status === 'completed' || run.status === 'failed');
  const completed = finished.filter((run) => run.status === 'completed').length;
  const successRate = finished.length > 0 ? `${Math.round((completed / finished.length) * 100)}%` : '—';
  const durations = weekRuns
    .map(runDurationMs)
    .filter((duration): duration is number => duration !== null && duration >= 0);
  const average = durations.length > 0 ? durations.reduce((sum, value) => sum + value, 0) / durations.length : null;

  return [
    {
      id: 'workflows',
      label: 'Workflows',
      value: String(workflows.length),
      detail: `${workflows.reduce((sum, workflow) => sum + workflow.nodes.length, 0)} nodes across all`,
      color: 'var(--accent)',
    },
    {
      id: 'active',
      label: 'Active workflows',
      value: String(workflows.filter((workflow) => workflow.enabled).length),
      detail: `${workflows.length} total`,
      color: 'var(--green)',
    },
    {
      id: 'runs',
      label: 'Runs · 7 days',
      value: String(weekRuns.length),
      detail: `${completed} completed`,
      color: 'var(--blue)',
      trend: workflowRunTrend(weekRuns, now),
    },
    {
      id: 'success',
      label: 'Success rate',
      value: successRate,
      detail: finished.length > 0 ? `${finished.length} finished` : 'Nothing finished yet',
      color: 'var(--amber)',
    },
    {
      id: 'duration',
      label: 'Avg duration',
      value: average === null ? '—' : formatDuration(average),
      detail: durations.length > 0 ? `${durations.length} timed runs` : 'No timings recorded',
      color: 'var(--pink)',
    },
  ];
}
