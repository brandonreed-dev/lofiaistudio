import type { AgentRun } from '@lofiaistudio/shared';
import { relativeTime } from '@/components/ui/feedback';
import { formatRunDuration, runTriggerLabel } from '../../agentHelpers';
import type { AgentRunStats } from '../../types';
import { AgentRunBadge } from '../shared/AgentStatusBadge';

/**
 * The lightbox's Runs tab: the agent's recorded work, in full.
 *
 * One row per recorded run, and the row shows what the recorder measured — status,
 * trigger, duration and when. A run with no measured duration says nothing rather than
 * showing `0s`, and a running one can be stopped from here (the server aborts the
 * request the run is waiting on).
 */
export function AgentRunsTab({
  runs,
  stats,
  onCancel,
  busy,
}: {
  runs: AgentRun[];
  stats: AgentRunStats | undefined;
  onCancel: (runId: string) => void;
  busy: boolean;
}) {
  return (
    <div className="min-h-0 flex-1 overflow-auto p-4">
      <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[12px] text-[var(--text-3)]">
        <span>
          <strong className="text-[var(--text-0)]">{runs.length}</strong> run(s) in the last 7 days
        </span>
        {stats && stats.failed > 0 && <span>{stats.failed} failed</span>}
        {stats && stats.cancelled > 0 && <span>{stats.cancelled} stopped</span>}
        {stats && stats.measuredDurations < stats.runs && (
          <span>
            durations measured for {stats.measuredDurations} of {stats.runs}
          </span>
        )}
      </div>

      {runs.length === 0 ? (
        <p className="rounded-md border border-dashed border-[var(--border-c)] p-4 text-center text-[12.5px] text-[var(--text-3)]">
          No runs recorded in the last 7 days. Runs are recorded for every surface: chat, channel replies, group rooms,
          schedules and manual runs.
        </p>
      ) : (
        <table className="w-full border-collapse text-[12.5px]">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-[0.06em] text-[var(--text-3)]">
              <th className="pb-1.5 font-semibold">Run</th>
              <th className="pb-1.5 font-semibold">Status</th>
              <th className="pb-1.5 font-semibold">Trigger</th>
              <th className="pb-1.5 font-semibold">Duration</th>
              <th className="pb-1.5 font-semibold">When</th>
            </tr>
          </thead>
          <tbody>
            {runs.map((run) => (
              <tr key={run.id} className="border-t border-[var(--border-c)]">
                <td className="max-w-0 py-1.5 pr-2">
                  <span className="block truncate" title={run.label}>
                    {run.label}
                  </span>
                </td>
                <td className="py-1.5 pr-2">
                  <AgentRunBadge status={run.status} />
                </td>
                <td className="py-1.5 pr-2 text-[var(--text-2)]">{runTriggerLabel(run.trigger)}</td>
                <td className="py-1.5 pr-2 tabular-nums text-[var(--text-2)]">
                  {run.durationMs === undefined ? '—' : formatRunDuration(run.durationMs)}
                </td>
                <td className="py-1.5 pr-2 text-[var(--text-3)]">
                  {relativeTime(run.startedAt)}
                  {run.status === 'running' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onCancel(run.id)}
                      className="ml-2 cursor-pointer rounded border border-[var(--border-c)] bg-[var(--bg-3)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--red)] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Stop
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
