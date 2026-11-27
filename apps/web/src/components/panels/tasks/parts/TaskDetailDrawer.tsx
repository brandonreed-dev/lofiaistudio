import { useState } from 'react';
import type { Agent, Project, Task, TaskStatus, Workflow } from '@lofiaistudio/shared';
import { TASK_STATUSES } from '@lofiaistudio/shared';
import { TASK_COLUMNS, TASK_LABELS, TASK_LABEL_NAMES, TASK_PRIORITIES_TABLE } from '../taskCatalog';
import type { AssigneeView } from '../taskBoardHelpers';
import { TaskActivity } from './TaskActivity';
import { TaskAgentPanel } from './TaskAgentPanel';
import { TaskSubtasks } from './TaskSubtasks';
import { TaskAssigneeAvatar } from './shared/TaskAssigneeAvatar';
import { AiAssist, type AiAssistOption } from '../../shared/AiAssist';

const TASK_ASSIST_OPTIONS: AiAssistOption[] = [
  {
    id: 'clarify',
    label: 'Clarify the task',
    instruction: 'Rewrite the description so the goal and scope are unambiguous.',
  },
  {
    id: 'subtasks',
    label: 'Break into steps',
    instruction: 'Break the work into a short checklist of concrete steps.',
  },
  { id: 'acceptance', label: 'Acceptance criteria', instruction: 'Add clear acceptance criteria for this task.' },
  {
    id: 'estimate',
    label: 'Add an estimate',
    instruction: 'Suggest a rough effort estimate and explain the assumption.',
  },
  { id: 'shorten', label: 'Shorten', instruction: 'Make the description concise and easy to scan.' },
  { id: 'professional', label: 'Professional tone', instruction: 'Rewrite in a clear, professional tone.' },
];

/**
 * The card drawer: everything about one card.
 *
 * Rendered with `key={task.id}` by the panel, so switching cards resets the title and
 * description drafts without an effect. Selects and label toggles write straight through
 * — they are single deliberate choices — while the two free-text fields keep a draft and
 * save on blur or Enter, so typing does not become one write per keystroke.
 */
