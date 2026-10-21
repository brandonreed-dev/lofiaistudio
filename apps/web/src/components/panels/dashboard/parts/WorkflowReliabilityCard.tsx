import { ShieldCheck } from 'lucide-react';
import type { DashboardMetrics } from '@lofiaistudio/shared';
import { formatDuration } from '@/lib/format';
import { useWorkflowRuns } from '@/lib/queries/collections';
import { runSuccessRate, runsInWindow, workflowReliability } from '../dashboardHelpers';
import { DashboardCard } from './shared/DashboardCard';
import { StatusPill } from './shared/StatusPill';

/** Per-workflow success rate from the real run records in the selected window. */
export function WorkflowReliabilityCard({
  metrics,
  className,
}: {
  metrics?: DashboardMetrics | undefined;
  className?: string;
}) {
  const { data: runs = [] } = useWorkflowRuns();
  const scoped = metrics ? runsInWindow(runs, metrics.window.from, metrics.window.to) : [];
  const rows = workflowReliability(scoped).slice(0, 4);
  const overall = runSuccessRate(scoped);
  const failures = rows.reduce((sum, row) => sum + row.failed, 0);

  return (
    <DashboardCard
      title="Workflow reliability"
      icon={<ShieldCheck />}
      className={className}
      action={
        overall !== null ? (
          <StatusPill tone={overall >= 95 ? 'ok' : overall >= 80 ? 'warn' : 'err'}>
            {overall.toFixed(1)}% success
          </StatusPill>
        ) : null
      }
    >
      {rows.length === 0 ? (
        <div className="py-6 text-center text-xs text-[var(--text-2)]">No workflow runs in this period.</div>
      ) : (
        <div className="flex flex-col">
          <div className="mb-2 flex h-2 gap-[2px] overflow-hidden rounded">
            {rows.map((row) => (
              <span
                key={row.workflowId}
                title={`${row.name}: ${row.successRate.toFixed(1)}%`}
                style={{
                  flex: row.runs,
                  background:
                    row.successRate > 95 ? 'var(--green)' : row.successRate > 88 ? 'var(--amber)' : 'var(--red)',
                }}
              />
            ))}
          </div>
          {rows.map((row) => (
            <div key={row.workflowId} className="border-t border-[var(--border-c)] py-2 first:border-t-0 first:pt-0">
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{row.name}</span>
                <StatusPill tone={row.successRate > 95 ? 'ok' : row.successRate > 88 ? 'warn' : 'err'}>
                  {row.successRate.toFixed(1)}%
                </StatusPill>
              </div>
              <div className="text-[11px] text-[var(--text-2)]">
                {row.runs} run{row.runs === 1 ? '' : 's'}
                {row.avgDurationMs !== null ? ` · avg ${formatDuration(row.avgDurationMs)}` : ''}
              </div>
            </div>
          ))}
          {failures > 0 && (
            <p className="mt-1 text-[11px] text-[var(--text-2)]">
              {failures} failed run{failures === 1 ? '' : 's'} in this period. The Activity log has the errors.
            </p>
          )}
        </div>
      )}
    </DashboardCard>
  );
}
