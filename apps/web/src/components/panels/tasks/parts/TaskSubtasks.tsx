import type { Task } from '@lofiaistudio/shared';
import { subtaskProgress } from '../taskBoardHelpers';

/**
 * The card's checklist.
 *
 * Tick state is written straight through (`toggleSubtask`), so a checkbox is the card's
 * real state rather than a local draft; the new-subtask input is local, because it is a
 * draft until Enter.
 */
export function TaskSubtasks({
  task,
  onAdd,
  onToggle,
}: {
  task: Task;
  onAdd: (title: string) => void;
  onToggle: (subtaskId: string) => void;
}) {
  const progress = subtaskProgress(task);

  return (
    <div>
      {task.subtasks.map((subtask) => (
        <label key={subtask.id} className="flex cursor-pointer items-center gap-2 py-1 text-[13px]">
          <input
            type="checkbox"
            className="accent-[var(--accent)]"
            checked={subtask.done}
            onChange={() => onToggle(subtask.id)}
          />
          <span className={subtask.done ? 'text-[var(--text-2)] line-through' : undefined}>{subtask.title}</span>
        </label>
      ))}
      <input
        className="mt-1 w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-1.5 text-[12.5px] outline-none focus:border-[var(--accent)]"
        placeholder="＋ Add subtask, then Enter"
        aria-label="Add a subtask"
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return;
          event.preventDefault();
          const value = event.currentTarget.value.trim();
          if (!value) return;
          onAdd(value);
          event.currentTarget.value = '';
        }}
      />
      {progress.total > 0 && (
        <p className="mt-1 text-[11.5px] text-[var(--text-2)]">
          {progress.done} of {progress.total} done
        </p>
      )}
    </div>
  );
}
