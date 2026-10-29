import { describe, expect, it } from 'vitest';
import type { SocialAccount } from '@lofiaistudio/shared';
import { socialPlatformBlocker } from '@lofiaistudio/shared';
import { draftPayload, draftProblem, emptyDraft, secretForWire, secretPlaceholder } from './socialAccountEditorHelpers';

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

describe('emptyDraft', () => {
  it('starts one blank field per credential the platform asks for', () => {
    expect(emptyDraft('bluesky')).toEqual({ handle: '', appPassword: '' });
    // An unimplemented platform offers no form, so its draft is empty.
    expect(emptyDraft('tiktok')).toEqual({});
  });
});

describe('draftProblem', () => {
  it('names the first required field that is blank', () => {
    expect(draftProblem('bluesky', {})).toBe('Enter the handle.');
    expect(draftProblem('bluesky', { handle: '@lofi.bsky.social' })).toBe('Enter the app password.');
    expect(draftProblem('bluesky', { handle: '@lofi.bsky.social', appPassword: 'abcd' })).toBeUndefined();
  });

  it('refuses an unimplemented platform with its blocker rather than a generic message', () => {
    // The panel must forward the *catalogue's* reason, whatever it says — so the assertion is that the
    // platform's own blocker arrives, not a sentence written here.
    expect(draftProblem('tiktok', {})).toContain('audit');
    expect(draftProblem('tiktok', {})).toBe(socialPlatformBlocker('tiktok'));
  });

  it('treats whitespace as blank', () => {
    expect(draftProblem('bluesky', { handle: '   ', appPassword: 'x' })).toBe('Enter the handle.');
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
    expect(draftPayload('bluesky', { handle: '@lofi.bsky.social', appPassword: 'abcd' })).toEqual({
      platform: 'bluesky',
      handle: '@lofi.bsky.social',
      appPassword: 'abcd',
    });

    // A blank secret is omitted, not sent as an empty string.
    expect(draftPayload('bluesky', { handle: '@lofi.bsky.social', appPassword: '' })).toEqual({
      platform: 'bluesky',
      handle: '@lofi.bsky.social',
    });
  });

  it('carries the label and the instance only when they were typed', () => {
    expect(draftPayload('bluesky', { handle: '@x', appPassword: 'p', name: 'LoFi' })).toMatchObject({ name: 'LoFi' });
    expect(
      draftPayload('bluesky', { handle: '@x', appPassword: 'p', instanceUrl: 'https://pds.example.com' }),
    ).toMatchObject({ instanceUrl: 'https://pds.example.com' });
    expect('name' in draftPayload('bluesky', { handle: '@x', appPassword: 'p' })).toBe(false);
  });

  it('never sends a field the platform does not ask for', () => {
    // A credential for another platform cannot be smuggled into this one's payload.
    const payload = draftPayload('bluesky', { handle: '@x', appPassword: 'p', clientSecret: 'nope' });

    expect('clientSecret' in payload).toBe(false);
  });
});

describe('secretPlaceholder', () => {
  it('says what a blank field does, and says nothing when there is no stored secret', () => {
    expect(secretPlaceholder(account)).toBe('Leave blank to keep the stored one');
    expect(secretPlaceholder(undefined)).toBe('');
  });
});
