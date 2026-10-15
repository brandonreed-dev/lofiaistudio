import type { EmailClassification, ScheduledEmail } from '@lofiaistudio/shared';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PROVIDER_META,
  FOLDER_META,
  FOLDER_ORDER,
  LIST_TAB_ORDER,
  SMART_VIEW_META,
  SMART_VIEW_ORDER,
  accountStatusMeta,
  describeScheduledEmail,
  filterByListTab,
  filterBySmartView,
  filterMessages,
  formatListTime,
  isEditableTarget,
  isPriorityMessage,
  messageTags,
  pendingScheduledEmails,
  resolveProviderMeta,
  rowSummary,
  smartViewForMessage,
  unreadCount,
  unreadForAccount,
} from './inboxHelpers';
import type { InboxFolder, InboxMessage, InboxSummary } from '@lofiaistudio/shared';

const message = (overrides: Partial<InboxMessage> = {}): InboxMessage => ({
  id: 'm1',
  accountId: 'a1',
  provider: 'outlook',
  folder: 'inbox',
  from: 'Alice <alice@example.com>',
  subject: 'Quarterly report',
  snippet: 'Numbers attached',
  body: 'Full body text',
  read: false,
  starred: false,
  flagged: false,
  answered: false,
  createdAt: '2024-01-15T12:00:00.000Z',
  updatedAt: '2024-01-15T12:00:00.000Z',
  ...overrides,
});

describe('resolveProviderMeta', () => {
  it('returns bespoke branding for known providers', () => {
    expect(resolveProviderMeta('gmail').color).toBe('#ea4335');
    expect(resolveProviderMeta('outlook').label).toBe('Outlook');
    expect(resolveProviderMeta('yahoo').label).toBe('Yahoo Mail');
    expect(resolveProviderMeta('icloud').label).toBe('iCloud Mail');
  });

  it('falls back instead of returning undefined for unknown providers', () => {
    expect(resolveProviderMeta('some-future-provider')).toBe(DEFAULT_PROVIDER_META);
    expect(resolveProviderMeta(undefined)).toBe(DEFAULT_PROVIDER_META);
    expect(resolveProviderMeta(null)).toBe(DEFAULT_PROVIDER_META);
  });
});

describe('folder metadata', () => {
  it('covers every folder exactly once, in display order', () => {
    expect(FOLDER_ORDER).toEqual(['inbox', 'sent', 'drafts', 'starred', 'archive', 'trash']);
    expect(Object.keys(FOLDER_META).sort()).toEqual([...FOLDER_ORDER].sort());
    for (const folder of FOLDER_ORDER) {
      expect(FOLDER_META[folder as InboxFolder].label).toBeTruthy();
    }
  });
});

describe('filterMessages', () => {
  const messages = [
    message({ id: '1', from: 'Alice', subject: 'Quarterly report' }),
    message({ id: '2', from: 'Bob', subject: 'Lunch', snippet: 'pizza plans' }),
    message({ id: '3', from: 'carol', subject: 'Invoices', snippet: 'monthly', body: 'BUDGET review' }),
  ];

  it('returns the same array when the query is blank', () => {
    expect(filterMessages(messages, '   ')).toBe(messages);
  });

  it('matches sender, subject, snippet and body case-insensitively', () => {
    expect(filterMessages(messages, 'alice').map((m) => m.id)).toEqual(['1']);
    expect(filterMessages(messages, 'REPORT').map((m) => m.id)).toEqual(['1']);
    expect(filterMessages(messages, 'pizza').map((m) => m.id)).toEqual(['2']);
    expect(filterMessages(messages, 'budget').map((m) => m.id)).toEqual(['3']);
  });

  it('returns an empty list when nothing matches', () => {
    expect(filterMessages(messages, 'nonexistent')).toEqual([]);
  });
});

describe('messageTags', () => {
  it('handles missing, array and JSON-text tags', () => {
    expect(messageTags({})).toEqual([]);
    expect(messageTags({ aiTags: ['work', 'urgent'] })).toEqual(['work', 'urgent']);
    expect(messageTags({ aiTags: '["work","urgent"]' })).toEqual(['work', 'urgent']);
  });

  it('ignores malformed or non-string payloads', () => {
    expect(messageTags({ aiTags: 'not json' })).toEqual([]);
    expect(messageTags({ aiTags: '{"a":1}' })).toEqual([]);
    expect(messageTags({ aiTags: '["ok",5,null]' as unknown as string })).toEqual(['ok']);
  });
});

describe('unreadCount', () => {
  it('counts only unread messages', () => {
    expect(unreadCount([{ read: false }, { read: true }, {}])).toBe(2);
    expect(unreadCount([])).toBe(0);
  });
});

