/**
 * The Inbox's smart-view rule, shared by the panel and the server.
 *
 * It started life in `panels/inbox/inboxHelpers.ts`, where it decided which tab a message belongs
 * to. The Jobs panel needs the same answer for a different reason: `email.needs_reply` fires a job
 * when a message wants an answer, and a second copy of "which tags mean that" would let the event
 * and the inbox disagree about the same email.
 *
 * Everything here is pure and case-insensitive: a model that answers `Action` must match the same
 * rule as one that answers `action`.
 */

/** The three inbox smart views. */
export type InboxSmartView = 'needs-reply' | 'bills' | 'fyi';

/** Tags that mean a message wants an answer. */
export const NEEDS_REPLY_TAGS: readonly string[] = ['action', 'deadline', 'follow-up', 'meeting', 'project'];

/** Tags that mean money is involved (an invoice or a receipt). */
export const BILL_TAGS: readonly string[] = ['bill', 'receipt'];

/** Tags that mean "read it later, nothing to do". */
export const FYI_TAGS: readonly string[] = ['newsletter', 'social'];

/** What a classification (live or stored) contributes to the rule. */
export interface InboxClassificationSummary {
  /** `low` · `medium` · `high`; absent means "not classified". */
  urgency?: string;
  tags?: readonly string[];
}

function normalised(tags: readonly string[] | undefined): string[] {
  return (tags ?? []).map((tag) => tag.toLowerCase());
}

/**
 * Which smart view a message belongs to, or `null`.
 *
 * Precedence matters and is the panel's own: a receipt for a meeting is a bill, a newsletter that
 * mentions an action is FYI, and only what is left can be "needs reply". Unclassified mail returns
 * `null`, so it is never filtered out of All.
 */
export function inboxSmartViewFor(classification: InboxClassificationSummary): InboxSmartView | null {
  const tags = normalised(classification.tags);
  if (tags.some((tag) => BILL_TAGS.includes(tag))) return 'bills';
  if (tags.some((tag) => FYI_TAGS.includes(tag))) return 'fyi';
  if (classification.urgency === 'high' || tags.some((tag) => NEEDS_REPLY_TAGS.includes(tag))) {
    return 'needs-reply';
  }
  return null;
}

/**
 * True when a message wants an answer.
 *
 * This is the narrow question `email.needs_reply` asks; it is deliberately not "is this a bill or
 * FYI", because a job that reacts to mail should not fire for a receipt.
 */
export function needsReply(classification: InboxClassificationSummary): boolean {
  return inboxSmartViewFor(classification) === 'needs-reply';
}
