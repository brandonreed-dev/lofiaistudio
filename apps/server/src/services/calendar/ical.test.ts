import { describe, expect, it } from 'vitest';
import { escapeText, parseCalendarEvents, serializeCalendarEvent, unescapeText } from './ical';

/** Wraps VEVENT lines in a VCALENDAR, as a provider would send them. */
function ics(...lines: string[]): string {
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', ...lines, 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
}

const pad = (value: number) => `0${value}`.slice(-2);

describe('parseCalendarEvents', () => {
  it('parses a timed event', () => {
    const [event] = parseCalendarEvents(
      ics('UID:abc', 'SUMMARY:Team standup', 'DTSTART:20261015T090000', 'DTEND:20261015T093000'),
    );

    expect(event).toEqual({
      uid: 'abc',
      summary: 'Team standup',
      date: '2026-10-15',
      startMinutes: 540,
      endMinutes: 570,
      allDay: false,
    });
  });

  it('parses a TZID start at face value (no tz database)', () => {
    const [event] = parseCalendarEvents(
      ics('UID:abc', 'DTSTART;TZID=Europe/London:20261015T090000', 'DTEND;TZID=Europe/London:20261015T100000'),
    );

    expect(event).toMatchObject({ date: '2026-10-15', startMinutes: 540, endMinutes: 600 });
  });

  it('converts a UTC start to local time', () => {
    const [event] = parseCalendarEvents(ics('UID:abc', 'DTSTART:20261015T090000Z', 'DTEND:20261015T100000Z'));
    const at = new Date(Date.UTC(2026, 9, 15, 9, 0));

    expect(event!.date).toBe(`${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`);
    expect(event!.startMinutes).toBe(at.getHours() * 60 + at.getMinutes());
  });

  it('treats an all-day event with a next-day DTEND as the whole day', () => {
    const [event] = parseCalendarEvents(
      ics('UID:abc', 'SUMMARY:Launch', 'DTSTART;VALUE=DATE:20261015', 'DTEND;VALUE=DATE:20261016'),
    );

    expect(event).toMatchObject({ date: '2026-10-15', startMinutes: 0, endMinutes: 1440, allDay: true });
  });

  it('gives an event with no DTEND an hour', () => {
    const [event] = parseCalendarEvents(ics('UID:abc', 'DTSTART:20261015T090000'));

    expect(event).toMatchObject({ startMinutes: 540, endMinutes: 600 });
  });

  it('unfolds continuation lines and unescapes text', () => {
    const [event] = parseCalendarEvents(
      ics(
        'UID:abc',
        'SUMMARY:Quarterly review\\, part',
        ' two',
        'DTSTART:20261015T090000',
        'DESCRIPTION:Line one\\nLine two\\; done',
      ),
    );

    expect(event!.summary).toBe('Quarterly review, parttwo');
    expect(event!.description).toBe('Line one\nLine two; done');
  });

  it('skips events with no UID or no start', () => {
    expect(parseCalendarEvents(ics('SUMMARY:No uid', 'DTSTART:20261015T090000'))).toEqual([]);
    expect(parseCalendarEvents(ics('UID:abc', 'SUMMARY:No start'))).toEqual([]);
  });

  it('defaults the summary when none is present', () => {
    expect(parseCalendarEvents(ics('UID:abc', 'DTSTART:20261015T090000'))[0]!.summary).toBe('Untitled');
  });

  it('returns nothing for an empty payload', () => {
    expect(parseCalendarEvents('')).toEqual([]);
  });
});

describe('text escaping', () => {
  it('round-trips the characters iCalendar escapes', () => {
    const raw = 'a, b; c\\d\ne';
    expect(unescapeText(escapeText(raw))).toBe(raw);
  });
});

describe('serializeCalendarEvent', () => {
  it('writes a VCALENDAR with the event as floating local time', () => {
    const payload = serializeCalendarEvent(
      { name: 'Focus block', date: '2026-10-15', startMinutes: 540, endMinutes: 600, notes: 'Deep work' },
      { uid: 'abc', dtstamp: '2026-10-01T00:00:00.000Z' },
    );

    expect(payload).toContain('BEGIN:VCALENDAR');
    expect(payload).toContain('UID:abc');
    expect(payload).toContain('DTSTAMP:20261001T000000Z');
    expect(payload).toContain('DTSTART:20261015T090000');
    expect(payload).toContain('DTEND:20261015T100000');
    expect(payload).toContain('SUMMARY:Focus block');
    expect(payload).toContain('DESCRIPTION:Deep work');
    expect(payload).toContain('END:VCALENDAR');
  });

  it('round-trips through the parser', () => {
    const payload = serializeCalendarEvent(
      { name: 'Call with Priya', date: '2026-10-15', startMinutes: 840, endMinutes: 885 },
      { uid: 'round-trip' },
    );

    expect(parseCalendarEvents(payload)).toEqual([
      {
        uid: 'round-trip',
        summary: 'Call with Priya',
        date: '2026-10-15',
        startMinutes: 840,
        endMinutes: 885,
        allDay: false,
      },
    ]);
  });

  it('clamps an end past midnight', () => {
    const payload = serializeCalendarEvent(
      { name: 'Late', date: '2026-10-15', startMinutes: 1380, endMinutes: 1500 },
      { uid: 'late' },
    );

    expect(payload).toContain('DTEND:20261015T240000');
  });
});