describe('unreadForAccount', () => {
  const summary: InboxSummary = {
    totalUnread: 7,
    totalStarred: 1,
    accounts: [
      { accountId: 'a1', label: 'Work', provider: 'outlook', unread: 3 },
      { accountId: 'a2', label: 'Personal', provider: 'gmail', unread: 4 },
    ],
  };

  it('reads the per-account unread count from the server summary', () => {
    expect(unreadForAccount(summary, 'a1')).toBe(3);
    expect(unreadForAccount(summary, 'a2')).toBe(4);
  });

  it('returns the aggregate for the "All accounts" row', () => {
    expect(unreadForAccount(summary, null)).toBe(7);
  });

  it('degrades to zero without a summary or for unknown accounts', () => {
    expect(unreadForAccount(null, 'a1')).toBe(0);
    expect(unreadForAccount(summary, 'missing')).toBe(0);
  });
});

describe('accountStatusMeta', () => {
  const base = { status: 'connected' as const, lastError: undefined, lastSyncAt: undefined };

  it('prioritises an in-flight sync', () => {
    const meta = accountStatusMeta(base, { syncing: true });
    expect(meta.tone).toBe('syncing');
    expect(meta.dotColor).toBe('#f59e0b');
  });

  it('flags accounts that need signing in again', () => {
    const meta = accountStatusMeta({ ...base, status: 'needs_auth', lastError: 'AUTHENTICATE failed' });
    expect(meta.tone).toBe('auth');
    expect(meta.title).toBe('AUTHENTICATE failed');
  });

  it('surfaces the last sync result for a connected account', () => {
    const meta = accountStatusMeta(base, { syncing: false, lastResult: '+3 new, ~1 updated' });
    expect(meta.tone).toBe('ok');
    expect(meta.dotColor).toBe('#22c55e');
    expect(meta.detail).toBe('+3 new, ~1 updated');
  });

  it('never hides a disconnect error behind a sync summary', () => {
    const meta = accountStatusMeta({
      ...base,
      status: 'disconnected',
      lastError: 'Provided authentication mechanism is not supported',
    });
    expect(meta.tone).toBe('error');
    expect(meta.title).toBe('Provided authentication mechanism is not supported');
    expect(meta.detail).toBe('Provided authentication mechanism is not supported');
  });
});

describe('isEditableTarget', () => {
  it('rejects null and non-element targets', () => {
    expect(isEditableTarget(null)).toBe(false);
    expect(isEditableTarget(document.createElement('div'))).toBe(false);
  });

  it('accepts form fields', () => {
    for (const tag of ['input', 'textarea', 'select']) {
      expect(isEditableTarget(document.createElement(tag))).toBe(true);
    }
  });

  it('accepts contenteditable hosts', () => {
    const host = document.createElement('div');
    Object.defineProperty(host, 'isContentEditable', { value: true });
    expect(isEditableTarget(host)).toBe(true);
  });
});

/** Build a scheduled email without spelling out every field. */
const scheduledEmail = (overrides: Partial<ScheduledEmail> = {}): ScheduledEmail => ({
  id: 'sched-1',
  accountId: 'acc-outlook',
  composeRequest: { accountId: 'acc-outlook', to: ['alice@example.com'], subject: 'Later', body: 'Body' },
  scheduledAt: new Date(Date.now() + 60_000).toISOString(),
  status: 'pending',
  createdAt: new Date().toISOString(),
  ...overrides,
});

describe('pendingScheduledEmails', () => {
  it('keeps only queued mail, soonest first', () => {
    const soon = new Date(Date.now() + 60_000).toISOString();
    const later = new Date(Date.now() + 600_000).toISOString();
    const queued = pendingScheduledEmails([
      scheduledEmail({ id: 'later', scheduledAt: later }),
      scheduledEmail({ id: 'sent', status: 'sent' }),
      scheduledEmail({ id: 'soon', scheduledAt: soon }),
      scheduledEmail({ id: 'failed', status: 'failed' }),
    ]);

    expect(queued.map((email) => email.id)).toEqual(['soon', 'later']);
  });
});

describe('describeScheduledEmail', () => {
  it('says how far away the send time is', () => {
    const now = new Date('2024-01-15T12:00:00.000Z');

    expect(describeScheduledEmail({ scheduledAt: '2024-01-15T12:30:00.000Z' }, now)).toContain('in 30 min');
    expect(describeScheduledEmail({ scheduledAt: '2024-01-15T15:00:00.000Z' }, now)).toContain('in 3 h');
    expect(describeScheduledEmail({ scheduledAt: '2024-01-17T12:00:00.000Z' }, now)).toContain('in 2 d');
  });

  it('describes a time that has already passed as imminent', () => {
    const now = new Date('2024-01-15T12:00:00.000Z');

    expect(describeScheduledEmail({ scheduledAt: '2024-01-15T11:59:00.000Z' }, now)).toContain('any moment');
  });

  it('includes the failure when the send failed, and copes with a bad date', () => {
    const failed = describeScheduledEmail({
      scheduledAt: '2024-01-15T12:30:00.000Z',
      status: 'failed',
      error: 'SMTP said no',
    });
    expect(failed).toContain('failed: SMTP said no');

    expect(describeScheduledEmail({ scheduledAt: 'not-a-date' })).toBe('Unknown send time');
  });
});

