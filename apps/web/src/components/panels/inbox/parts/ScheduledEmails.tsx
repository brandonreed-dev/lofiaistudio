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
    <div className="orch-card">
      <div className="orch-card-header" style={{ borderBottom: 'none' }}>
        <div
          className="orch-card-title"
          style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.5px', color: 'var(--text-3)' }}
        >
          Scheduled
        </div>
        <span className="orch-chip blue">{pending.length}</span>
      </div>
      <div className="orch-list">
        {pending.slice(0, 5).map((email) => (
          <div key={email.id} className="orch-row w-full">
            <Clock size={14} />
            <div className="orch-row-main" style={{ minWidth: 0 }}>
              <div className="orch-row-title">{email.composeRequest.subject || '(no subject)'}</div>
              <div className="orch-row-sub">{describeScheduledEmail(email)}</div>
            </div>
            <button
              onClick={() => void reschedule(email.id, email.composeRequest.subject, email.scheduledAt)}
              className="orch-btn xs ghost"
              title="Reschedule"
            >
              <Pencil size={10} />
            </button>
            <button
              onClick={() => {
                void cancelScheduledEmail(email.id).then(() => onFeedback('Scheduled email canceled'));
              }}
              className="orch-btn xs ghost"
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
          <div className="p-2 text-center text-[10px] text-[var(--text-3)]">
            +{pending.length - 5} more waiting
          </div>
        )}
      </div>
      {dialog.dialog}
    </div>
  );
}
