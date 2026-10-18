import type { Task } from '@lofiaistudio/shared';
import { cn } from '@/lib/utils';
import { formatDueDate, isOverdue, subtaskProgress, type AssigneeView } from '../taskBoardHelpers';
import { TaskAssigneeAvatar, UnassignedAvatar } from './shared/TaskAssigneeAvatar';
import { TaskLabelChip } from './shared/TaskLabelChip';
import { TaskPriorityMark } from './shared/TaskPriorityMark';

/**
 * One card.
 *
 * The whole card is a `<button>`: it opens the drawer and it is draggable, and it holds
 * no nested controls, so a button is the honest element (a clickable `div` would be
 * unreachable by keyboard). Dragging is a convenience on top — the drawer's Status
 * select is the keyboard path for the same move.
 */
export function TaskCard({
  task,
  assignee,
  dragging,
  onOpen,
  onDragStart,
  onDragEnd,
}: {
  task: Task;
  assignee: AssigneeView | null;
  dragging?: boolean;
  onOpen: () => void;
  onDragStart: () => void;
  onDragEnd: () => void;
}) {
  const progress = subtaskProgress(task);
  const late = isOverdue(task);

  return (
    <button
      type="button"
      draggable
      data-task-id={task.id}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onClick={onOpen}
      className={cn(
        'w-full cursor-grab rounded-[11px] border border-[var(--border-c)] bg-[var(--bg-1)] px-3 py-2.5 text-left shadow-[0_1px_2px_rgba(0,0,0,0.06)] transition-colors hover:border-[var(--accent)] active:cursor-grabbing',
        dragging && 'opacity-40',
      )}
    >
      <div className="mb-1 flex items-center gap-1.5 text-[11.5px] text-[var(--text-2)]">
        <TaskPriorityMark priority={task.priority} />
        {task.key && <span>{task.key}</span>}
        {task.source && (
          <span className="rounded-[5px] bg-[var(--bg-3)] px-1.5 text-[10.5px] font-bold">{task.source}</span>
        )}
      </div>

      <div className="mb-1.5 font-semibold text-[var(--text-0)]">{task.name}</div>

      {task.labels.length > 0 && (
        <div className="mb-0.5">
          {task.labels.map((label) => (
            <TaskLabelChip key={label} label={label} />
          ))}
        </div>
      )}

      <div className="mt-1 flex items-center gap-2 text-xs text-[var(--text-2)]">
        {task.dueDate && (
          <span className={late ? 'text-[var(--red)]' : undefined}>
            📅 {formatDueDate(task.dueDate)}
            {late && <span className="sr-only"> (overdue)</span>}
          </span>
        )}
        {progress.total > 0 && (
          <span>
            ☑ {progress.done}/{progress.total}
          </span>
        )}
        {task.comments.length > 0 && <span>💬 {task.comments.length}</span>}
        <span className="flex-1" />
        {assignee ? <TaskAssigneeAvatar assignee={assignee} /> : <UnassignedAvatar />}
      </div>
    </button>
  );
}
