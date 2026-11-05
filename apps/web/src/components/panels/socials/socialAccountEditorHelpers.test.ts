import { describe, expect, it } from 'vitest';
import type { SocialAccount } from '@lofiaistudio/shared';
import { socialPlatformBlocker } from '@lofiaistudio/shared';
import {
  draftFromAccount,
  draftPayload,
  draftProblem,
  emptyDraft,
  secretForWire,
  secretPlaceholder,
} from './socialAccountEditorHelpers';

/**
 * The connect form's pure rules.
 *
 * The rule these exist to protect is the one that bit the Integrations editor: a `PUT`
 * merges, so a payload that carries a blank or masked secret would either erase the stored
 * credential or overwrite the ciphertext with bullets. `secretForWire` is the choke point.
 */

const account: SocialAccount = {
  id: 'a1',
  platform: 'bluesky',
  name: 'LoFi',
  handle: '@lofi.bsky.social',
  enabled: true,
  status: 'connected',
  appSecret: 'abcde•••',
  createdAt: '2026-10-01T00:00:00.000Z',
  updatedAt: '2026-10-01T00:00:00.000Z',
};

/** A stored Reddit account: the app id is kept, and the password never is. */
const redditAccount: SocialAccount = {
  id: 'a2',
  platform: 'reddit',
  name: 'Docs bot',
  handle: 'u/docs',
  enabled: true,
  status: 'connected',
  clientId: 'app-id',
  createdAt: '2026-10-01T00:00:00.000Z',
  updatedAt: '2026-10-01T00:00:00.000Z',
};

describe('emptyDraft', () => {
  it('starts one blank field per credential the platform asks for', () => {
    // `appSecret` is the field name the server reads; “App password” is only the label.
    expect(emptyDraft('bluesky')).toEqual({ handle: '', appSecret: '' });
    // An unimplemented platform offers no form, so its draft is empty.
    expect(emptyDraft('tiktok')).toEqual({});
  });
});

describe('draftFromAccount', () => {
  it('prefills the identifiers the account stores, and never a secret', () => {
    const draft = draftFromAccount(account);

    expect(draft).toEqual({ name: 'LoFi', handle: '@lofi.bsky.social' });
    // The read hands back a mask, so a prefilled secret would be a bullet to overwrite it with.
    expect('appSecret' in draft).toBe(false);
  });

  it('leaves a stored account submittable', () => {
    // Regression: the draft used to carry only the name, so a blank required handle meant
    // `draftProblem` reported one and Save was disabled on every stored account.
    expect(draftProblem('bluesky', draftFromAccount(account), account)).toBeUndefined();

    // The payload can then re-prove a replacement password, because the handle travels beside it.
    expect(draftPayload('bluesky', { ...draftFromAccount(account), appSecret: 'new-pass' })).toEqual({
      platform: 'bluesky',
      name: 'LoFi',
      handle: '@lofi.bsky.social',
      appSecret: 'new-pass',
    });
  });

  it('prefills what is stored and stays honest about what is not', () => {
    const draft = draftFromAccount(redditAccount);

    // The app id is stored in the clear, so it comes back; the username and password never are,
    // so the form still asks for them instead of guessing from `u/docs`.
    expect(draft).toEqual({ name: 'Docs bot', clientId: 'app-id' });
    expect(draftProblem('reddit', draft, redditAccount)).toBe('Enter the reddit username.');
  });
});

describe('draftProblem', () => {
  it('names the first required field that is blank', () => {
    expect(draftProblem('bluesky', {})).toBe('Enter the handle.');
    expect(draftProblem('bluesky', { handle: '@lofi.bsky.social' })).toBe('Enter the app password.');
    expect(draftProblem('bluesky', { handle: '@lofi.bsky.social', appSecret: 'abcd' })).toBeUndefined();
  });

  it('refuses an unimplemented platform with its blocker rather than a generic message', () => {
    // The panel must forward the *catalogue's* reason, whatever it says — so the assertion is that the
    // platform's own blocker arrives, not a sentence written here.
    expect(draftProblem('tiktok', {})).toContain('audit');
    expect(draftProblem('tiktok', {})).toBe(socialPlatformBlocker('tiktok'));
  });

  it('treats whitespace as blank', () => {
    expect(draftProblem('bluesky', { handle: '   ', appSecret: 'x' })).toBe('Enter the handle.');
  });

  it('accepts a stored secret in place of a blank field, but never a blank identifier', () => {
    // Connecting: every required field has to be typed.
    expect(draftProblem('bluesky', { handle: '@x' })).toBe('Enter the app password.');
    // Editing: the blank secret means "keep the stored one", so the mask on file answers it — while
    // a missing identifier is still a real problem, because nothing on the server can supply it.
    expect(draftProblem('bluesky', { handle: '@x' }, account)).toBeUndefined();
    expect(draftProblem('bluesky', { handle: '' }, account)).toBe('Enter the handle.');
  });
});

describe('secretForWire', () => {
  it('treats blank and a mask as "keep the stored one"', () => {
    expect(secretForWire(undefined)).toBeUndefined();
    expect(secretForWire('')).toBeUndefined();
    expect(secretForWire('   ')).toBeUndefined();
    // A mask came from a read, so sending it back would overwrite the ciphertext with bullets.
    expect(secretForWire('abcde•••')).toBeUndefined();
  });

  it('passes a real secret through, trimmed', () => {
    expect(secretForWire('  new-password  ')).toBe('new-password');
  });
});

describe('draftPayload', () => {
  it('sends only the platform\u2019s own fields, and omits the blanks', () => {
    expect(draftPayload('bluesky', { handle: '@lofi.bsky.social', appSecret: 'abcd' })).toEqual({
      platform: 'bluesky',
      handle: '@lofi.bsky.social',
      // The key the server reads. Anything else is a credential it never sees.
      appSecret: 'abcd',
    });

    // A blank secret is omitted, not sent as an empty string.
    expect(draftPayload('bluesky', { handle: '@lofi.bsky.social', appSecret: '' })).toEqual({
      platform: 'bluesky',
      handle: '@lofi.bsky.social',
    });
  });

  it('carries the label and the instance only when they were typed', () => {
    expect(draftPayload('bluesky', { handle: '@x', appSecret: 'p', name: 'LoFi' })).toMatchObject({ name: 'LoFi' });
    expect(
      draftPayload('bluesky', { handle: '@x', appSecret: 'p', instanceUrl: 'https://pds.example.com' }),
    ).toMatchObject({ instanceUrl: 'https://pds.example.com' });
    expect('name' in draftPayload('bluesky', { handle: '@x', appSecret: 'p' })).toBe(false);
  });

  it('never sends a field the platform does not ask for', () => {
    // A credential for another platform cannot be smuggled into this one's payload.
    const payload = draftPayload('bluesky', { handle: '@x', appSecret: 'p', clientSecret: 'nope' });

    expect('clientSecret' in payload).toBe(false);
  });
});

describe('secretPlaceholder', () => {
  it('says what a blank field does, and says nothing when there is no stored secret', () => {
    expect(secretPlaceholder(account)).toBe('Leave blank to keep the stored one');
    expect(secretPlaceholder(undefined)).toBe('');
  });
});
