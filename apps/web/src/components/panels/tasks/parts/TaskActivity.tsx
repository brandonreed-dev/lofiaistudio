import type { Task } from '@lofiaistudio/shared';
import { Avatar } from '@/components/ui/avatar';

/**
 * The card's comment thread, oldest first, with an input that posts on Enter.
 *
 * An agent's comment is written by the panel only when an agent actually answered (see
 * `TaskAgentPanel`), so the avatar's agent shape means "this came from an agent", not
 * "this card is assigned to one".
 */
export function TaskActivity({ task, onComment }: { task: Task; onComment: (body: string) => void }) {
  return (
    <div>
      {task.comments.length === 0 && <p className="text-[12.5px] text-[var(--text-2)]">No comments yet.</p>}
      {task.comments.map((comment) => (
        <div key={comment.id} className="mb-2.5 flex gap-2 text-[13px]">
          <Avatar
            label={comment.authorName.charAt(0).toUpperCase()}
            backgroundColor={comment.kind === 'agent' ? 'var(--accent-2)' : 'var(--bg-3)'}
            color={comment.kind === 'agent' ? '#fff' : 'var(--text-1)'}
            size={22}
            borderRadius={comment.kind === 'agent' ? '7px' : '50%'}
          />
          <div className="min-w-0">
            <b className="text-[12.5px]">{comment.authorName}</b>
            {comment.kind === 'agent' && <span className="ml-1.5 text-[11px] text-[var(--text-2)]">agent</span>}
            <div className="whitespace-pre-wrap text-[var(--text-1)]">{comment.body}</div>
          </div>
        </div>
      ))}
      <input
        className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-1.5 text-[12.5px] outline-none focus:border-[var(--accent)]"
        placeholder="Write a comment, then Enter"
        aria-label="Write a comment"
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return;
          event.preventDefault();
          const value = event.currentTarget.value.trim();
          if (!value) return;
          onComment(value);
          event.currentTarget.value = '';
        }}
      />
    </div>
  );
}
