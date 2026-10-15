import { describe, expect, it } from 'vitest';
import type { ChatMessage, ChatSession } from '@lofiaistudio/shared';
import { groupSessionsByRecency, sessionPreview, sessionTitle, sortSessionsByRecency } from './chatSessionHelpers';

function session(overrides: Partial<ChatSession> = {}): ChatSession {
  return {
    id: 'abcdef123456',
    name: 'New Chat',
    modelId: '',
    pinnedMessageIds: [],
    tags: [],
    messageCount: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function message(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: 'm1',
    role: 'user',
    content: 'Hello there',
    timestamp: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

describe('sessionTitle', () => {
  it('prefers a user-given name', () => {
    expect(sessionTitle(session({ name: 'Qwythos tests' }))).toBe('Qwythos tests');
  });

  it('treats the placeholder names as untitled', () => {
    expect(sessionTitle(session({ name: 'New Chat' }), [message({ content: 'Hello World' })])).toBe('Hello World');
    expect(sessionTitle(session({ name: '   ' }), [message({ content: 'Hello World' })])).toBe('Hello World');
  });

  it('falls back to the first user message, clipped and single-line', () => {
    const long = 'a'.repeat(80);
    const title = sessionTitle(session(), [message({ content: `line one\n${long}` })]);

    expect(title.endsWith('…')).toBe(true);
    expect(title).not.toContain('\n');
    expect(title.length).toBeLessThanOrEqual(48);
  });

  it('ignores non-user messages and blank content', () => {
    expect(sessionTitle(session(), [message({ role: 'assistant', content: 'hi' })])).toBe('abcdef12');
  });

  it('falls back to the short id when there is nothing to title with', () => {
    expect(sessionTitle(session())).toBe('abcdef12');
  });
});

describe('sessionPreview', () => {
  it('uses the first user message', () => {
    expect(sessionPreview(session(), [message({ content: 'What is local AI?' })])).toBe('What is local AI?');
  });

  it('falls back to the message count, then to an empty label', () => {
    expect(sessionPreview(session({ messageCount: 3 }), [])).toBe('3 messages');
    expect(sessionPreview(session({ messageCount: 1 }), [])).toBe('1 message');
    expect(sessionPreview(session({ messageCount: 0 }), [])).toBe('Empty session');
  });
});

describe('sortSessionsByRecency', () => {
  it('orders newest updatedAt first', () => {
    const older = session({ id: 'older', updatedAt: '2026-01-01T00:00:00.000Z' });
    const newer = session({ id: 'newer', updatedAt: '2026-02-01T00:00:00.000Z' });

    expect(sortSessionsByRecency([older, newer]).map((s) => s.id)).toEqual(['newer', 'older']);
  });
});

describe('groupSessionsByRecency', () => {
  // Dates are built in local time so the calendar-day maths is timezone-agnostic
  // (an ISO `Z` timestamp would land on a different local day in negative offsets).
  const now = new Date(2026, 1, 10, 12, 0, 0);
  const at = (year: number, month: number, day: number, hour: number) => new Date(year, month, day, hour).toISOString();

  it('lifts pinned sessions out of the recency buckets', () => {
    const pinnedSession = session({ id: 'pin', updatedAt: at(2025, 0, 1, 0) });
    const todaySession = session({ id: 'today', updatedAt: at(2026, 1, 10, 9) });

    const buckets = groupSessionsByRecency([pinnedSession, todaySession], ['pin'], now);

    expect(buckets.pinned.map((s) => s.id)).toEqual(['pin']);
    expect(buckets.today.map((s) => s.id)).toEqual(['today']);
    expect(buckets.earlier).toEqual([]);
  });

  it('splits today from earlier by calendar day', () => {
    const todaySession = session({ id: 'today', updatedAt: at(2026, 1, 10, 1) });
    const yesterday = session({ id: 'yesterday', updatedAt: at(2026, 1, 9, 23) });
    const lastMonth = session({ id: 'old', updatedAt: at(2026, 0, 1, 0) });

    const buckets = groupSessionsByRecency([todaySession, yesterday, lastMonth], [], now);

    expect(buckets.today.map((s) => s.id)).toEqual(['today']);
    expect(buckets.earlier.map((s) => s.id)).toEqual(['yesterday', 'old']);
  });

  it('treats an unparseable timestamp as earlier rather than today', () => {
    const broken = session({ id: 'broken', updatedAt: 'not-a-date', createdAt: 'not-a-date' });

    expect(groupSessionsByRecency([broken], [], now).earlier.map((s) => s.id)).toEqual(['broken']);
  });
});
