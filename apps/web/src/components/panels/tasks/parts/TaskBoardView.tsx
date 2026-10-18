import { useState } from 'react';
import type { Task, TaskStatus } from '@lofiaistudio/shared';
import { TASK_COLUMNS } from '../taskCatalog';
import type { AssigneeView } from '../taskBoardHelpers';
import { TaskColumn } from './TaskColumn';

/**
 * The board: five columns, and the drag state that spans them.
 *
 * The dragged card's id lives here rather than in the store because it is ephemeral and
 * only the columns read it — the pattern's rule for state that crosses a component
 * boundary but not a panel one.
 */
export function TaskBoardView({
  columns,
  assigneeFor,
  quickAddColumn,
  onOpenQuickAdd,
  onCloseQuickAdd,
  onCreate,
  onOpenCard,
  onDropCard,
}: {
  columns: Record<TaskStatus, Task[]>;
  assigneeFor: (task: Task) => AssigneeView | null;
  quickAddColumn: TaskStatus | null;
  onOpenQuickAdd: (status: TaskStatus) => void;
  onCloseQuickAdd: () => void;
  onCreate: (status: TaskStatus, title: string) => void;
  onOpenCard: (id: string) => void;
  onDropCard: (id: string, status: TaskStatus, beforeId: string | null) => void;
}) {
  const [draggingId, setDraggingId] = useState<string | null>(null);

  return (
    <div className="flex flex-1 items-start gap-3 overflow-auto px-5 pb-5">
      {TASK_COLUMNS.map((column) => (
        <TaskColumn
          key={column.id}
          column={column}
          cards={columns[column.id] ?? []}
          assigneeFor={assigneeFor}
          quickAddOpen={quickAddColumn === column.id}
          onOpenQuickAdd={() => onOpenQuickAdd(column.id)}
          onCloseQuickAdd={onCloseQuickAdd}
          onCreate={onCreate}
          onOpenCard={onOpenCard}
          draggingId={draggingId}
          onDragStart={setDraggingId}
          onDragEnd={() => setDraggingId(null)}
          onDropCard={(status, beforeId) => {
            const id = draggingId;
            setDraggingId(null);
            if (id) onDropCard(id, status, beforeId);
          }}
        />
      ))}
    </div>
  );
}
