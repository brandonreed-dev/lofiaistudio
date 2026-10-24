import { EmptyState } from '@/components/ui/feedback';
import type { ActivityEvent } from '@lofiaistudio/shared';

/**
 * The activity tab: the log rows that name this account.
 *
 * The rows come from the same query the Audit tab reads (`GET /api/activity`), so
 * this tab costs no extra request — it is filtered by `userId` in the panel.
 */
export function UserActivityTab({ activity }: { activity: readonly ActivityEvent[] }) {
  if (activity.length === 0) {
    return <EmptyState title="No recorded activity" subtitle="Nothing in the log names this account yet." />;
  }

  return (
    <ul className="flex flex-col">
      {activity.slice(0, 20).map((event) => (
        <li
          key={event.id}
          className="flex flex-wrap items-center gap-2 border-t border-[var(--border-c)] py-2 text-[13px] first:border-t-0"
        >
          <span className="rounded-lg bg-[var(--bg-3)] px-2 py-0.5 text-[11px] font-semibold">{event.title}</span>
          <span className="min-w-0 flex-1 text-[var(--text-2)]">{event.message}</span>
          <span className="text-xs text-[var(--text-3)]">{new Date(event.createdAt).toLocaleString()}</span>
        </li>
      ))}
    </ul>
  );
}
