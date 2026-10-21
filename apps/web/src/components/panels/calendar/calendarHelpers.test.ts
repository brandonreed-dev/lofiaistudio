import { describe, expect, it } from 'vitest';
import type {
  CalendarEvent,
  EmailAISummary,
  EmailClassification,
  InboxMessage,
  TaskSchedule,
} from '@lofiaistudio/shared';
import {
  addDays,
  agendaItemCountForDay,
  defaultEventDraft,
  eventFromTask,
  eventsForDay,
  findFreeSlot,
  formatMinutes,
  formatWeekLabel,
  fromDateKey,
  groupAgenda,
  hasConflict,
  layoutDayEvents,
  monthGrid,
  parseQuickAdd,
  senderName,
  startOfWeek,
  suggestionsFromInbox,
  toDateKey,
} from './calendarHelpers';
import type { CalendarEventView } from './types';

/** A Thursday, so weekday maths is easy to reason about. */
const TODAY = new Date(2026, 9, 15, 9, 30);

function view(partial: Partial<CalendarEventView> & { id: string }): CalendarEventView {
  return {
    name: 'Event',
    date: '2026-10-15',
    startMinutes: 540,
    endMinutes: 600,
    calendarId: 'local',
    readOnly: false,
    origin: 'stored',
    ...partial,
  };
}

describe('date keys', () => {
  it('round-trips a local date key', () => {
    expect(toDateKey(new Date(2026, 9, 5))).toBe('2026-10-05');
    expect(fromDateKey('2026-10-05')).toEqual(new Date(2026, 9, 5));
  });

  it('starts the week on Sunday', () => {
    expect(toDateKey(startOfWeek(new Date(2026, 9, 15)))).toBe('2026-10-11');
    expect(toDateKey(addDays(new Date(2026, 9, 15), 3))).toBe('2026-10-18');
  });

  it('builds a 42-cell month grid that starts on a Sunday', () => {
    const grid = monthGrid('2026-10-15');
    expect(grid).toHaveLength(42);
    expect(grid[0]).toBe('2026-09-27');
    expect(fromDateKey(grid[0]!).getDay()).toBe(0);
    expect(grid).toContain('2026-10-01');
    expect(grid).toContain('2026-10-31');
  });
});

describe('formatting', () => {
  it('formats minutes the way the mock does', () => {
    expect(formatMinutes(0)).toBe('12 AM');
    expect(formatMinutes(540)).toBe('9 AM');
    expect(formatMinutes(570)).toBe('9:30 AM');
    expect(formatMinutes(720)).toBe('12 PM');
    expect(formatMinutes(780)).toBe('1 PM');
  });

  it('formats a week label, including across a month boundary', () => {
    expect(formatWeekLabel('2026-10-11', '2026-10-17')).toBe('October 11–17, 2026');
    expect(formatWeekLabel('2026-10-26', '2026-11-01')).toBe('Oct 26 – Nov 1, 2026');
  });
});

describe('layoutDayEvents', () => {
  it('gives non-overlapping events the full width', () => {
    const laid = layoutDayEvents([
      view({ id: 'a', startMinutes: 540, endMinutes: 600 }),
      view({ id: 'b', startMinutes: 600, endMinutes: 660 }),
    ]);
    expect(laid.map((entry) => entry.laneCount)).toEqual([1, 1]);
  });

  it('splits overlapping events into lanes', () => {
    const laid = layoutDayEvents([
      view({ id: 'a', startMinutes: 540, endMinutes: 660 }),
      view({ id: 'b', startMinutes: 600, endMinutes: 720 }),
    ]);
    expect(laid.find((entry) => entry.event.id === 'a')).toMatchObject({ lane: 0, laneCount: 2 });
    expect(laid.find((entry) => entry.event.id === 'b')).toMatchObject({ lane: 1, laneCount: 2 });
  });

  it('reuses a lane once the earlier event has ended', () => {
    // a/b/c are one transitively-overlapping cluster: a overlaps c, b overlaps c.
    const laid = layoutDayEvents([
      view({ id: 'a', startMinutes: 540, endMinutes: 600 }),
      view({ id: 'b', startMinutes: 540, endMinutes: 570 }),
      view({ id: 'c', startMinutes: 570, endMinutes: 620 }),
    ]);
    // c starts when b ends, so it takes b's lane (1) rather than a third lane.
    expect(laid.find((entry) => entry.event.id === 'c')).toMatchObject({ lane: 1, laneCount: 2 });
  });
});

