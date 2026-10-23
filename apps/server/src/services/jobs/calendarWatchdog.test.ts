import { describe, expect, it, vi } from 'vitest';
import type { CalendarEvent } from '@lofiaistudio/shared';
import {
  CALENDAR_LEAD_MS,
  CALENDAR_WATCHDOG_INTERVAL_MS,
  calendarEventKey,
  calendarEventStart,
  createCalendarWatchdog,
  dueCalendarEvents,
} from './calendarWatchdog.js';

/**
 * The calendar watchdog.
 *
 * The properties that matter are the *edge* and the *key*: an event inside the window is announced
 * once rather than on every pass, and an event that is moved is announced again — because its key
 * changed — while an event that is merely renamed is not.
 *
 * `date` + `startMinutes` are local-calendar values, so every fixture here is built from local
 * `Date` parts rather than from an ISO string: parsing one as UTC would shift it by the machine's
 * offset and make these tests pass or fail by timezone.
 */

/** 2026-01-15, 09:00 local. */
const NOW = new Date(2026, 0, 15, 9, 0, 0);

function event(overrides: Partial<CalendarEvent> & { startMinutes: number }): CalendarEvent {
  return {
    id: 'evt-1',
    name: 'Stand-up',
    date: '2026-01-15',
    endMinutes: overrides.startMinutes + 30,
    calendarId: 'local',
    ...overrides,
  } as CalendarEvent;
}

/** A clock the test drives. */
function clockAt(at: Date) {
  return { now: () => at, set: (next: Date) => (at = next) };
}

describe('calendarEventStart', () => {
  it('reads a local calendar day plus minutes from local midnight', () => {
    expect(calendarEventStart(event({ startMinutes: 9 * 60 + 5 }))).toBe(new Date(2026, 0, 15, 9, 5).getTime());
  });

  it('refuses a date it cannot parse, rather than guessing', () => {
    expect(calendarEventStart(event({ startMinutes: 0, date: 'soon' }))).toBeUndefined();
    expect(calendarEventStart(event({ startMinutes: Number.NaN }))).toBeUndefined();
  });
});

describe('dueCalendarEvents', () => {
  it('is due when the start is inside the lead window', () => {
    const soon = event({ startMinutes: 9 * 60 + 5 });

    expect(dueCalendarEvents([soon], NOW, new Set())).toEqual([soon]);
  });

  it('is not due while the start is further off than the lead', () => {
    expect(dueCalendarEvents([event({ startMinutes: 9 * 60 + 30 })], NOW, new Set())).toEqual([]);
  });

  it('is not due once it has already started', () => {
    // An event that began while the server was down must not be announced late: "starts in ten
    // minutes" would be a lie, and a job reacting to it would run for a meeting already over.
    expect(dueCalendarEvents([event({ startMinutes: 8 * 60 + 50 })], NOW, new Set())).toEqual([]);
  });

  it('is still due at the exact start, and not a second after', () => {
    // The boundary is inclusive on purpose. An event landing exactly on the tick would otherwise be
    // skipped silently — a miss nobody sees — and the moment it begins is the last useful moment.
    expect(dueCalendarEvents([event({ startMinutes: 9 * 60 })], NOW, new Set())).toHaveLength(1);
    expect(dueCalendarEvents([event({ startMinutes: 9 * 60 - 1 })], NOW, new Set())).toEqual([]);
  });

  it('is not due again once it has been announced', () => {
    const soon = event({ startMinutes: 9 * 60 + 5 });

    expect(dueCalendarEvents([soon], NOW, new Set([calendarEventKey(soon)]))).toEqual([]);
  });

  it('is due again when it is moved, because the key carries the start', () => {
    const before = event({ startMinutes: 9 * 60 + 5 });
    const announced = new Set([calendarEventKey(before)]);
    const moved = event({ startMinutes: 9 * 60 + 8 });

    // A rescheduled event is a new appointment, and a "leave now" job should hear about it. This is
    // why the key is not just the id.
    expect(dueCalendarEvents([moved], NOW, announced)).toEqual([moved]);
  });

  it('is not due again when it is only renamed', () => {
    const before = event({ startMinutes: 9 * 60 + 5 });
    const announced = new Set([calendarEventKey(before)]);

    expect(dueCalendarEvents([event({ startMinutes: 9 * 60 + 5, name: 'Renamed' })], NOW, announced)).toEqual([]);
  });

  it('skips an event it cannot place in time', () => {
    expect(dueCalendarEvents([event({ startMinutes: 9 * 60 + 5, date: 'soon' })], NOW, new Set())).toEqual([]);
  });

  it('takes the lead from its caller', () => {
    const soon = event({ startMinutes: 9 * 60 + 30 });

    expect(dueCalendarEvents([soon], NOW, new Set(), 60 * 60 * 1000)).toEqual([soon]);
  });

  it('leads by ten minutes by default', () => {
    // Long enough to act on, short enough that the event is still ahead of you.
    expect(CALENDAR_LEAD_MS).toBe(10 * 60 * 1000);
  });
});

describe('createCalendarWatchdog', () => {
  it('announces an event once, with how long is left', async () => {
    const soon = event({ startMinutes: 9 * 60 + 5, name: 'Stand-up' });
    const emit = vi.fn(async () => []);
    const clock = clockAt(NOW);
    const watchdog = createCalendarWatchdog({ listEvents: () => [soon], emit, now: clock.now });

    expect(await watchdog.check()).toEqual([soon]);
    expect(emit).toHaveBeenCalledWith({
      type: 'calendar.event.starting',
      payload: {
        eventId: 'evt-1',
        name: 'Stand-up',
        date: '2026-01-15',
        startMinutes: 545,
        endMinutes: 575,
        calendarId: 'local',
        minutesUntilStart: 5,
      },
    });

    // Ten minutes inside the window is ten passes; the announced set is what makes it one.
    clock.set(new Date(2026, 0, 15, 9, 2));
    expect(await watchdog.check()).toEqual([]);
    expect(emit).toHaveBeenCalledTimes(1);
  });

  it('announces nothing when there is nothing in the window', async () => {
    const emit = vi.fn(async () => []);
    const watchdog = createCalendarWatchdog({
      listEvents: () => [event({ startMinutes: 15 * 60 })],
      emit,
      now: () => NOW,
    });

    expect(await watchdog.check()).toEqual([]);
    expect(emit).not.toHaveBeenCalled();
  });

  it('polls on an interval, and stops when told to', async () => {
    vi.useFakeTimers();
    try {
      const listEvents = vi.fn(() => [] as CalendarEvent[]);
      const watchdog = createCalendarWatchdog({ listEvents, emit: vi.fn(async () => []), now: () => NOW });
      watchdog.start();
      watchdog.start(); // Idempotent.

      expect(listEvents).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(CALENDAR_WATCHDOG_INTERVAL_MS);
      expect(listEvents).toHaveBeenCalledTimes(1);

      watchdog.stop();
      await vi.advanceTimersByTimeAsync(CALENDAR_WATCHDOG_INTERVAL_MS * 3);
      expect(listEvents).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('checks every minute, so a ten-minute lead is never late by more than that', () => {
    expect(CALENDAR_WATCHDOG_INTERVAL_MS).toBe(60_000);
  });
});
