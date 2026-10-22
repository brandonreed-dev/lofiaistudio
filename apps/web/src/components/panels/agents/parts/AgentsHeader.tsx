import { Plus } from 'lucide-react';
import { PageHeader } from '@/components/ui/feedback';

/**
 * The panel's top bar.
 *
 * Creation goes through the shared quick-create drawer (`openDrawer('agent')`), the
 * affordance every other panel uses for "New …", rather than a panel-local modal — the
 * same call the Projects and Workflows redesigns made.
 */
export function AgentsHeader({ onNewAgent }: { onNewAgent: () => void }) {
  return (
    <PageHeader
      title="Agents"
      subtitle="Persistent AI workers with their own personas, skills, memory, and triggers."
      actions={
        <button
          type="button"
          onClick={onNewAgent}
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff] [&>svg]:h-4 [&>svg]:w-4"
        >
          <Plus />
          Add new agent
        </button>
      }
    />
  );
}
