import type { Task, TaskStatus } from '@lofiaistudio/shared';
import { EmptyState } from '@/components/ui/feedback';
import { TASK_COLUMNS } from '../taskCatalog';
import { formatDueDate, isOverdue, type AssigneeView } from '../taskBoardHelpers';
import { TaskAssigneeAvatar, UnassignedAvatar } from './shared/TaskAssigneeAvatar';
import { TaskLabelChip } from './shared/TaskLabelChip';
import { TaskPriorityMark } from './shared/TaskPriorityMark';

/**
 * The List view: the same cards, grouped by column.
 *
 * It is a second rendering of one dataset rather than a second dataset — the columns,
 * the filters and the ordering all come from the same helpers the board uses, so the two
 * views cannot disagree about what is on the board.
 */
export function TaskListView({
  columns,
  assigneeFor,
  onOpenCard,
  emptyMessage,
}: {
  columns: Record<TaskStatus, Task[]>;
  assigneeFor: (task: Task) => AssigneeView | null;
  onOpenCard: (id: string) => void;
  emptyMessage: string;
}) {
  const total = TASK_COLUMNS.reduce((sum, column) => sum + (columns[column.id]?.length ?? 0), 0);
  if (total === 0) return <EmptyState title="Nothing here." subtitle={emptyMessage} />;

  return (
    <div className="flex-1 overflow-auto px-5 pb-5">
      {TASK_COLUMNS.map((column) => {
        const cards = columns[column.id] ?? [];
        return (
          <div key={column.id} className="mb-3">
            <div className="mt-3 mb-1.5 flex items-center gap-2 text-[13px] font-bold">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: column.color }} aria-hidden="true" />
              {column.label}
              <span className="text-xs font-normal text-[var(--text-2)]">{cards.length}</span>
            </div>
            {cards.map((task) => {
              const assignee = assigneeFor(task);
              return (
                <button
                  key={task.id}
                  type="button"
                  onClick={() => onOpenCard(task.id)}
                  className="mb-1.5 flex w-full cursor-pointer items-center gap-3 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] px-3 py-2 text-left transition-colors hover:border-[var(--accent)]"
                >
                  <span className="w-6">
                    <TaskPriorityMark priority={task.priority} />
                  </span>
                  {task.key && <span className="w-16 text-xs text-[var(--text-2)]">{task.key}</span>}
                  <b className="flex-1 truncate text-[13.5px] font-semibold">{task.name}</b>
                  {task.labels.map((label) => (
                    <TaskLabelChip key={label} label={label} />
                  ))}
                  <span className="w-14 text-xs text-[var(--text-2)]">
                    {task.dueDate ? (
                      <span className={isOverdue(task) ? 'text-[var(--red)]' : undefined}>
                        {formatDueDate(task.dueDate)}
                      </span>
                    ) : null}
                  </span>
                  {assignee ? <TaskAssigneeAvatar assignee={assignee} /> : <UnassignedAvatar />}
                </button>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
