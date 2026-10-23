import type { Agent, AgentRun } from '@lofiaistudio/shared';
import { relativeTime } from '@/components/ui/feedback';
import { Sparkline } from '@/components/ui/metrics';
import { formatRunDuration } from '../../agentHelpers';
import type { AgentActions } from '../../hooks/useAgentActions';
import type { AgentRunStats } from '../../types';
import { AgentRunBadge } from '../shared/AgentStatusBadge';

/**
 * The lightbox's Overview tab.
 *
 * This is the details drawer's content, given a tab of its own: the same measured
 * figures, the same recorded runs, and the same action row. Nothing is derived from
 * `runCount` and nothing is a placeholder — an agent with no runs shows a dash for its
 * success rate rather than a zero, because a figure with no measurement is not zero.
 */
export function AgentOverviewTab({
  agent,
  stats,
  runs,
  actions,
  onConfigure,
  onViewAllRuns,
}: {
  agent: Agent;
  stats: AgentRunStats | undefined;
  runs: AgentRun[];
  actions: AgentActions;
  onConfigure: () => void;
  onViewAllRuns: () => void;
}) {
  const recent = runs.slice(0, 5);
  const lastRun = runs[0];

  return (
    <div className="min-h-0 flex-1 overflow-auto p-4">
      <div className="grid grid-cols-4 gap-2.5 max-[900px]:grid-cols-2">
        <Figure label="Runs (7d)" value={String(stats?.runs ?? 0)} />
        <Figure label="Success" value={stats?.successRate == null ? '—' : `${stats.successRate.toFixed(0)}%`} />
        <Figure
          label="Avg time"
          value={stats?.avgDurationMs == null ? '—' : formatRunDuration(stats.avgDurationMs)}
          hint={
            stats && stats.measuredDurations < stats.runs
              ? `measured ${stats.measuredDurations} of ${stats.runs}`
              : undefined
          }
        />
        <Figure
          label="Tokens"
          value={stats && stats.tokensMeasured > 0 ? stats.tokens.toLocaleString() : '—'}
          hint={stats && stats.tokensMeasured > 0 ? `${stats.tokensMeasured} reported` : 'not reported'}
        />
      </div>

      <Section title="Activity">
        <Sparkline values={stats?.series ?? []} color={agent.colorA} />
        <p className="mt-1 text-[11.5px] text-[var(--text-3)]">
          Runs per day over the last 7 days. Nothing is inferred from the stored <code>runCount</code>.
        </p>
      </Section>

      <Section title="Recent runs">
        {recent.length === 0 ? (
          <p className="text-[12.5px] text-[var(--text-2)]">
            No runs recorded in the last 7 days. Press <strong>Run a task</strong> to give it something to do.
          </p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {recent.map((run) => (
              <li key={run.id} className="flex items-start gap-2 text-[12.5px]">
                <AgentRunBadge status={run.status} />
                <span className="min-w-0 flex-1 truncate">{run.label}</span>
                <span className="shrink-0 text-[11px] text-[var(--text-3)]">
                  {run.durationMs !== undefined ? `${formatRunDuration(run.durationMs)} · ` : ''}
                  {relativeTime(run.startedAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
        {runs.length > recent.length && (
          <button
            type="button"
            onClick={onViewAllRuns}
            className="mt-2 cursor-pointer border-0 bg-transparent p-0 text-[12px] font-semibold text-[var(--accent)]"
          >
            View all {runs.length} runs →
          </button>
        )}
        {lastRun && lastRun.toolsEnabled === false && (
          <p className="mt-2 text-[11.5px] text-[var(--text-3)]">
            Its tools were unavailable on this runtime — agent tool calling is Ollama-only, so the run answered without
            its skills.
          </p>
        )}
      </Section>
      <div className="mt-4 flex flex-wrap gap-1.5">
        <ActionButton onClick={() => actions.chat(agent)}>Chat with {agent.name}</ActionButton>
        <ActionButton disabled={actions.busy} onClick={() => void actions.run(agent)}>
          Run a task
        </ActionButton>
        <ActionButton onClick={onConfigure}>Configure</ActionButton>
      </div>
    </div>
  );
}

function Figure({ label, value, hint }: { label: string; value: string; hint?: string | undefined }) {
  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-2)] p-2.5">
      <div className="text-[11.5px] text-[var(--text-3)]">{label}</div>
      <strong className="text-[19px] tabular-nums">{value}</strong>
      {hint && <div className="text-[10.5px] text-[var(--text-3)]">{hint}</div>}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-4">
      <h3 className="mb-1.5 text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--text-3)]">{title}</h3>
      {children}
    </section>
  );
}

function ActionButton({
  children,
  onClick,
  disabled,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex h-7 cursor-pointer items-center whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-4)] disabled:cursor-not-allowed disabled:opacity-50"
    >
      {children}
    </button>
  );
}
