import { useEffect } from 'react';
import { X } from 'lucide-react';
import type { Agent, AgentRun } from '@lofiaistudio/shared';
import { relativeTime } from '@/components/ui/feedback';
import type { AgentActions } from '../hooks/useAgentActions';
import { deleteImpact, formatRunDuration } from '../agentHelpers';
import type { AgentAssociations, AgentRunStats } from '../types';
import { AgentAvatar } from './shared/AgentAvatar';
import { AgentRunBadge, AgentStatusBadge } from './shared/AgentStatusBadge';

/**
 * One agent's details, as a right-hand overlay.
 *
 * The mock's Overview and Runs tabs, made real: the figures are the agent's recorded
 * runs, the list is the actual rows, and "wired to" is a lookup over the collections
 * that reference it. There is no Configure tab here — editing is the shared
 * quick-create drawer (`openDrawer('agent')`), the affordance every other panel uses —
 * and no fabricated "memory" or "trigger" switches, because the agent has no such
 * fields to write.
 *
 * Escape closes it from anywhere inside, which the panel's hotkey hook delegates here.
 */
export function AgentDetailsDrawer({
  agent,
  stats,
  associations,
  runs,
  actions,
  onClose,
}: {
  agent: Agent;
  stats: AgentRunStats | undefined;
  associations: AgentAssociations;
  runs: AgentRun[];
  actions: AgentActions;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const lastRun = runs[0];

  return (
    <aside
      aria-label={`${agent.name} details`}
      className="absolute right-3 top-3 bottom-3 z-10 flex w-[380px] max-w-[92vw] flex-col overflow-hidden rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] shadow-[0_10px_30px_rgba(0,0,0,0.3)]"
    >
      <div className="flex items-center gap-3 border-b border-[var(--border-c)] p-3.5">
        <AgentAvatar agent={agent} size={40} />
        <div className="min-w-0 flex-1">
          <strong className="block truncate text-[15px]">{agent.name}</strong>
          <div className="mt-0.5 flex items-center gap-2">
            <AgentStatusBadge status={agent.status} />
            <span className="truncate text-[11.5px] text-[var(--text-3)]">{agent.role || 'No role set'}</span>
          </div>
        </div>
        <button
          type="button"
          aria-label="Close details"
          onClick={onClose}
          className="cursor-pointer rounded-md border-0 bg-transparent p-1 text-[var(--text-2)] hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
        >
          <X size={14} />
        </button>
      </div>

      <div className="flex-1 overflow-auto p-3.5">
        <div className="grid grid-cols-2 gap-2">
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

        <Section title="Wired to">
          <Row label="Board cards" value={`${associations.cards} (${associations.cardsDone} done)`} />
          <Row
            label="Schedules"
            value={
              associations.schedules === 0
                ? 'none'
                : `${associations.schedulesEnabled} of ${associations.schedules} enabled${
                    associations.nextRunAt ? ` · next ${new Date(associations.nextRunAt).toLocaleString()}` : ''
                  }`
            }
          />
          <Row label="Channels" value={associations.channels === 0 ? 'none' : String(associations.channels)} />
          <Row label="Group rooms" value={associations.rooms === 0 ? 'none' : String(associations.rooms)} />
          <Row
            label="Referenced by"
            value={`${associations.workflows} workflow(s) · ${associations.projects} project(s)`}
          />
          <Row
            label="Skills"
            value={
              associations.skills + associations.attachedWorkflows === 0
                ? 'none attached'
                : `${associations.skills} skill(s) · ${associations.attachedWorkflows} workflow(s)`
            }
          />
          {associations.skillCategories.length > 0 && (
            <Row label="Tool set" value={associations.skillCategories.join(', ')} />
          )}
        </Section>

        <Section title="Runs">
          {runs.length === 0 ? (
            <p className="text-[12.5px] text-[var(--text-2)]">
              No runs recorded in the last 7 days. Press <strong>Run</strong> to give it a task.
            </p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {runs.slice(0, 8).map((run) => (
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
          {lastRun && lastRun.toolsEnabled === false && (
            <p className="mt-2 text-[11.5px] text-[var(--text-3)]">
              Its tools were unavailable on this runtime — agent tool calling is Ollama-only, so the run answered
              without its skills.
            </p>
          )}
          <p className="mt-2 text-[11.5px] text-[var(--text-3)]">
            Runs are recorded for every surface: chat, channel replies, group rooms, schedules and manual runs.
          </p>
        </Section>
      </div>

      <div className="flex flex-wrap gap-1.5 border-t border-[var(--border-c)] p-3.5">
        <ActionButton onClick={() => actions.chat(agent)}>Chat</ActionButton>
        <ActionButton disabled={actions.busy} onClick={() => void actions.run(agent)}>
          Run
        </ActionButton>
        <ActionButton onClick={() => actions.edit(agent)}>Edit</ActionButton>
        <ActionButton onClick={() => void actions.duplicate(agent)}>Duplicate</ActionButton>
        <ActionButton
          onClick={() => void actions.setStatus(agent, agent.status === 'disabled' ? 'active' : 'disabled')}
        >
          {agent.status === 'disabled' ? 'Enable' : 'Disable'}
        </ActionButton>
        <ActionButton danger onClick={() => void actions.remove(agent, deleteImpact(agent, associations))}>
          Delete
        </ActionButton>
      </div>
    </aside>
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

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline gap-2 py-0.5 text-[12.5px]">
      <span className="text-[var(--text-2)]">{label}</span>
      <span className="ml-auto text-right text-[var(--text-0)]">{value}</span>
    </div>
  );
}

function ActionButton({
  children,
  onClick,
  disabled,
  danger,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex h-7 cursor-pointer items-center whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 text-xs font-semibold transition-colors hover:bg-[var(--bg-4)] disabled:cursor-not-allowed disabled:opacity-50 ${
        danger ? 'text-[var(--red)]' : 'text-[var(--text-0)]'
      }`}
    >
      {children}
    </button>
  );
}
