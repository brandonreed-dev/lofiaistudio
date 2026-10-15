import type { CalendarEvent } from '@lofiaistudio/shared';

/** The four layouts the panel offers (the mock's Day/Week/Month/Agenda). */
export type CalendarView = 'day' | 'week' | 'month' | 'agenda';

/**
 * A calendar entry as the grid, month, agenda and detail panel all render it.
 *
 * Stored events (`CalendarEvent`) and the read-only agent overlay both project
 * into this shape, so a part never has to ask where a row came from — only
 * whether it may edit it (`readOnly`).
 */
export interface CalendarEventView {
  id: string;
  name: string;
  /** Local day, `YYYY-MM-DD`. */
  date: string;
  startMinutes: number;
  endMinutes: number;
  calendarId: string;
  notes?: string;
  linkedMessageId?: string;
  linkedMessageSubject?: string;
  readOnly: boolean;
  /** `stored` for calendar events, `task` for derived scheduled runs. */
  origin: 'stored' | 'task';
}

/** The event editor's form state; `id` present means "edit", absent means "create". */
export interface EventDraft {
  id?: string;
  name: string;
  date: string;
  startMinutes: number;
  endMinutes: number;
  calendarId: string;
  notes?: string;
  linkedMessageId?: string;
  linkedMessageSubject?: string;
}

/** One "From your inbox" card. Derived from real classified/summarized mail. */
export interface InboxSuggestion {
  /** The source message id — stable, and what "Dismiss" remembers. */
  id: string;
  title: string;
  /** A short line such as `Due Friday · from Priya Nair`. */
  meta: string;
  /** The source email's subject, kept for the event's "linked email" line. */
  sourceSubject: string;
  /** Prefilled duration for the created event, in minutes. */
  durationMinutes: number;
}

/** A day's worth of events, grouped for the agenda list. */
export interface AgendaGroup {
  date: string;
  events: CalendarEventView[];
}

/** A calendar event with its lane assignment inside an overlapping cluster. */
export interface LaidOutEvent {
  event: CalendarEventView;
  lane: number;
  /** Lanes in the event's cluster — the width divisor for the grid. */
  laneCount: number;
}

export type { CalendarEvent };
