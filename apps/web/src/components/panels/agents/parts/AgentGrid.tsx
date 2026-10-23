import { Plus } from 'lucide-react';
import type { Agent } from '@lofiaistudio/shared';
import { EmptyState } from '@/components/ui/feedback';
import { useAgentsStore } from '@/stores/agentsStore';
import type { AgentActions } from '../hooks/useAgentActions';
import type { AgentAssociations, AgentRunStats } from '../types';
import { AgentCard } from './AgentCard';

export interface RosterItemProps {
  agent: Agent;
  stats: AgentRunStats | undefined;
  associations: AgentAssociations;
  isStarred: boolean;
  onToggleStar: () => void;
  onOpen: () => void;
  actions: AgentActions;
}

/**
 * The card grid, plus the two empty states.
 *
 * "No agents at all" and "no agents match your filters" are different problems with
 * different fixes, so they are different states: the first offers to create one, the
 * second offers to clear the filters. The starter personas live in the editor's picker
 * now — one place to choose a persona rather than two.
 */
export function AgentGrid({
  items,
  actions,
  onNewAgent,
  filtered,
}: {
  items: RosterItemProps[];
  actions: AgentActions;
  onNewAgent: () => void;
  /** True when a filter is hiding rows, so the empty state can say so. */
  filtered: boolean;
}) {
  const clearFilters = useAgentsStore((state) => state.clearFilters);

  if (items.length === 0) {
    if (filtered) {
      return (
        <EmptyState
          title="No agents match these filters."
          action={
            <button
              type="button"
              onClick={clearFilters}
              className="cursor-pointer rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-3 py-1 text-xs font-semibold"
            >
              Clear filters
            </button>
          }
        />
      );
    }
    return (
      <EmptyState
        title="No agents yet."
        subtitle="An agent needs a model before it can run; you can change everything afterwards."
        action={
          <button
            type="button"
            onClick={onNewAgent}
            className="cursor-pointer rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 py-1 text-xs font-semibold text-white"
          >
            Add new agent
          </button>
        }
      />
    );
  }

  return (
    <div className="grid grid-cols-3 gap-3.5 max-[1100px]:grid-cols-2 max-[700px]:grid-cols-1">
      {items.map((item) => (
        <AgentCard
          key={item.agent.id}
          agent={item.agent}
          stats={item.stats}
          associations={item.associations}
          isStarred={item.isStarred}
          onToggleStar={item.onToggleStar}
          onOpen={item.onOpen}
          actions={actions}
        />
      ))}
      <button
        type="button"
        onClick={onNewAgent}
        className="flex min-h-[200px] cursor-pointer flex-col items-center justify-center gap-2 rounded-[10px] border border-dashed border-[var(--border-c)] bg-transparent text-[var(--text-2)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
      >
        <Plus />
        Add new agent
      </button>
    </div>
  );
}
