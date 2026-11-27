import { Plus } from 'lucide-react';
import { PageHeader } from '@/components/ui/feedback';
import { cn } from '@/lib/utils';
import { ProjectScopeSelect } from '../../shared/ProjectScopeSelect';
import { ModelParamsChip } from '../../shared/params/ModelParamsChip';
import { useTasksStore } from '@/stores/tasksStore';

/**
 * The board's header: which project, which layout, what is synced, and how to add a card.
 *
 * The project picker is the **shared** scope control, not a board-local select: switching project
 * here switches it for every panel (the Projects page is the operational hub), and the board no
 * longer keeps a second copy of the value in `tasksStore`. The sync pill states the real integration
 * status — it is not a decorative "connected" badge.
 */
export function TaskBoardHeader({
  connectedIntegrations,
  onNewTask,
  onOpenIntegrations,
  onOpenParams,
}: {
  connectedIntegrations: string[];
  onNewTask: () => void;
  onOpenIntegrations: () => void;
  onOpenParams: () => void;
}) {
  const view = useTasksStore((state) => state.view);
  const setView = useTasksStore((state) => state.setView);

  const synced = connectedIntegrations.length > 0;

  return (
    <PageHeader
      title="Tasks"
      subtitle="Everything in flight, from idea to done. Cards move across the board; agents and people can both own one."
      actions={
        <>
          <ProjectScopeSelect id="tasks-scope" />

          <div
            className="inline-flex rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] p-0.5"
            role="group"
            aria-label="Board layout"
          >
            {(['board', 'list'] as const).map((option) => (
              <button
                key={option}
                type="button"
                className={cn(
                  'cursor-pointer rounded px-2.5 py-1 text-[12.5px] font-medium capitalize transition-colors',
                  view === option ? 'bg-[var(--bg-4)] text-[var(--text-0)]' : 'text-[var(--text-2)]',
                )}
                aria-pressed={view === option}
                onClick={() => setView(option)}
              >
                {option === 'board' ? '▦ Board' : '☰ List'}
              </button>
            ))}
          </div>

          <button
            type="button"
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-[var(--border-c)] bg-[var(--bg-1)] px-3 text-xs font-semibold"
            onClick={onOpenIntegrations}
            title={
              synced
                ? `Connected: ${connectedIntegrations.join(', ')}`
                : 'No issue tracker is connected yet — open Integrations to connect one'
            }
          >
            <span
              className={cn('h-2 w-2 rounded-full', synced ? 'bg-[var(--green)]' : 'bg-[var(--text-3)]')}
              aria-hidden="true"
            />
            <Plus size={14} aria-hidden="true" />
            Integration
          </button>

          <ModelParamsChip onOpen={onOpenParams} />

          <button
            type="button"
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
            onClick={onNewTask}
          >
            <Plus size={14} aria-hidden="true" /> New task
          </button>
        </>
      }
    />
  );
}
