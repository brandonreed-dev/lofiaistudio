import type { RefObject } from 'react';
import { TASK_LABEL_NAMES, TASK_PRIORITIES_TABLE } from '../taskCatalog';
import { useTasksStore } from '@/stores/tasksStore';
import type { AssigneeView } from '../taskBoardHelpers';

/**
 * Search, the three filter selects and the count line.
 *
 * The filters live in the store because the columns, the list and this bar all read
 * them; the search input's ref is handed down from the root because the `/` hotkey
 * focuses it.
 */
export function TaskFilterBar({
  searchRef,
  assignees,
  summary,
}: {
  searchRef: RefObject<HTMLInputElement>;
  assignees: AssigneeView[];
  summary: string;
}) {
  const query = useTasksStore((state) => state.query);
  const assigneeId = useTasksStore((state) => state.assigneeId);
  const priority = useTasksStore((state) => state.priority);
  const label = useTasksStore((state) => state.label);
  const setQuery = useTasksStore((state) => state.setQuery);
  const setAssignee = useTasksStore((state) => state.setAssignee);
  const setPriority = useTasksStore((state) => state.setPriority);
  const setLabel = useTasksStore((state) => state.setLabel);
  const clearFilters = useTasksStore((state) => state.clearFilters);

  const selectClass =
    'h-8 cursor-pointer rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-2 text-[12.5px] text-[var(--text-0)]';

  return (
    <div className="flex flex-wrap items-center gap-2 px-5 pb-2.5">
      <label className="sr-only" htmlFor="tasks-search">
        Search tasks
      </label>
      <input
        id="tasks-search"
        ref={searchRef}
        className="h-8 w-60 rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-2.5 text-[12.5px] outline-none focus:border-[var(--accent)]"
        placeholder="Search tasks…  /"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />

      <label className="sr-only" htmlFor="tasks-assignee">
        Filter by assignee
      </label>
      <select
        id="tasks-assignee"
        className={selectClass}
        value={assigneeId}
        onChange={(event) => setAssignee(event.target.value)}
      >
        <option value="">Anyone</option>
        {assignees.map((assignee) => (
          <option key={assignee.id} value={assignee.id}>
            {assignee.name}
            {assignee.kind === 'agent' ? ' (agent)' : ''}
          </option>
        ))}
      </select>

      <label className="sr-only" htmlFor="tasks-priority">
        Filter by priority
      </label>
      <select
        id="tasks-priority"
        className={selectClass}
        value={priority}
        onChange={(event) => setPriority(event.target.value as typeof priority)}
      >
        <option value="all">Any priority</option>
        {TASK_PRIORITIES_TABLE.map((entry) => (
          <option key={entry.id} value={entry.id}>
            {entry.label}
          </option>
        ))}
      </select>

      <label className="sr-only" htmlFor="tasks-label">
        Filter by label
      </label>
      <select id="tasks-label" className={selectClass} value={label} onChange={(event) => setLabel(event.target.value)}>
        <option value="all">Any label</option>
        {TASK_LABEL_NAMES.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </select>

      <button
        type="button"
        className="h-8 cursor-pointer rounded-md px-2 text-[12.5px] text-[var(--text-2)] hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
        onClick={clearFilters}
      >
        Clear
      </button>

      <span className="flex-1" />
      <span className="text-xs text-[var(--text-2)]" role="status">
        {summary}
      </span>
    </div>
  );
}
