import type { AgentRunStatus, AgentStatus } from '@lofiaistudio/shared';
import { cn } from '@/lib/utils';
import { AGENT_STATUS_META, type AgentStatusMeta } from '../../agentCatalog';
import { runStatusLabel } from '../../agentHelpers';

/** The stored status, as a chip with its dot. */
export function AgentStatusBadge({ status, className }: { status: AgentStatus; className?: string }) {
  /**
   * Read defensively: the type says every row carries one of the four statuses, but a
   * row written by an older build (or imported) can hold anything, and a missing table
   * entry used to throw `Cannot read properties of undefined (reading 'color')` in the
   * middle of rendering the roster.
   */
  const meta = AGENT_STATUS_META[status] as AgentStatusMeta | undefined;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-[5px] rounded-xl border border-[var(--border-c)] bg-[var(--bg-3)] px-2 py-0.5 text-[11px] font-semibold',
        className,
      )}
      style={{ color: meta?.color ?? 'var(--text-2)' }}
    >
      <span className="inline-block h-[7px] w-[7px] rounded-full bg-current" aria-hidden="true" />
      {meta?.label ?? String(status ?? 'unknown')}
    </span>
  );
}

const RUN_TONE: Record<AgentRunStatus, string> = {
  completed: 'var(--green)',
  running: 'var(--amber)',
  failed: 'var(--red)',
  cancelled: 'var(--text-2)',
};

/**
 * A run's outcome, as a chip.
 *
 * Deliberately separate from the status chip: `completed` reads as "success" here,
 * and `running` is a real in-flight run rather than the agent's stored busy flag.
 */
export function AgentRunBadge({ status, className }: { status: AgentRunStatus; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-xl border border-[var(--border-c)] bg-[var(--bg-3)] px-2 py-0.5 text-[11px] font-semibold',
        className,
      )}
      style={{ color: RUN_TONE[status] }}
    >
      {runStatusLabel(status)}
    </span>
  );
}
