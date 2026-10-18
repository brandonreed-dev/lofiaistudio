import type { Project } from '@lofiaistudio/shared';
import { PageHeader } from '@/components/ui/feedback';
import { cn } from '@/lib/utils';
import { useTasksStore } from '@/stores/tasksStore';

/**
 * The board's header: which project, which layout, what is synced, and how to add a card.
 *
 * The project list is the real `projects` collection (the mock's three options were
 * literals) and the sync pill states the real integration status — it is not a
 * decorative "connected" badge.
 */
export function TaskBoardHeader({
  projects,
  connectedIntegrations,
  onNewTask,
  onOpenIntegrations,
}: {
  projects: Project[];
  connectedIntegrations: string[];
  onNewTask: () => void;
  onOpenIntegrations: () => void;
}) {
  const view = useTasksStore((state) => state.view);
  const setView = useTasksStore((state) => state.setView);
  const projectId = useTasksStore((state) => state.projectId);
  const setProjectId = useTasksStore((state) => state.setProjectId);

  const synced = connectedIntegrations.length > 0;

  return (
    <PageHeader
      title="Tasks"
      subtitle="Everything in flight, from idea to done. Cards move across the board; agents and people can both own one."
      actions={
        <>
          <label className="sr-only" htmlFor="tasks-project">
            Project
          </label>
          <select
            id="tasks-project"
            className="h-8 cursor-pointer rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-2 text-[12.5px] text-[var(--text-0)]"
            value={projectId}
            onChange={(event) => setProjectId(event.target.value)}
          >
            <option value="">All projects</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>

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
            {synced ? `${connectedIntegrations.join(' + ')}` : 'Connect Linear, Jira…'}
          </button>

          <button
            type="button"
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
            onClick={onNewTask}
          >
            ＋ New task <span className="text-[11px] opacity-70">C</span>
          </button>
        </>
      }
    />
  );
}
