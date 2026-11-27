import { useMemo, useState } from 'react';
import type { CalendarSource } from '@lofiaistudio/shared';
import { Field } from '@/components/ui/field';
import { Input, Select, Textarea } from '@/components/ui/input';
import { AiAssist, type AiAssistOption } from '../../shared/AiAssist';
import { defaultEventDraft, findFreeSlot, formatMinutes } from '../calendarHelpers';
import type { CalendarEventView, EventDraft } from '../types';

/**
 * The create/edit event modal.
 *
 * The form state is local to the modal (ephemeral UI state, per the panel
 * pattern) and seeded from the draft the store opened it with. "Find a free slot"
 * runs the same pure `findFreeSlot` the detail panel uses, so both agree on what
 * a free slot is.
 */

const TIME_OPTIONS = Array.from({ length: 97 }, (_, index) => index * 15);

const EVENT_ASSIST_OPTIONS: AiAssistOption[] = [
  { id: 'agenda', label: 'Draft an agenda', instruction: 'Write a short, practical agenda for this event.' },
  { id: 'context', label: 'Add context', instruction: 'Add useful context, goals and preparation notes.' },
  {
    id: 'actions',
    label: 'Action items',
    instruction: 'List the decisions or action items this event should produce.',
  },
  { id: 'shorten', label: 'Shorten', instruction: 'Make the notes concise and easy to scan.' },
  { id: 'friendly', label: 'Friendly tone', instruction: 'Rewrite in a warm, friendly tone.' },
  { id: 'professional', label: 'Professional tone', instruction: 'Rewrite in a professional, neutral tone.' },
];

export interface EventModalProps {
  draft: EventDraft;
  /** Writable calendars (currently just Local; account calendars are not synced). */
  writableSources: CalendarSource[];
  /** The events already on a day, for the free-slot search. */
  eventsOn: (dateKey: string) => CalendarEventView[];
  onSave: (draft: EventDraft) => void;
  onClose: () => void;
}

export function EventModal({ draft, writableSources, eventsOn, onSave, onClose }: EventModalProps) {
  const [form, setForm] = useState<EventDraft>(() => ({ ...defaultEventDraft(draft.date), ...draft }));
  const [notice, setNotice] = useState<string | null>(null);
  const isEdit = Boolean(draft.id);

  const duration = useMemo(
    () => Math.max(15, form.endMinutes - form.startMinutes),
    [form.endMinutes, form.startMinutes],
  );

  const patch = (changes: Partial<EventDraft>) => {
    setNotice(null);
    setForm((current) => ({ ...current, ...changes }));
  };

  const findSlot = () => {
    const slot = findFreeSlot(eventsOn(form.date), duration);
    if (slot === null) {
      setNotice('No free slot that day.');
      return;
    }
    patch({ startMinutes: slot, endMinutes: slot + duration });
    setNotice(`Free slot: ${formatMinutes(slot)}`);
  };

  return (
    <div className="fixed inset-0 z-20 grid place-items-center bg-black/45 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isEdit ? 'Edit event' : 'New event'}
        className="w-[min(440px,92vw)] rounded-2xl border border-[var(--border-c)] bg-[var(--bg-1)] p-5"
      >
        <h3 className="mb-3.5 text-[16px] font-bold text-[var(--text-0)]">{isEdit ? 'Edit event' : 'New event'}</h3>

        <div className="flex flex-col gap-3">
          <Field label="Title">
            <Input
              autoFocus
              placeholder="Add title"
              value={form.name}
              onChange={(event) => patch({ name: event.target.value })}
            />
          </Field>

          <Field label="Date">
            <Input type="date" value={form.date} onChange={(event) => patch({ date: event.target.value })} />
          </Field>

          <div className="flex gap-3">
            <div className="flex-1">
              <Field label="Start">
                <Select
                  value={form.startMinutes}
                  onChange={(event) => {
                    const startMinutes = Number(event.target.value);
                    patch({ startMinutes, endMinutes: Math.max(startMinutes + 15, form.endMinutes) });
                  }}
                >
                  {TIME_OPTIONS.map((minutes) => (
                    <option key={minutes} value={minutes}>
                      {formatMinutes(minutes)}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <div className="flex-1">
              <Field label="End">
                <Select value={form.endMinutes} onChange={(event) => patch({ endMinutes: Number(event.target.value) })}>
                  {TIME_OPTIONS.filter((minutes) => minutes > form.startMinutes).map((minutes) => (
                    <option key={minutes} value={minutes}>
                      {formatMinutes(minutes)}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          </div>

          <Field label="Calendar" hint="Email-account calendars are not synced yet.">
            <Select value={form.calendarId} onChange={(event) => patch({ calendarId: event.target.value })}>
              {writableSources.map((source) => (
                <option key={source.id} value={source.id}>
                  {source.name}
                </option>
              ))}
            </Select>
          </Field>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--text-1)]">Notes</span>
              <AiAssist
                value={form.notes ?? ''}
                onChange={(notes) => patch({ notes })}
                context={`a calendar event titled "${form.name || 'Untitled'}" on ${form.date} from ${formatMinutes(
                  form.startMinutes,
                )} to ${formatMinutes(form.endMinutes)}`}
                options={EVENT_ASSIST_OPTIONS}
              />
            </div>
            <Textarea
              rows={4}
              aria-label="Notes"
              value={form.notes ?? ''}
              onChange={(event) => patch({ notes: event.target.value })}
              placeholder="Agenda, links, prep…"
              className="resize-y"
            />
          </div>
        </div>

        <div className="mt-4 flex items-center gap-2">
          <button
            type="button"
            className="cursor-pointer rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-3 py-1.5 text-[13px] font-medium text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
            onClick={findSlot}
          >
            ✦ Find a free slot
          </button>
          {notice && <span className="text-[12px] text-[var(--text-2)]">{notice}</span>}
          <span className="flex-1" />
          <button
            type="button"
            className="cursor-pointer rounded-md px-3 py-1.5 text-[13px] font-medium text-[var(--text-2)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="button"
            className="cursor-pointer rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 py-1.5 text-[13px] font-semibold text-white transition-colors hover:bg-[#8c6cff]"
            onClick={() =>
              onSave({
                ...form,
                name: form.name.trim() || 'Untitled',
                endMinutes: Math.max(form.endMinutes, form.startMinutes + 15),
              })
            }
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
