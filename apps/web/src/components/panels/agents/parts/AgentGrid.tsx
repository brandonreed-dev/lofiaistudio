import { Plus } from 'lucide-react';
import type { Agent } from '@lofiaistudio/shared';
import { EmptyState } from '@/components/ui/feedback';
import { useAgentsStore } from '@/stores/agentsStore';
import { AGENT_TEMPLATES } from '../agentCatalog';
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
 * different fixes, so they are different states: the first offers the starter personas
 * and the second offers to clear the filters. The mock's dashed "Add new agent" tile is
 * kept — it is the fastest path once a roster exists.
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
    return <AgentTemplates actions={actions} />;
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

/**
 * The starter personas, shown when the roster is empty.
 *
 * A pure catalogue: picking one creates an agent with that persona through the same
 * create path the drawer uses, then opens it so the model and skills can be set. This
 * is the mock's template picker, moved to where it is actually needed — an empty
 * roster — instead of in front of every new agent.
 */
function AgentTemplates({ actions }: { actions: AgentActions }) {
  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] p-6">
      <h2 className="text-sm font-semibold">Start from a template</h2>
      <p className="mt-1 text-[12.5px] text-[var(--text-2)]">
        An agent needs a model before it can run; you can change everything afterwards.
      </p>
      <div className="mt-4 grid grid-cols-3 gap-2.5 max-[900px]:grid-cols-2 max-[600px]:grid-cols-1">
        {AGENT_TEMPLATES.map((template, index) => (
          <button
            key={template.id}
            type="button"
            onClick={() => void actions.createFromTemplate(template, index)}
            className="cursor-pointer rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-2)] p-3 text-left transition-colors hover:border-[var(--accent)]"
          >
            <strong className="block text-[13px]">{template.name}</strong>
            <span className="mt-0.5 block text-[12px] text-[var(--text-2)]">{template.summary}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
