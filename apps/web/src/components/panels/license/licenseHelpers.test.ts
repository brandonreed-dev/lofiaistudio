import { describe, expect, it } from 'vitest';
import { PROJECT_INFO, type LicenseFacts } from '@lofiaistudio/shared';
import {
  hasLicenseText,
  licenseFactsWithFallback,
  licenseKpis,
  licensePathLabel,
  licenseTextBlob,
  normalizeLicenseText,
} from './licenseHelpers';

/**
 * The License panel's pure logic.
 *
 * The rule this file exists for is the first one: **a fact that could not be read is `'—'`, not
 * a plausible value.** The server answers `null` for a manifest or `LICENSE` it could not
 * reach, and the difference between "0.1.0" and "—" is the difference between a measurement and
 * an invention.
 */

const FACTS: LicenseFacts = {
  spdx: 'MIT',
  name: 'lofiaistudio',
  version: '0.1.0',
  copyrightHolder: 'Brandon Reed & LoFi AI Studio Contributors',
  repositoryUrl: PROJECT_INFO.repositoryUrl,
  homepageUrl: 'https://lofiaistudio.com',
  licensePath: 'C:/repo/LICENSE',
  licenseText: 'MIT License\n\nPermission is hereby granted…\n',
};

/** The same build, with nothing readable on disk. */
const UNREADABLE: LicenseFacts = {
  spdx: 'MIT',
  name: 'lofiaistudio',
  version: null,
  copyrightHolder: null,
  repositoryUrl: PROJECT_INFO.repositoryUrl,
  homepageUrl: null,
  licensePath: null,
  licenseText: null,
};

describe('licenseKpis', () => {
  it('reports the facts it was given', () => {
    const kpis = licenseKpis(FACTS);

    expect(kpis.map((kpi) => kpi.id)).toEqual(['licence', 'edition', 'build', 'outbound']);
    expect(kpis.map((kpi) => kpi.value)).toEqual(['MIT', 'Community', '0.1.0', 'None']);
  });

  it('shows a dash — not a version — when the manifest could not be read', () => {
    const build = licenseKpis(UNREADABLE).find((kpi) => kpi.id === 'build');

    expect(build?.value).toBe('—');
    expect(build?.detail).toMatch(/could not be read/i);
  });

  it('says what each figure covers', () => {
    for (const kpi of licenseKpis(FACTS)) {
      expect(kpi.detail.length).toBeGreaterThan(10);
      expect(kpi.color).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it('claims one edition, because that is what the build ships', () => {
    const edition = licenseKpis(FACTS).find((kpi) => kpi.id === 'edition');

    expect(edition?.value).toBe('Community');
    expect(edition?.detail).toMatch(/no key/i);
  });
});

describe('licenseFactsWithFallback', () => {
  it('passes reported facts through untouched', () => {
    expect(licenseFactsWithFallback(FACTS)).toBe(FACTS);
  });

  it('keeps the facts that are true of the project, and nothing else', () => {
    const facts = licenseFactsWithFallback(undefined);

    // The licence and the repository are facts about the project, so they survive a failed read.
    expect(facts.spdx).toBe(PROJECT_INFO.spdxLicense);
    expect(facts.repositoryUrl).toBe(PROJECT_INFO.repositoryUrl);
    // The rest is only knowable from the files, so it stays unknown.
    expect(facts.version).toBeNull();
    expect(facts.copyrightHolder).toBeNull();
    expect(facts.licensePath).toBeNull();
    expect(facts.licenseText).toBeNull();
  });
});

describe('hasLicenseText', () => {
  it('is true only when there is text to show', () => {
    expect(hasLicenseText(FACTS)).toBe(true);
    expect(hasLicenseText(UNREADABLE)).toBe(false);
    expect(hasLicenseText({ ...FACTS, licenseText: '   \n  ' })).toBe(false);
  });
});

describe('normalizeLicenseText', () => {
  it('trims the ends and leaves the wording alone', () => {
    expect(normalizeLicenseText('MIT\n\n  line two  \n\n\n')).toBe('MIT\n\n  line two\n');
  });

  it('always ends with exactly one newline', () => {
    expect(normalizeLicenseText('one line')).toBe('one line\n');
  });
});

describe('licenseTextBlob', () => {
  it('is plain text, not the JSON envelope a generic download would build', async () => {
    const blob = licenseTextBlob(FACTS.licenseText!);

    expect(blob.type).toBe('text/plain;charset=utf-8');
    await expect(blob.text()).resolves.toBe(FACTS.licenseText);
  });
});

describe('licensePathLabel', () => {
  it('shows the resolved path verbatim', () => {
    expect(licensePathLabel(FACTS)).toBe('C:/repo/LICENSE');
  });

  it('says the file could not be found rather than implying there is none', () => {
    expect(licensePathLabel(UNREADABLE)).toMatch(/could not read/i);
  });
});
