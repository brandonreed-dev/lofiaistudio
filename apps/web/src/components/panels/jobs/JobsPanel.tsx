import { EmptyState, PageHeader, relativeTime } from '@/components/ui/feedback';
import { useCollection, useWorkflowRuns, runJob } from '@/lib/queries/collections';
import { useMemo, useState } from 'react';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import type { WorkflowRun } from '@lofiaistudio/shared';
import { Clock, MoreHorizontal, Play, Plus } from 'lucide-react';
import { Select } from '@/components/ui/input';

type Tab = 'scheduled' | 'event' | 'manual' | 'history';
type StatusFilter = 'all' | WorkflowRun['status'];
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const STATUSES: StatusFilter[] = ['all', 'pending', 'running', 'completed', 'failed', 'cancelled'];

/**
 * Builds a 7 (day) x 24 (hour) intensity grid for the current week (Mon–Sun),
 * derived from real workflow-run data instead of random placeholder values.
 */
function buildHeatmap(runs: WorkflowRun[]): string[][] {
  const grid: number[][] = DAYS.map(() => Array(24).fill(0));
  const now = new Date();
  const isoDay = now.getDay() === 0 ? 7 : now.getDay(); // Mon=1 … Sun=7
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (isoDay - 1), 0, 0, 0);
  const mondayMs = monday.getTime();

  for (const run of runs) {
    const t = Date.parse(run.startedAt);
    if (Number.isNaN(t) || t < mondayMs || t > now.getTime()) continue;
    const d = new Date(t);
    const dayIndex = d.getDay() === 0 ? 6 : d.getDay() - 1; // Mon=0 … Sun=6
    const row = grid[dayIndex];
    const hour = d.getHours();
    if (row) row[hour] = (row[hour] ?? 0) + 1;
  }

  const max = Math.max(1, ...grid.flat());
  return grid.map((row) =>
    row.map((count) => {
      if (count === 0) return '';
      const ratio = count / max;
      return ratio > 0.66 ? 'l3' : ratio > 0.33 ? 'l2' : 'l1';
    }),
  );
}

/**
 * The Jobs panel: cron schedules and the runs they produce.
 *
 * It was called "Tasks & Jobs" and lived at `/tasks`; the rename to **Jobs** (and
 * `/jobs`) freed `tasks` for the Kanban board — see `docs/tasks-board.md`. The
 * collection is `taskSchedules` (migration 0001), which is why nothing here reads a
 * `tasks` collection any more.
 */
