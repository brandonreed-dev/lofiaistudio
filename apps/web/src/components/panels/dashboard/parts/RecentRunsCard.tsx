import { Workflow } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { WorkflowRun } from '@lofiaistudio/shared';
import { relativeTime } from '@/components/ui/feedback';
import { useWorkflowRuns } from '@/lib/queries/collections';
import { useDashboardStore } from '@/stores/dashboardStore';
import { useWorkflowsStore } from '@/stores/workflowsStore';
import { pathForView } from '@/routes/routePaths';
import { filteredRuns, runDurationLabel } from '../dashboardHelpers';
import type { DashboardRunFilter } from '../types';
import { DashboardCard } from './shared/DashboardCard';
import { StatusPill } from './shared/StatusPill';

const FILTERS: ReadonlyArray<{ value: DashboardRunFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'completed', label: 'Completed' },
  { value: 'failed', label: 'Failed' },
  { value: 'running', label: 'Running' },
];

function statusTone(status: WorkflowRun['status']): 'ok' | 'warn' | 'err' | 'muted' {
  if (status === 'completed') return 'ok';
  if (status === 'failed') return 'err';
  if (status === 'running' || status === 'pending') return 'warn';
  return 'muted';
}

/** The recent runs table, with the mock's status filter and a real duration. */
export function RecentRunsCard({ className }: { className?: string }) {
  const navigate = useNavigate();
  const { data: runs = [] } = useWorkflowRuns();
  const filter = useDashboardStore((state) => state.runStatus);
  const setFilter = useDashboardStore((state) => state.setRunStatus);
  const visible = filteredRuns(runs, filter, 10);

  return (
    <DashboardCard
      title="Recent workflow runs"
      icon={<Workflow />}
      className={className}
      bodyClassName="overflow-x-auto"
      action={
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] p-0.5">
            {FILTERS.map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={filter === option.value}
                onClick={() => setFilter(option.value)}
                className={`cursor-pointer rounded border-0 px-2 py-0.5 text-[11px] font-medium transition-colors ${
                  filter === option.value
                    ? 'bg-[var(--bg-4)] text-[var(--text-0)]'
                    : 'text-[var(--text-2)] hover:text-[var(--text-0)]'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              useWorkflowsStore.getState().setTab('history');
              navigate(pathForView('workflows'));
            }}
            className="cursor-pointer border-0 bg-transparent p-0 text-xs font-semibold text-[var(--accent)]"
          >
            View all
          </button>
        </div>
      }
    >
      {visible.length === 0 ? (
        <div className="px-4 py-8 text-center text-xs text-[var(--text-2)]">No runs match this filter.</div>
      ) : (
        <table className="w-full border-collapse text-[13px]">
          <thead>
            <tr>
              {['Workflow', 'Status', 'Trigger', 'Duration', 'Started'].map((label, index) => (
                <th
                  key={label}
                  scope="col"
                  className={`whitespace-nowrap px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.05em] text-[var(--text-2)] ${
                    index === 0 ? 'text-left' : index === 4 ? 'text-right' : 'text-left'
                  }`}
                >
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map((run) => (
              <tr key={run.id} className="border-t border-[var(--border-c)] hover:bg-[var(--bg-2)]">
                <td className="max-w-[320px] px-4 py-2">
                  <span className="block truncate font-semibold">{run.workflowName}</span>
                </td>
                <td className="px-4 py-2">
                  <StatusPill tone={statusTone(run.status)}>{run.status}</StatusPill>
                </td>
                <td className="px-4 py-2 text-xs text-[var(--text-2)]">{run.trigger}</td>
                <td className="px-4 py-2 text-xs tabular-nums text-[var(--text-2)]">{runDurationLabel(run)}</td>
                <td className="px-4 py-2 text-right text-xs text-[var(--text-3)]">{relativeTime(run.startedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </DashboardCard>
  );
}
