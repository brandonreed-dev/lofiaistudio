import { useEffect, useRef, useState } from 'react';
import type { Task, TaskStatus } from '@lofiaistudio/shared';
import { cn } from '@/lib/utils';
import type { AssigneeView } from '../taskBoardHelpers';
import type { TaskColumnDef } from '../taskCatalog';
import { TaskCard } from './TaskCard';

/**
 * One board column.
 *
 * It owns the two things only it needs: the *text* of its quick-add input and whether a
 * drag is currently over it. Which column's input is open is not local — the header's
 * "New task" opens the first working column — so that comes from the store.
 *
 * A drop lands either on the column (append) or on a card (`<li>`, insert above it),
 * which is why both carry the drag handlers.
 */
export function TaskColumn({
  column,
  cards,
  assigneeFor,
  quickAddOpen,
  onOpenQuickAdd,
  onCloseQuickAdd,
  onCreate,
  onOpenCard,
  draggingId,
  onDragStart,
  onDragEnd,
  onDropCard,
}: {
  column: TaskColumnDef;
  cards: Task[];
  assigneeFor: (task: Task) => AssigneeView | null;
  quickAddOpen: boolean;
  onOpenQuickAdd: () => void;
  onCloseQuickAdd: () => void;
  onCreate: (status: TaskStatus, title: string) => void;
  onOpenCard: (id: string) => void;
  draggingId: string | null;
  onDragStart: (id: string) => void;
  onDragEnd: () => void;
  onDropCard: (status: TaskStatus, beforeId: string | null) => void;
}) {
  const [draft, setDraft] = useState('');
  const [over, setOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (quickAddOpen) inputRef.current?.focus();
  }, [quickAddOpen]);

  const submit = () => {
    const title = draft.trim();
    if (title) onCreate(column.id, title);
    setDraft('');
  };

  return (
    <section
      className={cn(
        'flex max-h-full w-[290px] flex-none flex-col rounded-[14px] border border-t-[3px] border-transparent bg-[var(--bg-2)]',
        over && draggingId && 'border-[var(--accent)] bg-[var(--bg-3)]',
      )}
      style={{ borderTopColor: over && draggingId ? 'var(--accent)' : column.color }}
      aria-label={`${column.label} column`}
      onDragOver={(event) => {
        if (!draggingId) return;
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        if (!draggingId) return;
        event.preventDefault();
        setOver(false);
        onDropCard(column.id, null);
      }}
    >
      <div className="flex items-center gap-2 px-3 pt-2.5 pb-2">
        <span className="h-2.5 w-2.5 rounded-full" style={{ background: column.color }} aria-hidden="true" />
        <b className="text-[13px]">{column.label}</b>
        <span className="text-xs text-[var(--text-2)]">{cards.length}</span>
        <span className="flex-1" />
        <button
          type="button"
          className="cursor-pointer rounded-md px-1.5 text-[var(--text-2)] hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
          onClick={onOpenQuickAdd}
          aria-label={`Add a card to ${column.label}`}
        >
          ＋
        </button>
      </div>

      <ul className="min-h-10 flex-1 overflow-auto px-2 pb-1.5">
        {cards.map((task) => (
          <li
            key={task.id}
            className="mb-2"
            onDragOver={(event) => {
              if (!draggingId) return;
              event.preventDefault();
            }}
            onDrop={(event) => {
              if (!draggingId) return;
              event.preventDefault();
              event.stopPropagation();
              onDropCard(column.id, task.id);
            }}
          >
            <TaskCard
              task={task}
              assignee={assigneeFor(task)}
              dragging={draggingId === task.id}
              onOpen={() => onOpenCard(task.id)}
              onDragStart={() => onDragStart(task.id)}
              onDragEnd={onDragEnd}
            />
          </li>
        ))}
      </ul>

      {quickAddOpen ? (
        <div className="px-2 pb-2">
          <input
            ref={inputRef}
            className="w-full rounded-md border border-[var(--accent)] bg-[var(--bg-1)] px-2.5 py-2 text-[13px] outline-none"
            placeholder="Card title, then Enter"
            aria-label={`New card in ${column.label}`}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                submit();
              }
              if (event.key === 'Escape') {
                event.preventDefault();
                setDraft('');
                onCloseQuickAdd();
              }
            }}
            onBlur={onCloseQuickAdd}
          />
        </div>
      ) : (
        <button
          type="button"
          className="mx-2 mb-2 cursor-pointer rounded-md px-2 py-1.5 text-left text-xs text-[var(--text-2)] hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
          onClick={onOpenQuickAdd}
        >
          ＋ Add card
        </button>
      )}
    </section>
  );
}