export function JobsPanel() {
  const { openDrawer } = useOrchestrationStore();
  const { data: taskSchedules = [] } = useCollection('taskSchedules');
  const { data: workflows = [] } = useCollection('workflows');
  const { data: agents = [] } = useCollection('agents');
  const { data: workflowRuns = [] } = useWorkflowRuns();
  const [tab, setTab] = useState<Tab>('scheduled');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [workflowFilter, setWorkflowFilter] = useState<string>('all');

  const scheduledTasks = useMemo(() => taskSchedules.filter((t) => !!t.cron && t.enabled), [taskSchedules]);
  const heatmap = useMemo(() => buildHeatmap(workflowRuns), [workflowRuns]);

  const workflowOptions = useMemo(() => Array.from(new Set(workflowRuns.map((run) => run.workflowId))), [workflowRuns]);
  const filteredRuns = useMemo(
    () =>
      workflowRuns.filter(
        (run) =>
          (statusFilter === 'all' || run.status === statusFilter) &&
          (workflowFilter === 'all' || run.workflowId === workflowFilter),
      ),
    [workflowRuns, statusFilter, workflowFilter],
  );

  return (
    <div className="mx-auto max-w-[1600px] px-7 pb-12 pt-6">
      <PageHeader
        title="Jobs"
        subtitle="When agents wake up and what they do. Cron, event triggers, and on-demand runs."
        actions={
          <button
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
            onClick={() => openDrawer('job')}
          >
            <Plus />
            New job
          </button>
        }
      />

      <div className="mb-5 flex gap-0.5 border-b border-[var(--border-c)]">
        <button
          className={`-mb-px flex cursor-pointer items-center gap-[7px] whitespace-nowrap border-0 border-b-2 bg-transparent px-3.5 py-2.5 text-[13px] font-medium transition-colors hover:text-[var(--text-0)]${tab === 'scheduled' ? ' border-[var(--accent)] text-[var(--text-0)]' : ' border-transparent text-[var(--text-2)]'}`}
          onClick={() => setTab('scheduled')}
        >
          Scheduled{' '}
          <span className="rounded-lg bg-[var(--bg-3)] px-1.5 py-px text-[11px] font-semibold text-[var(--text-2)]">
            {taskSchedules.length}
          </span>
        </button>
        <button
          className={`-mb-px flex cursor-pointer items-center gap-[7px] whitespace-nowrap border-0 border-b-2 bg-transparent px-3.5 py-2.5 text-[13px] font-medium transition-colors hover:text-[var(--text-0)]${tab === 'event' ? ' border-[var(--accent)] text-[var(--text-0)]' : ' border-transparent text-[var(--text-2)]'}`}
          onClick={() => setTab('event')}
        >
          Event-driven
        </button>
        <button
          className={`-mb-px flex cursor-pointer items-center gap-[7px] whitespace-nowrap border-0 border-b-2 bg-transparent px-3.5 py-2.5 text-[13px] font-medium transition-colors hover:text-[var(--text-0)]${tab === 'manual' ? ' border-[var(--accent)] text-[var(--text-0)]' : ' border-transparent text-[var(--text-2)]'}`}
          onClick={() => setTab('manual')}
        >
          Manual
        </button>
        <button
          className={`-mb-px flex cursor-pointer items-center gap-[7px] whitespace-nowrap border-0 border-b-2 bg-transparent px-3.5 py-2.5 text-[13px] font-medium transition-colors hover:text-[var(--text-0)]${tab === 'history' ? ' border-[var(--accent)] text-[var(--text-0)]' : ' border-transparent text-[var(--text-2)]'}`}
          onClick={() => setTab('history')}
        >
          History
        </button>
      </div>

      {tab === 'history' ? (
        <>
          <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors mb-3 px-2.5 py-1.5">
            <div className="flex flex-wrap items-center gap-2">
              {STATUSES.map((status) => (
                <button
                  key={status}
                  className={`inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border px-2 text-xs font-semibold capitalize text-[var(--text-0)] transition-colors ${statusFilter === status ? 'border-[var(--border-c)] bg-[var(--bg-3)]' : 'border-transparent bg-transparent hover:bg-[var(--bg-3)]'}`}
                  onClick={() => setStatusFilter(status)}
                >
                  {status}
                </button>
              ))}
              <Select
                className="ml-auto text-xs"
                value={workflowFilter}
                onChange={(e) => setWorkflowFilter(e.target.value)}
                title="Filter by workflow"
              >
                <option value="all">All workflows</option>
                {workflowOptions.map((id) => (
                  <option key={id} value={id}>
                    {id}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
            <div className="flex flex-col">
              {filteredRuns.map((run) => (
                <div
                  className="flex items-center gap-3 border-b border-[var(--border-c)] px-4 py-3 transition-colors last:border-b-0 hover:bg-[var(--bg-2)]"
                  key={run.id}
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-3)] text-[var(--text-1)] [&>svg]:h-4 [&>svg]:w-4">
                    <Clock size={14} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-[13.5px] font-semibold">
                      {run.workflowName}{' '}
                      <span
                        className={`inline-flex items-center gap-[5px] rounded-xl border px-2 py-0.5 text-[11px] font-semibold ${run.status === 'failed' ? 'border-[rgba(239,68,68,0.2)] bg-[rgba(239,68,68,0.12)] text-[var(--red)]' : run.status === 'completed' ? 'border-[rgba(16,185,129,0.2)] bg-[rgba(16,185,129,0.12)] text-[var(--green)]' : 'border-[rgba(245,158,11,0.2)] bg-[rgba(245,158,11,0.12)] text-[var(--amber)]'}`}
                      >
                        {run.status}
                      </span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-2)]">
                      Triggered by {run.trigger}
                      {run.error ? ` · ${run.error}` : ''}
                    </div>
                  </div>
                  <div className="shrink-0 text-xs text-[var(--text-2)]">
                    {new Date(run.startedAt).toLocaleString()}
                  </div>
                </div>
              ))}
              {filteredRuns.length === 0 && (
                <EmptyState title="No matching runs." subtitle="Adjust the filters or run a workflow to see history." />
              )}
            </div>
          </div>
        </>
      ) : (
        <div className="mb-3.5 grid gap-3.5 xl:grid-cols-[2fr_1fr]">
          <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
            <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
              <div className="flex items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-[var(--text-2)]">
                Upcoming runs / next 24h
              </div>
            </div>
            <div className="flex flex-col">
              {scheduledTasks.map((task) => {
                const workflow = workflows.find((entry) => entry.id === task.workflowId);
                const agent = agents.find((entry) => entry.id === task.agentId);
                return (
                  <div
                    className="flex items-center gap-3 border-b border-[var(--border-c)] px-4 py-3 transition-colors last:border-b-0 hover:bg-[var(--bg-2)]"
                    key={task.id}
                  >
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[rgba(124,92,255,0.15)] text-[var(--accent)] [&>svg]:h-4 [&>svg]:w-4">
                      <Clock size={14} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-[13.5px] font-semibold">
                        {task.name}{' '}
                        <span className="inline-flex items-center gap-[5px] rounded-xl border px-2 py-0.5 text-[11px] font-semibold border-[var(--border-c)] bg-[var(--bg-3)] text-[var(--text-1)]">
                          {agent?.name ?? 'system'}
                        </span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-2)]">
                        <code className="rounded-[3px] bg-[var(--bg-3)] px-1.5 py-px font-mono text-[11px] text-[var(--text-1)]">
                          {task.cron}
                        </code>{' '}
                        / workflow: {workflow?.name ?? 'none'} / last: {task.lastStatus ?? 'none'}
                      </div>
                    </div>
                    <div className="shrink-0 text-xs text-[var(--text-2)]">
                      {task.nextRunAt ? relativeTime(task.nextRunAt) : 'not scheduled'}
                    </div>
                    <button
                      className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
                      title="Run now"
                      onClick={() => runJob(task.id)}
                    >
                      <Play size={14} />
                    </button>
                    <button
                      className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
                      onClick={() => openDrawer('job', task.id)}
                    >
                      <MoreHorizontal size={14} />
                    </button>
                  </div>
                );
              })}
              {scheduledTasks.length === 0 && (
                <EmptyState title="No scheduled tasks." subtitle="Create a task to schedule work." />
              )}
            </div>
          </div>

          <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
            <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
              <div className="flex items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-[var(--text-2)]">
                Run heatmap / this week
              </div>
            </div>
            <div className="p-4">
              <div className="flex flex-col gap-1.5">
                {DAYS.map((day, i) => (
                  <div key={day} className="flex items-center gap-2">
                    <span className="w-[26px] text-[11px] text-[var(--text-2)]">{day}</span>
                    <div className="grid flex-1 grid-cols-[repeat(24,1fr)] gap-0.5">
                      {(heatmap[i] ?? []).map((cls, h) => (
                        <div
                          key={h}
                          className={`h-3.5 rounded-[2px] ${cls === 'l1' ? 'bg-[rgba(124,92,255,0.3)]' : cls === 'l2' ? 'bg-[rgba(124,92,255,0.55)]' : cls === 'l3' ? 'bg-[rgba(124,92,255,0.85)]' : 'bg-[var(--bg-3)]'}`}
                          title={`${day} ${h}:00`}
                        />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
