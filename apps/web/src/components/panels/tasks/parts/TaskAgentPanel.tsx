import type { Task } from '@lofiaistudio/shared';
import type { AssigneeView } from '../taskBoardHelpers';

/**
 * The hand-off to an agent that owns a card.
 *
 * The mock fakes this: a 2.2s timer appends two canned comments and moves the card to
 * *In review*. Nothing here claims the agent did the work, because nothing can — there
 * is no endpoint that runs an agent against a task. What it does instead is real: it
 * opens the Chat composer with the card's brief, `@`-mentioning the agent, and a mention
 * is exactly what routes a Chat message to that agent's own model and prompt
 * (`useChatStream`). The card's state stays the user's to change.
 */
export function TaskAgentPanel({ assignee, onAsk }: { assignee: AssigneeView; onAsk: () => void }) {
  return (
    <div className="mt-4 flex items-center gap-3 rounded-[10px] bg-[var(--bg-3)] px-3 py-2.5">
      <div className="flex-1">
        <b className="text-[13px]">{assignee.name} is an agent</b>
        <p className="text-xs text-[var(--text-2)]">
          Ask it about this card in Chat. The composer opens with the card&apos;s brief and an @{assignee.name} mention
          — a mention is what routes the message to that agent. Nothing is sent until you send it.
        </p>
      </div>
      <button
        type="button"
        className="shrink-0 cursor-pointer rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 py-1.5 text-[12.5px] font-semibold text-white"
        onClick={onAsk}
      >
        Ask @{assignee.name}
      </button>
    </div>
  );
}

/**
 * The brief the Chat composer is prefilled with.
 *
 * The mention is the last line so the composer's text reads as a request to the agent,
 * and so `useChatStream`'s `@name` match finds it.
 */
export function taskBrief(task: Task, mention?: string): string {
  const lines = [`Task ${task.key ?? task.id}: ${task.name}`];
  if (task.description) lines.push('', task.description);
  const open = task.subtasks.filter((subtask) => !subtask.done);
  if (open.length) lines.push('', `Still open: ${open.map((subtask) => subtask.title).join(', ')}`);
  if (task.dueDate) lines.push('', `Due ${task.dueDate}.`);
  lines.push('', mention ? `@${mention} — what would you do first?` : 'What would you do first?');
  return lines.join('\n');
}