describe('conflicts and free slots', () => {
  it('detects an overlap but not the event itself', () => {
    const a = view({ id: 'a', startMinutes: 540, endMinutes: 660 });
    const b = view({ id: 'b', startMinutes: 600, endMinutes: 720 });
    const c = view({ id: 'c', startMinutes: 660, endMinutes: 720 });
    expect(hasConflict(a, [a, b])).toBe(true);
    expect(hasConflict(a, [a, c])).toBe(false);
  });

  it('finds the first free slot of the working day', () => {
    expect(findFreeSlot([], 60)).toBe(540);
  });

  it('skips a busy morning', () => {
    const busy = [view({ id: 'a', startMinutes: 540, endMinutes: 660 })];
    expect(findFreeSlot(busy, 60)).toBe(660);
  });

  it('returns null when the window is full', () => {
    const full = [view({ id: 'a', startMinutes: 540, endMinutes: 1080 })];
    expect(findFreeSlot(full, 60)).toBeNull();
  });
});

describe('parseQuickAdd', () => {
  it('parses a range with a day word', () => {
    expect(parseQuickAdd('Focus block tomorrow 2-4pm', TODAY)).toEqual({
      name: 'Focus block',
      date: '2026-10-16',
      startMinutes: 840,
      endMinutes: 960,
      calendarId: 'local',
    });
  });

  it('parses a single time', () => {
    const draft = parseQuickAdd('Team sync 9am', TODAY);
    expect(draft).toMatchObject({ name: 'Team sync', date: '2026-10-15', startMinutes: 540, endMinutes: 600 });
  });

  it('parses a weekday name', () => {
    expect(parseQuickAdd('Standup fri 10am', TODAY).date).toBe('2026-10-16');
  });

  it('falls back to a titled draft with no time', () => {
    expect(parseQuickAdd('Read the docs', TODAY)).toMatchObject({ name: 'Read the docs', date: '2026-10-15' });
  });
});

describe('groupAgenda', () => {
  it('groups upcoming events by day and drops the past', () => {
    const groups = groupAgenda(
      [
        view({ id: 'past', date: '2026-10-14' }),
        view({ id: 'a', date: '2026-10-15', startMinutes: 600 }),
        view({ id: 'b', date: '2026-10-15', startMinutes: 540 }),
        view({ id: 'c', date: '2026-10-16' }),
      ],
      '2026-10-15',
    );
    expect(groups.map((group) => group.date)).toEqual(['2026-10-15', '2026-10-16']);
    expect(groups[0]!.events.map((event) => event.id)).toEqual(['b', 'a']);
  });
});

describe('eventFromTask', () => {
  function task(overrides: Partial<TaskSchedule>): TaskSchedule {
    return {
      id: 't1',
      name: 'Runtime Health Check',
      cron: '*/15 * * * *',
      enabled: true,
      createdAt: '2026-10-01T00:00:00.000Z',
      updatedAt: '2026-10-01T00:00:00.000Z',
      ...overrides,
    };
  }

  it('derives a read-only event from the next run', () => {
    const nextRunAt = new Date(2026, 9, 15, 8, 0).toISOString();
    expect(eventFromTask(task({ nextRunAt }))).toMatchObject({
      id: 'task:t1',
      name: 'Runtime Health Check',
      date: '2026-10-15',
      startMinutes: 480,
      endMinutes: 495,
      calendarId: 'agents',
      readOnly: true,
      origin: 'task',
    });
  });

  it('skips disabled tasks and tasks with no next run', () => {
    expect(eventFromTask(task({ enabled: false, nextRunAt: new Date().toISOString() }))).toBeNull();
    expect(eventFromTask(task({}))).toBeNull();
  });
});

describe('eventsForDay', () => {
  it('filters to the day and the visible calendars', () => {
    const events = [
      view({ id: 'a', date: '2026-10-15', calendarId: 'local' }),
      view({ id: 'b', date: '2026-10-15', calendarId: 'agents' }),
      view({ id: 'c', date: '2026-10-16', calendarId: 'local' }),
    ];
    expect(eventsForDay(events, '2026-10-15', ['local']).map((event) => event.id)).toEqual(['a']);
    expect(eventsForDay(events, '2026-10-15', ['local', 'agents']).map((event) => event.id)).toEqual(['a', 'b']);
  });
});