describe('smart views', () => {
  const classification = (overrides: Partial<EmailClassification> = {}): EmailClassification => ({
    spam: false,
    spamScore: 0,
    urgency: 'low',
    tags: [],
    ...overrides,
  });

  it('covers every smart view with a label', () => {
    expect(SMART_VIEW_ORDER).toEqual(['needs-reply', 'bills', 'fyi']);
    for (const view of SMART_VIEW_ORDER) {
      expect(SMART_VIEW_META[view].label).toBeTruthy();
      expect(SMART_VIEW_META[view].shortLabel).toBeTruthy();
    }
    expect(LIST_TAB_ORDER).toEqual(['all', 'unread', 'priority']);
  });

  it('routes bills and newsletters before urgency', () => {
    expect(smartViewForMessage({ aiTags: ['bill'] }, classification({ urgency: 'high' }))).toBe('bills');
    expect(smartViewForMessage({ aiTags: ['newsletter'] })).toBe('fyi');
    expect(smartViewForMessage({ aiUrgency: 'high' })).toBe('needs-reply');
    expect(smartViewForMessage({ aiTags: ['action'] })).toBe('needs-reply');
  });

  it('prefers the live AI cache over the stored row', () => {
    expect(smartViewForMessage({ aiTags: ['newsletter'] }, classification({ tags: ['bill'] }))).toBe('bills');
  });

  it('leaves unclassified mail out of every smart view', () => {
    expect(smartViewForMessage({})).toBeNull();
    expect(isPriorityMessage({})).toBe(false);
    expect(isPriorityMessage({ aiUrgency: 'high' })).toBe(true);
  });

  it('filters by smart view and by tab', () => {
    const bill = message({ id: 'bill', aiTags: ['bill'] });
    const news = message({ id: 'news', aiTags: ['newsletter'] });
    const urgent = message({ id: 'urgent', aiUrgency: 'high', read: true });
    const plain = message({ id: 'plain' });
    const all = [bill, news, urgent, plain];

    expect(filterBySmartView(all, null)).toBe(all);
    expect(filterBySmartView(all, 'bills').map((m) => m.id)).toEqual(['bill']);
    expect(filterBySmartView(all, 'fyi').map((m) => m.id)).toEqual(['news']);
    expect(filterBySmartView(all, 'needs-reply').map((m) => m.id)).toEqual(['urgent']);

    expect(filterByListTab(all, 'all')).toBe(all);
    expect(filterByListTab(all, 'unread').map((m) => m.id)).toEqual(['bill', 'news', 'plain']);
    expect(filterByListTab(all, 'priority').map((m) => m.id)).toEqual(['urgent']);
  });

  it('reads the live cache when filtering by id', () => {
    const tagged = message({ id: 'live' });
    const aiTags = { live: classification({ tags: ['receipt'] }) };
    expect(filterBySmartView([tagged], 'bills', aiTags).map((m) => m.id)).toEqual(['live']);
    expect(filterByListTab([tagged], 'priority', aiTags)).toEqual([]);
    const urgentTags = { live: classification({ tags: ['action'] }) };
    expect(filterByListTab([tagged], 'priority', urgentTags).map((m) => m.id)).toEqual(['live']);
  });

  it('prefers the cached summary for the row subtitle', () => {
    expect(rowSummary({ aiSummary: 'Priya wants a quote.' }, null)).toBe('Priya wants a quote.');
    expect(rowSummary({ snippet: 'Numbers attached' }, { bullets: ['First bullet'] })).toBe('First bullet');
    expect(rowSummary({ snippet: 'Numbers attached' }, null)).toBe('Numbers attached');
    expect(rowSummary({}, null)).toBe('No preview available.');
  });

  it('formats list timestamps like the mock', () => {
    const now = new Date('2024-01-15T12:00:00');
    expect(formatListTime('2024-01-15T10:42:00', now)).toContain('10:42');
    expect(formatListTime('2024-01-14T10:42:00', now)).toBe('Yesterday');
    expect(formatListTime('2024-01-12T10:42:00', now)).toBe('Fri');
    expect(formatListTime('2023-09-27T10:42:00', now)).toContain('9/27');
    expect(formatListTime('not-a-date', now)).toBe('');
  });
});
