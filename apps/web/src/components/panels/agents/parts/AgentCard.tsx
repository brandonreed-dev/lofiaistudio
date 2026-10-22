import { Bot, Cpu, Image as ImageIcon, Mic, Play, Star, Volume2 } from 'lucide-react';
import type { Agent } from '@lofiaistudio/shared';
import { relativeTime } from '@/components/ui/feedback';
import { Sparkline } from '@/components/ui/metrics';
import type { AgentActions } from '../hooks/useAgentActions';
import { lastActiveAt } from '../agentHelpers';
import type { AgentAssociations, AgentRunStats } from '../types';
import { AgentCardMenu } from './AgentCardMenu';
import { AgentAvatar } from './shared/AgentAvatar';
import { AgentStatusBadge } from './shared/AgentStatusBadge';

/**
 * One agent, as a card.
 *
 * The figures are real: the counts are actual associations (board cards, schedules,
 * channels) and the sparkline is the agent's daily run series. The mock's
 * `64 tasks · 98% success · 2.1 s avg` row is not carried over as written — it counted
 * `runCount`, which nothing maintained — so the card shows what is known and the run
 * figures live on the KPI row and in the drawer.
 *
 * The name is the button that opens the details drawer; the card itself is not a click
 * target, so no control nests inside another (the Models/Tasks rule).
 */
export function AgentCard({
  agent,
  stats,
  associations,
  isStarred,
  onToggleStar,
  onOpen,
  actions,
}: {
  agent: Agent;
  stats?: AgentRunStats | undefined;
  associations: AgentAssociations;
  isStarred: boolean;
  onToggleStar: () => void;
  onOpen: () => void;
  actions: AgentActions;
}) {
  const chips: Array<{ key: string; icon?: React.ReactNode; label: string }> = [
    { key: 'model', icon: <Cpu size={11} />, label: agent.model || 'no model set' },
    { key: 'project', label: agent.project || 'no project' },
  ];
  if (agent.ttsModel) chips.push({ key: 'tts', icon: <Volume2 size={11} />, label: agent.ttsModel });
  if (agent.sttModel) chips.push({ key: 'stt', icon: <Mic size={11} />, label: agent.sttModel });
  if (agent.avatarImageUrl) chips.push({ key: 'avatar', icon: <ImageIcon size={11} />, label: 'avatar' });
  for (const category of associations.skillCategories) chips.push({ key: `cat-${category}`, label: category });

  return (
    <div
      className={`flex flex-col rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors hover:border-[var(--border-strong)] ${
        agent.status === 'disabled' ? 'opacity-60' : ''
      }`}
    >
      <div className="flex items-start gap-3.5 p-4 pb-2">
        <AgentAvatar agent={agent} size={48} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={onOpen} className="cursor-pointer border-0 bg-transparent p-0 text-left">
              <strong className="text-sm text-[var(--text-0)]">{agent.name}</strong>
            </button>
            <AgentStatusBadge status={agent.status} />
            <button
              type="button"
              aria-label={isStarred ? `Unstar ${agent.name}` : `Star ${agent.name}`}
              aria-pressed={isStarred}
              onClick={onToggleStar}
              className="ml-auto flex h-5 w-5 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
            >
              <Star size={12} fill={isStarred ? 'currentColor' : 'none'} />
            </button>
            <AgentCardMenu agent={agent} associations={associations} actions={actions} />
          </div>
          <button
            type="button"
            onClick={onOpen}
            className="mt-0.5 block w-full cursor-pointer border-0 bg-transparent p-0 text-left"
          >
            <span className="block text-[12.5px] text-[var(--text-2)]">{agent.role || 'No role set'}</span>
            <span className="mt-2 line-clamp-2 block text-[12.5px] leading-[1.45] text-[var(--text-1)]">
              {agent.systemPrompt || 'No system prompt configured.'}
            </span>
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5 px-4">
        {chips.map((chip) => (
          <span
            key={chip.key}
            className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-c)] bg-[var(--bg-3)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--text-1)]"
          >
            {chip.icon}
            {chip.label}
          </span>
        ))}
        {associations.skills + associations.attachedWorkflows === 0 && (
          <span className="inline-flex items-center rounded-xl border border-[var(--border-c)] px-2 py-0.5 text-[10.5px] text-[var(--text-3)]">
            no skills attached
          </span>
        )}
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2 border-y border-[var(--border-c)] px-4 py-2">
        <Stat label="cards" value={associations.cards} />
        <Stat label="schedules" value={associations.schedules} />
        <Stat label="channels" value={associations.channels} />
      </div>

      {stats && stats.runs > 0 && (
        <div className="px-4 pt-2">
          <Sparkline values={stats.series} color={agent.colorA} />
        </div>
      )}

      <div className="mt-auto flex flex-wrap items-center gap-1.5 p-4 pt-3">
        <button
          type="button"
          onClick={() => actions.chat(agent)}
          className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-4)] [&>svg]:h-3 [&>svg]:w-3"
        >
          <Bot />
          Chat
        </button>
        <button
          type="button"
          disabled={actions.busy}
          onClick={() => void actions.run(agent)}
          className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-4)] disabled:cursor-not-allowed disabled:opacity-50 [&>svg]:h-3 [&>svg]:w-3"
        >
          <Play />
          Run
        </button>
        <button
          type="button"
          onClick={() => actions.edit(agent)}
          className="inline-flex h-6 cursor-pointer items-center whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
        >
          Edit
        </button>
        <span className="ml-auto text-[11px] text-[var(--text-3)]">
          {agent.lastRunAt
            ? `Active ${relativeTime(lastActiveAt(agent))}`
            : `Changed ${relativeTime(lastActiveAt(agent))}`}
        </span>
      </div>
    </div>
  );
}

/** One real association count. A zero here means nothing references the agent. */
function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <strong className="block text-[15px] tabular-nums">{value}</strong>
      <span className="text-[11px] text-[var(--text-3)]">{label}</span>
    </div>
  );
}
