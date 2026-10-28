import { describe, expect, it } from 'vitest';
import { inboxSmartViewFor, needsReply } from './inboxRules.js';

/**
 * The smart-view rule, shared by the Inbox panel and the `email.needs_reply` job event.
 *
 * The precedence is the panel's own and is the part worth pinning: a receipt for a meeting is a
 * bill, a newsletter that mentions an action is FYI, and only what survives both is "needs reply".
 * If the event and the tab disagreed, a job would fire for mail the user never sees in Priority.
 */
describe('inboxSmartViewFor', () => {
  it('answers null for unclassified mail', () => {
    expect(inboxSmartViewFor({})).toBeNull();
    expect(inboxSmartViewFor({ tags: [] })).toBeNull();
    expect(inboxSmartViewFor({ urgency: 'low', tags: ['travel'] })).toBeNull();
  });

  it('puts a bill first, even when another tag would say otherwise', () => {
    expect(inboxSmartViewFor({ tags: ['receipt'] })).toBe('bills');
    expect(inboxSmartViewFor({ tags: ['bill', 'meeting'] })).toBe('bills');
  });

  it('puts FYI above needs-reply', () => {
    expect(inboxSmartViewFor({ tags: ['newsletter', 'action'] })).toBe('fyi');
    expect(inboxSmartViewFor({ tags: ['social'] })).toBe('fyi');
  });

  it('needs a reply for high urgency or an action-shaped tag', () => {
    expect(inboxSmartViewFor({ urgency: 'high' })).toBe('needs-reply');
    for (const tag of ['action', 'deadline', 'follow-up', 'meeting', 'project']) {
      expect(inboxSmartViewFor({ tags: [tag] })).toBe('needs-reply');
    }
  });

  it('matches case-insensitively, because a model does not promise lower case', () => {
    expect(inboxSmartViewFor({ tags: ['Action'] })).toBe('needs-reply');
    expect(inboxSmartViewFor({ tags: ['RECEIPT'] })).toBe('bills');
    expect(inboxSmartViewFor({ tags: ['Newsletter'] })).toBe('fyi');
  });
});

describe('needsReply', () => {
  it('is the needs-reply view, and nothing else', () => {
    expect(needsReply({ urgency: 'high' })).toBe(true);
    expect(needsReply({ tags: ['action'] })).toBe(true);

    // A bill and an FYI are "handle me" and "read later", not "answer me".
    expect(needsReply({ tags: ['bill'] })).toBe(false);
    expect(needsReply({ tags: ['newsletter'] })).toBe(false);
    expect(needsReply({})).toBe(false);
  });
});