export function TaskDetailDrawer({
  task,
  assignee,
  assignees,
  agent,
  projects,
  workflows,
  onClose,
  onUpdate,
  onDelete,
  onAddSubtask,
  onToggleSubtask,
  onAddComment,
  onAskAgent,
  onRunWorkflow,
}: {
  task: Task;
  assignee: AssigneeView | null;
  assignees: AssigneeView[];
  agent: Agent | null;
  projects: Project[];
  workflows: Workflow[];
  onClose: () => void;
  onUpdate: (patch: Partial<Task>) => void;
  onDelete: () => void;
  onAddSubtask: (title: string) => void;
  onToggleSubtask: (subtaskId: string) => void;
  onAddComment: (body: string) => void;
  onAskAgent: () => void;
  onRunWorkflow: (workflowId: string) => void;
}) {
  const [title, setTitle] = useState(task.name);
  const [description, setDescription] = useState(task.description ?? '');

  const saveTitle = () => {
    const next = title.trim();
    if (!next || next === task.name) {
      setTitle(task.name);
      return;
    }
    onUpdate({ name: next });
  };

  const saveDescription = () => {
    const next = description.trim();
    if (next === (task.description ?? '')) return;
    onUpdate({ description: next });
  };

  const field =
    'w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2 py-1.5 text-[12.5px] outline-none focus:border-[var(--accent)]';
  const section = 'mt-4 mb-1.5 text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--text-2)]';

  return (
    <aside
      className="fixed top-0 right-0 bottom-0 z-20 flex w-[min(440px,100vw)] flex-col border-l border-[var(--border-c)] bg-[var(--bg-1)] shadow-[var(--shadow-lg)]"
      aria-label="Task details"
    >
      <div className="flex items-center gap-2 border-b border-[var(--border-c)] px-4 py-3">
        {task.key && <span className="text-xs text-[var(--text-2)]">{task.key}</span>}
        {task.source && (
          <span className="rounded-[5px] bg-[var(--bg-3)] px-1.5 text-[10.5px] font-bold">{task.source}</span>
        )}
        {task.source && task.externalUrl && (
          <a className="text-xs text-[var(--accent)]" href={task.externalUrl} target="_blank" rel="noreferrer noopener">
            Open in {task.source} ↗
          </a>
        )}
        <span className="flex-1" />
        <button
          type="button"
          className="cursor-pointer rounded-md px-2 py-1 text-[var(--text-2)] hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
          onClick={onDelete}
          aria-label="Delete task"
          title="Delete this task"
        >
          🗑
        </button>
        <button
          type="button"
          className="cursor-pointer rounded-md px-2 py-1 text-[var(--text-2)] hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
          onClick={onClose}
          aria-label="Close task details"
        >
          ✕
        </button>
      </div>

      <div className="flex-1 overflow-auto px-4 pb-6">
        <label className="sr-only" htmlFor="task-title">
          Title
        </label>
        <input
          id="task-title"
          className="mt-3 w-full border-0 bg-transparent py-0.5 text-[19px] font-bold outline-none"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          onBlur={saveTitle}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
          }}
        />

        <div className="mt-3 grid grid-cols-[100px_1fr] items-center gap-x-2.5 gap-y-2">
          <label className="text-[12.5px] text-[var(--text-2)]" htmlFor="task-status">
            Status
          </label>
          <select
            id="task-status"
            className={field}
            value={task.status}
            onChange={(event) => onUpdate({ status: event.target.value as TaskStatus })}
          >
            {TASK_STATUSES.map((status) => (
              <option key={status} value={status}>
                {TASK_COLUMNS.find((column) => column.id === status)?.label ?? status}
              </option>
            ))}
          </select>

          <label className="text-[12.5px] text-[var(--text-2)]" htmlFor="task-priority">
            Priority
          </label>
          <select
            id="task-priority"
            className={field}
            value={task.priority}
            onChange={(event) => onUpdate({ priority: event.target.value as Task['priority'] })}
          >
            {TASK_PRIORITIES_TABLE.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.label}
              </option>
            ))}
          </select>

          <label className="text-[12.5px] text-[var(--text-2)]" htmlFor="task-assignee">
            Assignee
          </label>
          <div className="flex items-center gap-2">
            {assignee && <TaskAssigneeAvatar assignee={assignee} size={20} />}
            <select
              id="task-assignee"
              className={field}
              value={task.assigneeId ?? ''}
              onChange={(event) => onUpdate({ assigneeId: event.target.value })}
            >
              <option value="">Unassigned</option>
              {assignees.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                  {option.kind === 'agent' ? ' (agent)' : ''}
                </option>
              ))}
            </select>
          </div>

          <label className="text-[12.5px] text-[var(--text-2)]" htmlFor="task-project">
            Project
          </label>
          <select
            id="task-project"
            className={field}
            value={task.projectId ?? ''}
            onChange={(event) => onUpdate({ projectId: event.target.value })}
          >
            <option value="">No project</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>

          <label className="text-[12.5px] text-[var(--text-2)]" htmlFor="task-due">
            Due
          </label>
          <input
            id="task-due"
            type="date"
            className={field}
            value={task.dueDate ?? ''}
            onChange={(event) => onUpdate({ dueDate: event.target.value })}
          />
        </div>

        <div className="mt-3">
          {TASK_LABEL_NAMES.map((name) => {
            const on = task.labels.includes(name);
            return (
              <button
                key={name}
                type="button"
                className="mr-1 mb-1 cursor-pointer rounded-full border px-2 py-[1px] text-[11px] font-semibold"
                style={{
                  borderColor: TASK_LABELS[name],
                  background: on ? TASK_LABELS[name] : 'transparent',
                  color: on ? '#fff' : TASK_LABELS[name],
                }}
                aria-pressed={on}
                onClick={() =>
                  onUpdate({ labels: on ? task.labels.filter((l) => l !== name) : [...task.labels, name] })
                }
              >
                {name}
              </button>
            );
          })}
        </div>

        {agent && assignee && <TaskAgentPanel assignee={assignee} onAsk={onAskAgent} />}

        <div className="flex items-center justify-between gap-2">
          <p className={section}>Description</p>
          <AiAssist
            value={description}
            onChange={setDescription}
            onApply={(text) => onUpdate({ description: text })}
            context={`a task titled "${task.name}" in the ${task.status.replace('_', ' ')} column`}
            options={TASK_ASSIST_OPTIONS}
          />
        </div>
        <textarea
          className={`${field} min-h-[90px] resize-y`}
          placeholder="Add details, acceptance criteria, links…"
          aria-label="Description"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          onBlur={saveDescription}
        />

        <p className={section}>
          Subtasks
          {task.subtasks.length > 0
            ? ` (${task.subtasks.filter((subtask) => subtask.done).length}/${task.subtasks.length})`
            : ''}
        </p>
        <TaskSubtasks task={task} onAdd={onAddSubtask} onToggle={onToggleSubtask} />

        <p className={section}>Linked</p>
        <div className="flex items-center gap-2">
          <label className="sr-only" htmlFor="task-workflow">
            Linked workflow
          </label>
          <select
            id="task-workflow"
            className={field}
            value={task.linkedWorkflowId ?? ''}
            onChange={(event) => onUpdate({ linkedWorkflowId: event.target.value })}
          >
            <option value="">No workflow</option>
            {workflows.map((workflow) => (
              <option key={workflow.id} value={workflow.id}>
                {workflow.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="shrink-0 cursor-pointer rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-1.5 text-[12.5px] font-semibold disabled:opacity-50"
            disabled={!task.linkedWorkflowId}
            title={task.linkedWorkflowId ? 'Run this card’s workflow now' : 'Link a workflow first'}
            onClick={() => task.linkedWorkflowId && onRunWorkflow(task.linkedWorkflowId)}
          >
            ▶ Run
          </button>
        </div>
        <p className="mt-1.5 text-[11.5px] text-[var(--text-2)]">
          Linking an email or a calendar event is not wired yet — the Inbox and Calendar pickers it would need do not
          exist.
        </p>

        <p className={section}>Activity</p>
        <TaskActivity task={task} onComment={onAddComment} />
      </div>
    </aside>
  );
}
