import { describe, expect, it } from 'vitest';
import { PROJECT_INFO } from '@lofiaistudio/shared';
import {
  ATTRIBUTION_NOTE,
  COMMERCIAL_CONTACT,
  COMMERCIAL_EDITION,
  COMMUNITY_EDITION,
  LICENSE_DOWNLOAD_FILENAME,
  LICENSE_EDITIONS,
  NOT_IMPLEMENTED_NOTE,
  REPOSITORY_URL,
  SUPPORT_CHANNELS,
} from './licenseCatalog';

/**
 * The panel's claims.
 *
 * Everything the panel asserts lives in these tables, so a claim is a row that can be reviewed
 * and pinned rather than a string buried in markup. The tests below are mostly about what is
 * **absent**: the mock's third edition, its prices, its GitHub Sponsors button and its
 * "ChromaDB, Qdrant & SQLite" feature list are all things this build cannot back.
 */

describe('the edition table', () => {
  it('marks exactly one edition as the one this build is', () => {
    expect(LICENSE_EDITIONS.filter((edition) => edition.current)).toEqual([COMMUNITY_EDITION]);
    expect(COMMERCIAL_EDITION.current).toBe(false);
  });

  it('offers no second edition behind a key', () => {
    // The mock's Pro card is absent: there is no licensing subsystem that could select one.
    expect(LICENSE_EDITIONS.map((edition) => edition.id)).toEqual(['community', 'commercial']);
  });

  it('describes this build rather than the mock', () => {
    const text = LICENSE_EDITIONS.flatMap((edition) => edition.features).join(' ');

    // The mock lists three vector databases; this build has one local SQLite index.
    expect(text).not.toMatch(/chroma|qdrant|lancedb/i);
    expect(text).toMatch(/SQLite/);
    // …and the mock's Discord invite has nowhere to point.
    expect(text).not.toMatch(/discord/i);
  });

  it('promises nothing about a deployment that does not exist yet', () => {
    const text = COMMERCIAL_EDITION.features.join(' ');

    // Single sign-on is explicitly not implemented (docs/auth.md), so it is not a bullet.
    expect(text).not.toMatch(/\bSSO\b|single sign-on/i);
    expect(text).toMatch(/by email/i);
  });

  it('gives every edition a tagline and at least one bullet', () => {
    for (const edition of LICENSE_EDITIONS) {
      expect(edition.tagline.length).toBeGreaterThan(10);
      expect(edition.features.length).toBeGreaterThan(0);
    }
  });
});

describe('the support channels', () => {
  it('points every channel at a page over https', () => {
    expect(SUPPORT_CHANNELS.length).toBeGreaterThan(0);
    for (const channel of SUPPORT_CHANNELS) {
      expect(channel.href).toMatch(/^https:\/\//);
      expect(channel.label.length).toBeGreaterThan(0);
      expect(channel.description.length).toBeGreaterThan(0);
    }
  });

  it('keeps the real addresses, and only those', () => {
    expect(SUPPORT_CHANNELS.map((channel) => channel.href)).toEqual([
      'https://www.patreon.com/cw/BrandonReed_Dev',
      'https://buymeacoffee.com/brandonreeg',
      'https://www.paypal.me/brandonreeddev',
    ]);
  });

  it('offers no GitHub Sponsors button, because the repository has no such page', () => {
    expect(SUPPORT_CHANNELS.map((channel) => channel.href).join(' ')).not.toContain('github.com');
  });
});

describe('the shared facts', () => {
  it('takes the repository from PROJECT_INFO rather than a second literal', () => {
    expect(REPOSITORY_URL).toBe(PROJECT_INFO.repositoryUrl);
  });

  it('names the licence file the repository actually has', () => {
    expect(LICENSE_DOWNLOAD_FILENAME).toBe('LICENSE');
  });

  it('has a real address for commercial enquiries', () => {
    expect(COMMERCIAL_CONTACT).toMatch(/^[^@\s]+@[^@\s]+$/);
  });

  it('states the absences in the panel, not only in the docs', () => {
    expect(NOT_IMPLEMENTED_NOTE).toMatch(/no licence key/i);
    expect(ATTRIBUTION_NOTE).toMatch(/NOTICE/);
  });
});
