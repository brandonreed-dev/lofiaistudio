import { describe, expect, it } from 'vitest';
import {
  IMPLEMENTED_SOCIAL_PLATFORMS,
  SOCIAL_PLATFORMS,
  SOCIAL_PLATFORM_DEFS,
  isSocialPlatform,
  isSocialPlatformImplemented,
  socialCredentialFields,
  socialPlatformBlocker,
  socialPlatformDef,
  socialPostLimit,
  socialReportsFollowers,
  socialSecretFields,
} from './socialPlatforms.js';

/**
 * The platform table is the panel's and the server's shared contract.
 *
 * What these assertions pin is the *honesty* of the table, not its contents: an
 * unimplemented platform must carry a reason, an implemented one must not carry a blocker,
 * and a credential field must declare whether it is a secret — because that flag is what
 * makes the masked read and the "blank means unchanged" rule work.
 */
describe('the social platform catalogue', () => {
  it('describes every platform in the union, and nothing else', () => {
    expect(SOCIAL_PLATFORM_DEFS.map((def) => def.id)).toEqual([...SOCIAL_PLATFORMS]);
  });

  it('gives every unimplemented platform a reason, and every implemented one none', () => {
    for (const def of SOCIAL_PLATFORM_DEFS) {
      if (def.implemented) {
        expect(def.blocker, `${def.id} is implemented but carries a blocker`).toBeUndefined();
        // A platform that can be connected must also declare what it asks for.
        expect(socialCredentialFields(def.id).length).toBeGreaterThan(0);
      } else {
        // The blocker is what the panel renders instead of a form: `draftProblem` refuses the
        // platform before it looks at a single field, so a credential list on an unimplemented
        // entry describes what the platform *would* need rather than offering it.
        expect(def.blocker, `${def.id} needs a reason`).toBeTruthy();
      }
    }
  });

  it('lists exactly the platforms this build can act on', () => {
    // Both are reachable from a loopback-only build: Bluesky takes a handle and an app password, and a
    // Reddit *script* app needs no redirect URI.
    expect([...IMPLEMENTED_SOCIAL_PLATFORMS]).toEqual(['bluesky', 'reddit', 'x']);
    expect(isSocialPlatformImplemented('bluesky')).toBe(true);
    expect(isSocialPlatformImplemented('reddit')).toBe(true);
    // X, through the PIN flow — the only one of the six that was ever reachable.
    expect(isSocialPlatformImplemented('x')).toBe(true);
    // The six that remain each state their blocker rather than offering a form.
    expect(isSocialPlatformImplemented('instagram')).toBe(false);
    expect(socialPlatformBlocker('instagram')).toBeTruthy();
  });

  it('asks Bluesky for a handle and an app password, and marks only the password secret', () => {
    const fields = socialCredentialFields('bluesky');

    // `appSecret` is the name the service reads and the account stores; “App password” is the label
    // the user reads. Declaring `appPassword` as the *field* once made the dialog post a key nothing
    // consumed, so a correct app password came back as “Enter the app password.”.
    expect(fields.map((spec) => spec.field)).toEqual(['handle', 'appSecret']);
    expect(fields.find((spec) => spec.field === 'appSecret')?.label).toBe('App password');
    expect(socialSecretFields('bluesky')).toEqual(['appSecret']);
    expect(fields.every((spec) => spec.required)).toBe(true);
  });

  it('reports whether each platform publishes a follower count', () => {
    // Reddit reports karma, so the panel must print `—` instead of a zero audience.
    expect(socialReportsFollowers('bluesky')).toBe(true);
    expect(socialReportsFollowers('reddit')).toBe(false);
  });

  it('carries the post limits the composer checks against', () => {
    expect(socialPostLimit('bluesky')).toBe(300);
    expect(socialPostLimit('x')).toBe(280);
    expect(socialPostLimit('reddit')).toBe(300);
  });

  it('recognises only the platforms the union knows', () => {
    expect(isSocialPlatform('bluesky')).toBe(true);
    expect(isSocialPlatform('myspace')).toBe(false);
    expect(isSocialPlatform(42)).toBe(false);
    expect(isSocialPlatform(null)).toBe(false);
    // A prototype key must not pass a membership check by accident.
    expect(isSocialPlatform('toString')).toBe(false);
    expect(socialPlatformDef('bluesky')?.label).toBe('Bluesky');
  });
});

describe('the blockers', () => {
  it('says which *kind* of obstacle each platform really has', () => {
    // A tile that calls a gated platform impossible is the same failure as an invented metric, so the
    // three categories are pinned: reachable, audit-gated, and genuinely not-from-loopback.

    // X is implemented now, so it states no blocker at all.
    expect(socialPlatformBlocker('x')).toBeUndefined();

    // Audit-gated — signing in works; the review is what restricts the content.
    expect(socialPlatformBlocker('youtube')).toMatch(/audit/i);
    expect(socialPlatformBlocker('tiktok')).toMatch(/audit/i);
    // …and TikTok posts a local file, so its blocker must not claim a public-media-URL problem.
    expect(socialPlatformBlocker('tiktok')).toMatch(/FILE_UPLOAD/);

    // Not from loopback — Meta fetches the media, and every one of the three needs an HTTPS redirect.
    expect(socialPlatformBlocker('instagram')).toMatch(/publicly accessible/);
    for (const platform of ['facebook', 'instagram', 'linkedin'] as const) {
      expect(socialPlatformBlocker(platform)).toMatch(/HTTPS/);
    }
  });
});
