import { describe, expect, it } from 'vitest';
import type { SocialAccount, SocialPost } from '@lofiaistudio/shared';
import {
  composerPayload,
  draftFromPost,
  emptyPostDraft,
  fromLocalInput,
  postDraftDirty,
  postDraftProblem,
  publishProblem,
  toLocalInput,
} from './socialComposerHelpers';

/**
 * The composer's pure rules.
 *
 * The distinction these protect is the one the panel is built on: **saving** is permissive (a draft
 * may have no target and no time) and **publishing** is not. Collapsing them would either refuse a
 * half-written draft or let a post be sent to a network that cannot accept it.
 */

function account(overrides: Partial<SocialAccount> = {}): SocialAccount {
  return {
    id: 'a1',
    platform: 'bluesky',
    name: 'LoFi',
    handle: '@lofi.bsky.social',
    enabled: true,
    status: 'connected',
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
    ...overrides,
  };
}

const READY = { name: 'Release notes', body: 'v0.2 is out.', targetAccountIds: ['a1'], scheduledAt: '' };

describe('the draft', () => {
  it('starts empty with nothing preselected', () => {
    expect(emptyPostDraft()).toEqual({ name: '', body: '', targetAccountIds: [], scheduledAt: '' });
  });

  it('round-trips a stored post through the local input format', () => {
    const post: SocialPost = {
      id: 'p1',
      name: 'Release notes',
      body: 'v0.2',
      targetAccountIds: ['a1'],
      status: 'scheduled',
      scheduledAt: '2026-11-01T10:00:00.000Z',
      results: [],
      origin: 'composer',
      createdAt: '2026-10-01T00:00:00.000Z',
      updatedAt: '2026-10-01T00:00:00.000Z',
    };

    const draft = draftFromPost(post);

    expect(draft.id).toBe('p1');
    // The input value is in the browser's zone, and converting it back gives the same instant.
    expect(fromLocalInput(draft.scheduledAt)).toBe('2026-11-01T10:00:00.000Z');
  });

  it('answers nothing for a value it cannot read', () => {
    expect(toLocalInput('not-a-date')).toBe('');
    expect(fromLocalInput('')).toBeUndefined();
    expect(fromLocalInput('not-a-date')).toBeUndefined();
  });
});

describe('postDraftProblem — saving', () => {
  it('needs only a title and a time it can parse', () => {
    expect(postDraftProblem({ name: '', body: '', targetAccountIds: [], scheduledAt: '' })).toBe(
      'Give the post a title.',
    );
    expect(postDraftProblem({ ...READY, scheduledAt: 'tomorrow-ish' })).toContain('not a valid date and time');
    // A draft may carry no body and no target: that is what "write it down first" means.
    expect(postDraftProblem({ name: 'x', body: '', targetAccountIds: [], scheduledAt: '' })).toBeUndefined();
  });
});

describe('publishProblem — publishing', () => {
  it('is stricter than saving: a body, a target and a usable account', () => {
    expect(publishProblem({ ...READY, body: '' }, [account()])).toBe('Write something to publish.');
    expect(publishProblem({ ...READY, targetAccountIds: [] }, [account()])).toBe(
      'Choose at least one account to publish to.',
    );
    expect(publishProblem({ ...READY, targetAccountIds: ['gone'] }, [account()])).toContain('has been removed');
    expect(publishProblem(READY, [account({ enabled: false })])).toContain('paused');
    expect(publishProblem(READY, [account({ status: 'needs_reauth' })])).toBeUndefined();
    expect(publishProblem(READY, [account()])).toBeUndefined();
  });

  it('refuses a platform that needs a destination the account has never been given', () => {
    // Publishing a Reddit post with no subreddit cannot work, and the request should not be sent to
    // find that out.
    const reddit = account({ id: 'r1', platform: 'reddit', target: '' });
    expect(publishProblem({ ...READY, targetAccountIds: ['r1'] }, [reddit])).toContain('needs a subreddit');

    expect(publishProblem({ ...READY, targetAccountIds: ['r1'] }, [{ ...reddit, target: 'r/lofi' }])).toBeUndefined();
  });

  it('refuses a body that is over the smallest target limit', () => {
    const bluesky = account();
    const long = { ...READY, body: 'x'.repeat(301) };

    expect(publishProblem(long, [bluesky])).toContain('over the 300-character limit for Bluesky');
  });
});

describe('composerPayload', () => {
  it('sends an emptied schedule as an empty string so a PUT can clear it', () => {
    // `PUT` merges: an omitted key would leave a stale instant on a post just un-scheduled.
    expect(composerPayload({ ...READY, scheduledAt: '' }).scheduledAt).toBe('');
    expect(composerPayload({ ...READY, scheduledAt: '2026-11-01T10:00' }).scheduledAt).toBeTruthy();
  });

  it('carries the answered item only when there is one', () => {
    // An ordinary post must not name an item it never saw; a reply must, so `repliedAt` can be set.
    expect(composerPayload(READY)).not.toHaveProperty('inReplyToInboundId');
    expect(composerPayload({ ...READY, inReplyToInboundId: 'i1' }).inReplyToInboundId).toBe('i1');
  });

  it('trims the title and keeps the body as typed', () => {
    const payload = composerPayload({ ...READY, name: '  Release notes  ', body: 'line one\nline two' });

    expect(payload.name).toBe('Release notes');
    expect(payload.body).toBe('line one\nline two');
  });
});

describe('postDraftDirty', () => {
  it('is quiet for an untouched edit and loud once anything changes', () => {
    const post: SocialPost = {
      id: 'p1',
      name: 'Release notes',
      body: 'v0.2',
      targetAccountIds: ['a1'],
      status: 'draft',
      results: [],
      origin: 'composer',
      createdAt: '2026-10-01T00:00:00.000Z',
      updatedAt: '2026-10-01T00:00:00.000Z',
    };

    expect(postDraftDirty(draftFromPost(post), post)).toBe(false);
    expect(postDraftDirty({ ...draftFromPost(post), body: 'changed' }, post)).toBe(true);
    // A new post is dirty as soon as anything is typed.
    expect(postDraftDirty(emptyPostDraft())).toBe(false);
    expect(postDraftDirty({ ...emptyPostDraft(), name: 'x' })).toBe(true);
  });
});