describe('agendaItemCountForDay', () => {
  function event(overrides: Partial<CalendarEvent> & { id: string }): CalendarEvent {
    return {
      name: 'Event',
      date: '2026-10-15',
      startMinutes: 540,
      endMinutes: 600,
      calendarId: 'local',
      createdAt: '2026-10-01T00:00:00.000Z',
      updatedAt: '2026-10-01T00:00:00.000Z',
      ...overrides,
    };
  }

  function task(overrides: Partial<TaskSchedule>): TaskSchedule {
    return {
      id: 't1',
      name: 'Runtime Health Check',
      cron: '*/15 * * * *',
      enabled: true,
      createdAt: '2026-10-01T00:00:00.000Z',
      updatedAt: '2026-10-01T00:00:00.000Z',
      ...overrides,
    };
  }

  it('counts stored events plus enabled scheduled runs on the day', () => {
    const events = [event({ id: 'a' }), event({ id: 'b', date: '2026-10-16' })];
    const tasks = [
      task({ id: 't1', nextRunAt: new Date(2026, 9, 15, 10, 0).toISOString() }),
      // A disabled schedule has no next run, so it must not be counted.
      task({ id: 't2', enabled: false, nextRunAt: new Date(2026, 9, 15, 11, 0).toISOString() }),
    ];

    expect(agendaItemCountForDay(events, tasks, '2026-10-15')).toBe(2);
    expect(agendaItemCountForDay(events, tasks, '2026-10-16')).toBe(1);
    expect(agendaItemCountForDay(events, tasks, '2026-10-17')).toBe(0);
  });

  it('counts every calendar — the rail filter does not apply to the agenda', () => {
    const events = [
      event({ id: 'a', calendarId: 'local' }),
      event({ id: 'b', calendarId: 'agents' }),
      event({ id: 'c', calendarId: 'account-1' }),
    ];

    expect(agendaItemCountForDay(events, [], '2026-10-15')).toBe(3);
  });
});

describe('defaultEventDraft', () => {
  it('defaults to a 9–10 AM local slot', () => {
    expect(defaultEventDraft('2026-10-15')).toMatchObject({
      date: '2026-10-15',
      startMinutes: 540,
      endMinutes: 600,
      calendarId: 'local',
    });
  });
});

describe('senderName', () => {
  it('reads a display name from an address header', () => {
    expect(senderName('Priya Nair <priya@northwind.io>')).toBe('Priya Nair');
    expect(senderName('priya@northwind.io')).toBe('priya');
  });
});

describe('suggestionsFromInbox', () => {
  function message(overrides: Partial<InboxMessage> & { id: string }): InboxMessage {
    return {
      accountId: 'acc',
      provider: 'gmail',
      folder: 'inbox',
      from: 'Priya Nair <priya@northwind.io>',
      read: true,
      starred: false,
      flagged: false,
      answered: false,
      ...overrides,
    };
  }

  it('suggests from a summary deadline', () => {
    const summaries: Record<string, EmailAISummary> = {
      m1: { messageId: 'm1', bullets: [], actionItems: [], deadlines: ['Friday'], generatedAt: 'x' },
    };
    const out = suggestionsFromInbox([message({ id: 'm1', subject: 'Quote' })], summaries, {}, []);
    expect(out).toEqual([
      {
        id: 'm1',
        title: 'Follow up: Friday',
        meta: 'Deadline · from Priya Nair',
        sourceSubject: 'Quote',
        durationMinutes: 30,
      },
    ]);
  });

  it('suggests from a matching classification tag', () => {
    const tags: Record<string, EmailClassification> = {
      m2: { spam: false, spamScore: 0, urgency: 'high', tags: ['deadline'] },
    };
    const out = suggestionsFromInbox([message({ id: 'm2', subject: 'D4F repo' })], {}, tags, []);
    expect(out[0]).toMatchObject({ id: 'm2', title: 'D4F repo', meta: 'Tagged deadline · from Priya Nair' });
  });

  it('ignores dismissed, non-inbox and unclassified mail', () => {
    const tags: Record<string, EmailClassification> = {
      dismissed: { spam: false, spamScore: 0, urgency: 'high', tags: ['deadline'] },
      sent: { spam: false, spamScore: 0, urgency: 'high', tags: ['deadline'] },
      newsletter: { spam: false, spamScore: 0, urgency: 'low', tags: ['newsletter'] },
    };
    const out = suggestionsFromInbox(
      [message({ id: 'dismissed' }), message({ id: 'sent', folder: 'sent' }), message({ id: 'newsletter' })],
      {},
      tags,
      ['dismissed'],
    );
    expect(out).toEqual([]);
  });

  it('caps the list', () => {
    const tags: Record<string, EmailClassification> = {};
    const messages: InboxMessage[] = [];
    for (let index = 0; index < 8; index += 1) {
      const id = `m${index}`;
      tags[id] = { spam: false, spamScore: 0, urgency: 'high', tags: ['action'] };
      messages.push(message({ id }));
    }
    expect(suggestionsFromInbox(messages, {}, tags, [], 3)).toHaveLength(3);
  });
});
