import { Clock, Pencil, Trash2 } from 'lucide-react';
import { useAppDialog } from '@/components/ui/dialog';
import { useInboxStore } from '@/stores/inboxStore';
import { describeScheduledEmail, pendingScheduledEmails } from '../inboxHelpers';

interface ScheduledEmailsProps {
  onFeedback: (message: string) => void;
}

/**
 * Queued mail: what is still waiting to go out, when, and the two things you can
 * do about it — reschedule it or cancel it. Recently sent/failed mail is counted
 * but not listed, because it is history rather than something to act on.
 */
export function ScheduledEmails({ onFeedback }: ScheduledEmailsProps) {
  const dialog = useAppDialog();
  const scheduledEmails = useInboxStore((state) => state.scheduledEmails);
  const updateScheduledEmail = useInboxStore((state) => state.updateScheduledEmail);
  const cancelScheduledEmail = useInboxStore((state) => state.cancelScheduledEmail);

  const pending = pendingScheduledEmails(scheduledEmails);

  /** Ask for a new time, in the same local format the row displays. */
  const reschedule = async (id: string, subject: string, when: string) => {
    const answer = await dialog.prompt({
      title: 'Reschedule email',
      message: `${subject || '(no subject)'}\n\nNew send time (YYYY-MM-DD HH:MM):`,
      defaultValue: new Date(when).toISOString().slice(0, 16).replace('T', ' '),
      confirmLabel: 'Reschedule',
    });
    if (!answer) return;

    const parsed = new Date(answer.replace(' ', 'T'));
    if (Number.isNaN(parsed.getTime())) {
      onFeedback('That is not a valid date and time');
      return;
    }

    try {
      await updateScheduledEmail(id, { scheduledAt: parsed.toISOString() });
      onFeedback('Scheduled email updated');
    } catch (error) {
      onFeedback((error as Error).message || 'Could not reschedule that email');
    }
  };

  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
      <div className="flex items-center justify-between gap-2.5 px-4 py-3.5">
        <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.5px] text-[var(--text-3)]">
          Scheduled
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[rgba(59,130,246,0.2)] bg-[rgba(59,130,246,0.12)] px-2 py-0.5 text-[11px] font-semibold text-[var(--blue)]">
          {pending.length}
        </span>
      </div>
      <div className="flex flex-col">
        {pending.slice(0, 5).map((email) => (
          <div
            key={email.id}
            className="flex cursor-pointer items-center gap-3 border-b border-[var(--border-c)] px-4 py-3 transition-colors hover:bg-[var(--bg-2)] last:border-b-0 w-full"
          >
            <Clock size={14} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 text-[13.5px] font-semibold">
                {email.composeRequest.subject || '(no subject)'}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-2)]">
                {describeScheduledEmail(email)}
              </div>
            </div>
            <button
              onClick={() => void reschedule(email.id, email.composeRequest.subject, email.scheduledAt)}
              className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
              title="Reschedule"
            >
              <Pencil size={10} />
            </button>
            <button
              onClick={() => {
                void cancelScheduledEmail(email.id).then(() => onFeedback('Scheduled email canceled'));
              }}
              className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
              title="Cancel scheduled email"
            >
              <Trash2 size={10} />
            </button>
          </div>
        ))}
        {pending.length === 0 && (
          <div className="p-3 text-center text-xs text-[var(--text-3)]">No scheduled emails.</div>
        )}
        {pending.length > 5 && (
          <div className="p-2 text-center text-[10px] text-[var(--text-3)]">+{pending.length - 5} more waiting</div>
        )}
      </div>
      {dialog.dialog}
    </div>
  );
}
