import { PROJECT_INFO, type LicenseFacts } from '@lofiaistudio/shared';
import type { LicenseKpi } from './types';

/**
 * The License panel's pure logic.
 *
 * Two rules are the reason this file exists rather than the rules living in JSX:
 *
 * 1. **A fact that could not be read is `'—'`, not a plausible value.** The server reports
 *    `null` for a manifest or `LICENSE` it could not reach, and the panel must not fill that
 *    in with a version or a copyright holder it did not read.
 * 2. **The fallback is one place.** When the read fails entirely the panel still has to say
 *    which licence it is, so `licenseFactsWithFallback` applies the shared `PROJECT_INFO` —
 *    once, for every consumer, instead of at each render site.
 */

/**
 * The facts, with the shared fallbacks applied.
 *
 * `spdx` and `repositoryUrl` are true of the project whatever is on disk, so they come from
 * `PROJECT_INFO` — that is documented as a fact, not a guess. `version`, `copyrightHolder`,
 * `licensePath` and `licenseText` are *only* knowable from the files, so they stay `null` and
 * the panel renders `'—'` with the reason.
 */
export function licenseFactsWithFallback(facts: LicenseFacts | undefined): LicenseFacts {
  if (facts) return facts;

  return {
    spdx: PROJECT_INFO.spdxLicense,
    name: PROJECT_INFO.name,
    version: null,
    copyrightHolder: null,
    repositoryUrl: PROJECT_INFO.repositoryUrl,
    homepageUrl: null,
    licensePath: null,
    licenseText: null,
  };
}

/**
 * The four figures.
 *
 * Each carries its own coverage rule as the caption, the `SettingsKpiRow` rule — a figure that
 * quietly covers less than it looks like it does is worse than no figure. `Edition` is a
 * constant because the build has exactly one edition; if a second ever ships, this is the line
 * that has to change, which is the point.
 */
export function licenseKpis(facts: LicenseFacts): LicenseKpi[] {
  return [
    {
      id: 'licence',
      label: 'Licence',
      value: facts.spdx,
      detail: 'Permissive and OSI-approved. The full text ships with the app.',
      color: '#6d4aff',
    },
    {
      id: 'edition',
      label: 'Edition',
      value: 'Community',
      detail: 'The only edition this build ships — no key, activation or seat count.',
      color: '#12a36b',
    },
    {
      id: 'build',
      label: 'Build',
      value: facts.version ?? '—',
      detail: facts.version
        ? 'Read from the manifest at the repository root.'
        : 'The manifest could not be read from this install.',
      color: '#0ea5e9',
    },
    {
      id: 'outbound',
      label: 'Outbound traffic',
      value: 'None',
      detail: 'No telemetry or analytics. Requests go only to the services you configure.',
      color: '#e08a1e',
    },
  ];
}

/** Whether there is licence text to show, copy or download. */
export function hasLicenseText(facts: LicenseFacts): boolean {
  return typeof facts.licenseText === 'string' && facts.licenseText.trim().length > 0;
}

/**
 * The text as it should be rendered and written out: trailing blank lines removed, exactly one
 * final newline. The file's own indentation and wording are untouched — this normalises the
 * ends of a document, it does not reformat one.
 */
export function normalizeLicenseText(text: string): string {
  return `${text.replace(/\s+$/, '')}\n`;
}

/**
 * The blob a download carries.
 *
 * Deliberately **not** `ui/dialog.tsx`'s `triggerDownload`, which `JSON.stringify`s its
 * content — correct for an export, and wrong here: it would wrap the licence in quotes and
 * escape every newline into `\n`.
 */
export function licenseTextBlob(text: string): Blob {
  return new Blob([normalizeLicenseText(text)], { type: 'text/plain;charset=utf-8' });
}

/**
 * Where the licence file is, in words.
 *
 * A path the server resolved is shown verbatim; `null` says the file could not be found rather
 * than implying it does not exist (a packaged install may simply not ship it).
 */
export function licensePathLabel(facts: LicenseFacts): string {
  return facts.licensePath ?? 'Not found — the server could not read a LICENSE file';
}
