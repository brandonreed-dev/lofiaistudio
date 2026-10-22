import { Play } from 'lucide-react';
import { relativeTime } from '@/components/ui/feedback';
import type { AgentActions } from '../hooks/useAgentActions';
import { lastActiveAt } from '../agentHelpers';
import { AgentAvatar } from './shared/AgentAvatar';
import { AgentRunBadge, AgentStatusBadge } from './shared/AgentStatusBadge';
import type { RosterItemProps } from './AgentGrid';

/**
 * The roster as rows.
 *
 * The mock's seven-column grid, with the two columns that had no source replaced: the
 * run count is the agent's runs in the loaded window, and the outcome column shows the
 * newest run's real status. An agent that has not run shows `—`, which is a different
 * fact from "failed".
 */
export function AgentList({ items, actions }: { items: RosterItemProps[]; actions: AgentActions }) {
  return (
    <div className="overflow-hidden rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)]">
      {items.map((item) => {
        const { agent, stats, associations } = item;
        return (
          <div
            key={agent.id}
            className="grid grid-cols-[44px_minmax(0,1.4fr)_150px_90px_100px_110px_auto] items-center gap-3 border-b border-[var(--border-c)] px-4 py-2.5 last:border-b-0 hover:bg-[var(--bg-2)]"
          >
            <AgentAvatar agent={agent} size={36} />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={item.onOpen}
                  className="cursor-pointer truncate border-0 bg-transparent p-0 text-left text-[13px] font-semibold text-[var(--text-0)]"
                >
                  {agent.name}
                </button>
                <AgentStatusBadge status={agent.status} />
              </div>
              <div className="truncate text-[12px] text-[var(--text-3)]">{agent.role || 'No role set'}</div>
            </div>
            <span className="truncate text-[12px] text-[var(--text-2)]">{agent.model || 'no model'}</span>
            <span className="text-[12px] text-[var(--text-2)] tabular-nums">
              <strong className="text-[var(--text-0)]">{stats?.runs ?? 0}</strong> runs
            </span>
            <span className="text-[12px] text-[var(--text-2)]">
              {stats?.lastRunStatus ? (
                <AgentRunBadge status={stats.lastRunStatus} />
              ) : (
                <span className="text-[var(--text-3)]">—</span>
              )}
            </span>
            <span className="text-[12px] text-[var(--text-3)]">
              {associations.schedules > 0 ? `${associations.schedules} scheduled` : 'no schedule'}
            </span>
            <span className="flex items-center justify-end gap-1.5">
              <span className="mr-1 text-[11px] text-[var(--text-3)]">
                {agent.lastRunAt ? relativeTime(lastActiveAt(agent)) : 'never run'}
              </span>
              <button
                type="button"
                disabled={actions.busy}
                onClick={() => void actions.run(agent)}
                aria-label={`Run ${agent.name}`}
                className="inline-flex h-6 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] disabled:cursor-not-allowed disabled:opacity-50 [&>svg]:h-3 [&>svg]:w-3"
              >
                <Play />
              </button>
              <button
                type="button"
                onClick={() => actions.edit(agent)}
                className="inline-flex h-6 cursor-pointer items-center whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] hover:bg-[var(--bg-3)]"
              >
                Edit
              </button>
            </span>
          </div>
        );
      })}
    </div>
  );
}
