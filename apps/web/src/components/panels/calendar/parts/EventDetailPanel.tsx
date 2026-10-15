import { useState } from 'react';
import { AlertTriangle, CalendarClock, Mail, Pencil, Sparkles, Trash2, X } from 'lucide-react';
import type { CalendarSource } from '@lofiaistudio/shared';
import { useInboxStore } from '@/stores/inboxStore';
import { formatDayLabel, formatTimeRange } from '../calendarHelpers';
import type { CalendarEventView } from '../types';

/**
 * The event detail overlay (the mock's right-hand `.side`).
 *
 * It reads the inbox store itself for the on-device summary of a linked email, so
 * "Prep me" is a real summarisation rather than canned text: with no linked email
 * the box says so and the button is disabled; with one, the button runs
 * `summarizeMessage` and renders the returned bullets.
 *
 * A read-only event (a scheduled run) hides Edit/Delete and says where it is
 * managed instead.
 */
export function EventDetailPanel({
  event,
  source,
  conflicting,
  onClose,
  onEdit,
  onDelete,
  onFindFreeSlot,
  onOpenInbox,
}: {
  event: CalendarEventView;
  source: CalendarSource | undefined;
  conflicting: boolean;
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onFindFreeSlot: () => void;
  onOpenInbox: (messageId: string) => void;
}) {
  const summaries = useInboxStore((state) => state.aiSummaries);
  const summarizeMessage = useInboxStore((state) => state.summarizeMessage);
  const aiError = useInboxStore((state) => state.aiError);
  const [briefing, setBriefing] = useState(false);

  const summary = event.linkedMessageId ? summaries[event.linkedMessageId] : undefined;

  const prepare = async () => {
    if (!event.linkedMessageId) return;
    setBriefing(true);
    try {
      await summarizeMessage(event.linkedMessageId);
    } finally {
      setBriefing(false);
    }
  };

  return (
    <aside
      aria-label="Event details"
      className="absolute bottom-3 right-3 top-3 z-[6] flex w-[320px] flex-col rounded-[14px] border border-[var(--border-c)] bg-[var(--bg-1)] shadow-[0_8px_28px_rgba(0,0,0,0.19)]"
    >
      <div className="flex justify-end p-2.5 pb-0">
        <button
          type="button"
          aria-label="Close details"
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[var(--text-2)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
          onClick={onClose}
        >
          <X size={14} />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-auto p-4 pt-2">
        <div className="mb-2.5 h-[5px] w-10 rounded" style={{ background: source?.color ?? 'var(--accent)' }} />

        <h2 className="text-[18px] font-bold tracking-[-0.01em] text-[var(--text-0)]">{event.name}</h2>
        <div className="mt-1 text-[12px] text-[var(--text-2)]">
          {formatDayLabel(event.date)} · {formatTimeRange(event.startMinutes, event.endMinutes)}
        </div>
        <div className="mt-0.5 text-[12px] text-[var(--text-2)]">{source?.name ?? event.calendarId}</div>

        {conflicting && (
          <div className="mt-3 rounded-[10px] border border-[var(--red)] px-3 py-2.5 text-[12.5px] text-[var(--red)]">
            <span className="flex items-center gap-1.5 font-semibold">
              <AlertTriangle size={13} /> Overlaps another event.
            </span>
            <button
              type="button"
              className="mt-2 cursor-pointer rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-2.5 py-[3px] text-[12px] font-medium text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
              onClick={onFindFreeSlot}
            >
              Find a free slot
            </button>
          </div>
        )}

        {event.linkedMessageSubject && (
          <div className="mt-3 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-2)] px-3 py-2.5">
            <div className="text-[12px] text-[var(--text-2)]">Linked email</div>
            <b className="mt-0.5 flex items-start gap-1.5 text-[13px] font-semibold text-[var(--text-0)]">
              <Mail size={13} className="mt-0.5 shrink-0" /> {event.linkedMessageSubject}
            </b>
            <button
              type="button"
              className="mt-2 cursor-pointer rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-2.5 py-[3px] text-[12px] font-medium text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
              onClick={() => event.linkedMessageId && onOpenInbox(event.linkedMessageId)}
            >
              Open in Inbox
            </button>
          </div>
        )}

        <div className="mt-3 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-2)] px-3 py-2.5">
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--accent)]">
            <Sparkles size={11} /> On-device
          </div>

          {!event.linkedMessageId ? (
            <>
              <p className="mt-1 text-[12.5px] text-[var(--text-2)]">
                No linked email or notes yet. Link an email from Inbox for context.
              </p>
              <button
                type="button"
                disabled
                className="mt-2 cursor-not-allowed rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-2.5 py-[3px] text-[12px] font-medium text-[var(--text-3)] opacity-60"
              >
                Prep me
              </button>
            </>
          ) : summary ? (
            <>
              <p className="mt-1 text-[12.5px] text-[var(--text-1)]">Prep brief</p>
              <ul className="mt-1 list-disc pl-4 text-[12.5px] text-[var(--text-1)]">
                {[...summary.bullets, ...summary.actionItems].slice(0, 5).map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
              {summary.deadlines.length > 0 && (
                <p className="mt-1.5 text-[12px] text-[var(--text-2)]">Deadline: {summary.deadlines.join(', ')}</p>
              )}
            </>
          ) : (
            <>
              <p className="mt-1 text-[12.5px] text-[var(--text-2)]">
                Get a short prep brief from the linked email, summarised on this machine.
              </p>
              <button
                type="button"
                disabled={briefing}
                className="mt-2 cursor-pointer rounded-md border border-[var(--accent)] bg-[var(--accent)] px-2.5 py-[3px] text-[12px] font-semibold text-white transition-colors hover:bg-[#8c6cff] disabled:cursor-not-allowed disabled:opacity-60"
                onClick={() => void prepare()}
              >
                {briefing ? 'Summarising…' : 'Prep me'}
              </button>
              {aiError && <p className="mt-1.5 text-[12px] text-[var(--red)]">{aiError}</p>}
            </>
          )}
        </div>

        {event.readOnly && (
          <p className="mt-3 flex items-start gap-1.5 text-[12px] text-[var(--text-2)]">
            <CalendarClock size={13} className="mt-0.5 shrink-0" /> Scheduled run — manage it in Tasks &amp; Jobs.
          </p>
        )}
      </div>

      {!event.readOnly && (
        <div className="flex gap-2 border-t border-[var(--border-c)] p-3.5">
          <button
            type="button"
            className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-3 py-1.5 text-[13px] font-medium text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
            onClick={onEdit}
          >
            <Pencil size={13} /> Edit
          </button>
          <button
            type="button"
            aria-label="Delete event"
            className="flex cursor-pointer items-center justify-center rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-3 py-1.5 text-[13px] font-medium text-[var(--text-0)] transition-colors hover:border-[var(--red)] hover:text-[var(--red)]"
            onClick={onDelete}
          >
            <Trash2 size={13} />
          </button>
        </div>
      )}
    </aside>
  );
}
