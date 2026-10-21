import { Users } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { DashboardSummary } from '@lofiaistudio/shared';
import { useCollection } from '@/lib/queries/collections';
import { pathForView } from '@/routes/routePaths';
import { DashboardCard } from './shared/DashboardCard';
import { StatusPill } from './shared/StatusPill';

function statusTone(status: string): 'ok' | 'warn' | 'err' | 'muted' {
  if (status === 'active') return 'ok';
  if (status === 'busy') return 'warn';
  if (status === 'offline') return 'err';
  return 'muted';
}

/** The agent roster: real status/model/skill data, no task or success counts. */
export function AgentsCard({ summary, className }: { summary?: DashboardSummary | undefined; className?: string }) {
  const navigate = useNavigate();
  const { data: agents = [] } = useCollection('agents');
  const ordered = agents
    .slice()
    .sort(
      (a, b) =>
        Number(b.status === 'active' || b.status === 'busy') - Number(a.status === 'active' || a.status === 'busy'),
    )
    .slice(0, 4);

  return (
    <DashboardCard
      title="Agents"
      icon={<Users />}
      className={className}
      action={
        <button
          type="button"
          onClick={() => navigate(pathForView('agents'))}
          className="cursor-pointer border-0 bg-transparent p-0 text-xs font-semibold text-[var(--accent)]"
        >
          {summary?.agents.active ?? 0} of {summary?.agents.total ?? agents.length} active →
        </button>
      }
    >
      {ordered.length === 0 ? (
        <div className="py-6 text-center text-xs text-[var(--text-2)]">No agents configured yet.</div>
      ) : (
        <div className="flex flex-col">
          {ordered.map((agent) => (
            <div
              key={agent.id}
              className="flex items-center gap-2 border-t border-[var(--border-c)] py-2 first:border-t-0 first:pt-0"
            >
              <span
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold text-white"
                style={{ background: agent.colorA }}
                aria-hidden="true"
              >
                {agent.name.slice(0, 1).toUpperCase()}
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-semibold">{agent.name}</div>
                <div className="truncate text-[11px] text-[var(--text-3)]">
                  {agent.model} · {agent.skillIds.length} skill{agent.skillIds.length === 1 ? '' : 's'}
                </div>
              </div>
              <StatusPill tone={statusTone(agent.status)}>{agent.status}</StatusPill>
            </div>
          ))}
        </div>
      )}
    </DashboardCard>
  );
}
