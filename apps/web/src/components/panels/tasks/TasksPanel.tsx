import { EmptyState, PageHeader, relativeTime } from '@/components/ui/feedback';
import { useCollection, useWorkflowRuns, runTask } from '@/lib/queries/collections';
import { useEffect, useMemo, useState } from 'react';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import type { WorkflowRun } from '@lofiaistudio/shared';
import { Clock, MoreHorizontal, Play, Plus } from 'lucide-react';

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
    grid[dayIndex][d.getHours()] += 1;
  }

  const max = Math.max(1, ...grid.flat());
  return grid.map((row) =>
    row.map((count) => {
      if (count === 0) return '';
      const ratio = count / max;
      return ratio > 0.66 ? 'l3' : ratio > 0.33 ? 'l2' : 'l1';
    })
  );
}

export function TasksPanel() {
  const { openDrawer } = useOrchestrationStore();
  const { data: tasks = [] } = useCollection('tasks');
  const { data: workflows = [] } = useCollection('workflows');
  const { data: agents = [] } = useCollection('agents');
  const { data: workflowRuns = [] } = useWorkflowRuns();
  const [tab, setTab] = useState<Tab>('scheduled');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [workflowFilter, setWorkflowFilter] = useState<string>('all');

  
  const scheduledTasks = useMemo(() => tasks.filter((t) => !!t.cron && t.enabled), [tasks]);
  const heatmap = useMemo(() => buildHeatmap(workflowRuns), [workflowRuns]);

  const workflowOptions = useMemo(
    () => Array.from(new Set(workflowRuns.map((run) => run.workflowId))),
    [workflowRuns],
  );
  const filteredRuns = useMemo(
    () =>
      workflowRuns.filter(
        (run) =>
          (statusFilter === 'all' || run.status === statusFilter) &&
          (workflowFilter === 'all' || run.workflowId === workflowFilter)
      ),
    [workflowRuns, statusFilter, workflowFilter],
  );

  return (
    <div className="orch-view">
      <PageHeader
        title="Tasks & Schedules"
        subtitle="When agents wake up and what they do. Cron, event triggers, and on-demand jobs."
        actions={<button className="orch-btn primary" onClick={() => openDrawer('task')}><Plus />New task</button>}
      />

      <div className="orch-subtabs">
        <button className={`orch-subtab${tab === 'scheduled' ? ' active' : ''}`} onClick={() => setTab('scheduled')}>Scheduled <span className="count">{tasks.length}</span></button>
        <button className={`orch-subtab${tab === 'event' ? ' active' : ''}`} onClick={() => setTab('event')}>Event-driven</button>
        <button className={`orch-subtab${tab === 'manual' ? ' active' : ''}`} onClick={() => setTab('manual')}>Manual</button>
        <button className={`orch-subtab${tab === 'history' ? ' active' : ''}`} onClick={() => setTab('history')}>History</button>
      </div>

      {tab === 'history' ? (
        <>
          <div className="orch-card" style={{ padding: '6px 10px', marginBottom: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              {STATUSES.map((status) => (
                <button
                  key={status}
                  className={`orch-btn xs${statusFilter === status ? '' : ' ghost'}`}
                  onClick={() => setStatusFilter(status)}
                  style={{ textTransform: 'capitalize' }}
                >
                  {status}
                </button>
              ))}
              <select
                className="orch-select"
                style={{ marginLeft: 'auto', fontSize: 12 }}
                value={workflowFilter}
                onChange={(e) => setWorkflowFilter(e.target.value)}
                title="Filter by workflow"
              >
                <option value="all">All workflows</option>
                {workflowOptions.map((id) => (
                  <option key={id} value={id}>{id}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="orch-card">
            <div className="orch-list">
              {filteredRuns.map((run) => (
                <div className="orch-row" key={run.id}>
                  <div className="orch-row-icon"><Clock size={14} /></div>
                  <div className="orch-row-main">
                    <div className="orch-row-title">{run.workflowName} <span className={`orch-chip ${run.status === 'failed' ? 'red' : run.status === 'completed' ? 'green' : 'amber'}`}>{run.status}</span></div>
                    <div className="orch-row-sub">Triggered by {run.trigger}{run.error ? ` · ${run.error}` : ''}</div>
                  </div>
                  <div className="orch-row-meta">{new Date(run.startedAt).toLocaleString()}</div>
                </div>
              ))}
              {filteredRuns.length === 0 && <EmptyState title="No matching runs." subtitle="Adjust the filters or run a workflow to see history." />}
            </div>
          </div>
        </>
      ) : (
        <div className="orch-grid orch-grid-2-1" style={{ marginBottom: 14 }}>
          <div className="orch-card">
            <div className="orch-card-header">
              <div className="orch-card-title">Upcoming runs / next 24h</div>
            </div>
            <div className="orch-list">
              {scheduledTasks.map((task) => {
                const workflow = workflows.find((entry) => entry.id === task.workflowId);
                const agent = agents.find((entry) => entry.id === task.agentId);
                return (
                  <div className="orch-row" key={task.id}>
                    <div className="orch-row-icon" style={{ background: 'rgba(124,92,255,0.15)', color: 'var(--accent)' }}>
                      <Clock size={14} />
                    </div>
                    <div className="orch-row-main">
                      <div className="orch-row-title">
                        {task.name} <span className="orch-chip">{agent?.name ?? 'system'}</span>
                      </div>
                      <div className="orch-row-sub">
                        <code className="orch-code">{task.cron}</code> / workflow: {workflow?.name ?? 'none'} / last: {task.lastStatus ?? 'none'}
                      </div>
                    </div>
                    <div className="orch-row-meta">{task.nextRunAt ? relativeTime(task.nextRunAt) : 'not scheduled'}</div>
                    <button className="orch-icon-btn" title="Run now" onClick={() => runTask(task.id)}><Play size={14} /></button>
                    <button className="orch-icon-btn" onClick={() => openDrawer('task', task.id)}><MoreHorizontal size={14} /></button>
                  </div>
                );
              })}
              {scheduledTasks.length === 0 && <EmptyState title="No scheduled tasks." subtitle="Create a task to schedule work." />}
            </div>
          </div>

          <div className="orch-card">
            <div className="orch-card-header">
              <div className="orch-card-title">Run heatmap / this week</div>
            </div>
            <div className="orch-card-body">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {DAYS.map((day, i) => (
                  <div key={day} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <span style={{ width: 26, fontSize: 11, color: 'var(--text-2)' }}>{day}</span>
                    <div className="orch-cron-grid" style={{ flex: 1 }}>
                      {heatmap[i].map((cls, h) => <div key={h} className={`orch-cron-cell${cls ? ' ' + cls : ''}`} title={`${day} ${h}:00`} />)}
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