import type { SocialAccount, SocialPost } from '@lofiaistudio/shared';
import { socialTargetSpec } from '@lofiaistudio/shared';
import { lengthProblems } from './socialsPanelHelpers';

/**
 * The composer's pure rules.
 *
 * Extracted for the reason `integrationEditorHelpers` and `socialAccountEditorHelpers` exist: a
 * payload built inside JSX is a payload nobody can test, and the checks the composer shows must be
 * the checks the server enforces.
 */

/** The composer's form state. `id` present means "edit an existing post". */
export interface PostDraft {
  id?: string;
  name: string;
  body: string;
  targetAccountIds: string[];
  /** `datetime-local` value (`YYYY-MM-DDTHH:mm`); empty means "save as a draft". */
  scheduledAt: string;
  /**
   * The inbound item this post answers, when it was opened from the feed's Reply.
   *
   * Not a form field: it travels with the draft so publishing can stamp `repliedAt` on the item, and
   * Bluesky can thread the answer under the post it replies to.
   */
  inReplyToInboundId?: string;
}

/** An empty draft, with nothing preselected — a post with no target is a valid draft. */
export function emptyPostDraft(): PostDraft {
  return { name: '', body: '', targetAccountIds: [], scheduledAt: '' };
}

/** The draft for an existing post, with its stored instant rendered into the local input format. */
export function draftFromPost(post: SocialPost): PostDraft {
  return {
    id: post.id,
    name: post.name,
    body: post.body,
    targetAccountIds: [...post.targetAccountIds],
    scheduledAt: post.scheduledAt ? toLocalInput(post.scheduledAt) : '',
  };
}

/** An ISO instant as the value a `datetime-local` input expects, in the browser's own zone. */
export function toLocalInput(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(
    date.getMinutes(),
  )}`;
}

/** A `datetime-local` value as the ISO instant the queue stores. */
export function fromLocalInput(value: string): string | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

/**
 * The first reason this draft cannot be saved, or `undefined`.
 *
 * Saving is deliberately permissive — a draft may have no target and no time, because that is what
 * "write it down first" means. The two things it *cannot* have are no title (the server requires
 * one) and a time it cannot parse.
 */
export function postDraftProblem(draft: PostDraft): string | undefined {
  if (!draft.name.trim()) return 'Give the post a title.';
  if (draft.scheduledAt && !fromLocalInput(draft.scheduledAt)) return 'That schedule is not a valid date and time.';
  return undefined;
}

/**
 * The reasons this draft cannot be **published**, which are stricter than the reasons it cannot be
 * saved.
 *
 * A target account that needs a destination it has never been given is refused here rather than at
 * the network: publishing a Reddit post with no subreddit cannot work, and discovering that after
 * the request is a worse experience than being told before it.
 */
export function publishProblem(draft: PostDraft, accounts: SocialAccount[]): string | undefined {
  const saveProblem = postDraftProblem(draft);
  if (saveProblem) return saveProblem;
  if (!draft.body.trim()) return 'Write something to publish.';
  if (draft.targetAccountIds.length === 0) return 'Choose at least one account to publish to.';

  for (const accountId of draft.targetAccountIds) {
    const account = accounts.find((candidate) => candidate.id === accountId);
    if (!account) return 'One of the chosen accounts has been removed.';
    if (!account.enabled) return `${account.name} is paused. Enable it to publish.`;
    const target = socialTargetSpec(account.platform);
    if (target && !account.target?.trim()) {
      return `${account.name} needs a ${target.label.toLowerCase()} before it can publish.`;
    }
  }

  const tooLong = lengthProblems(
    draft.body,
    accounts.filter((account) => draft.targetAccountIds.includes(account.id)),
  );
  if (tooLong.length > 0) {
    const first = tooLong[0]!;
    return `${first.length} characters is over the ${first.limit}-character limit for ${first.label}.`;
  }

  return undefined;
}

/** The payload the composer submits. */
export function composerPayload(draft: PostDraft): Record<string, unknown> {
  const scheduledAt = fromLocalInput(draft.scheduledAt);
  return {
    name: draft.name.trim(),
    body: draft.body,
    targetAccountIds: draft.targetAccountIds,
    // An emptied schedule is sent as an empty string rather than omitted: `PUT` merges, so an
    // omitted key would leave a stale instant on a post the user just un-scheduled.
    scheduledAt: scheduledAt ?? '',
    // Sent only when the post answers something, so an ordinary post carries no link to invent.
    ...(draft.inReplyToInboundId ? { inReplyToInboundId: draft.inReplyToInboundId } : {}),
  };
}

/** Whether the draft differs from the post it came from, so the marker is not shown on a no-op. */
export function postDraftDirty(draft: PostDraft, post?: SocialPost): boolean {
  if (!post)
    return Boolean(draft.name.trim() || draft.body.trim() || draft.targetAccountIds.length || draft.scheduledAt);
  const original = draftFromPost(post);
  return (
    draft.name !== original.name ||
    draft.body !== original.body ||
    draft.scheduledAt !== original.scheduledAt ||
    draft.targetAccountIds.join(',') !== original.targetAccountIds.join(',')
  );
}
