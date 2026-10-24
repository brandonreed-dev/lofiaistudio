/**
 * Facts about the project itself that more than one surface shows.
 *
 * The repository URL used to be a literal inside the Settings panel's About section. The
 * License panel needs the same one, and a second copy is how two screens start to disagree —
 * so it lives here, and both read it (the `modelMetadata.ts` / `workflowFormat.ts` move).
 *
 * These are **not** a build-time define: nothing in this repo has one, which is why the
 * Settings About row deliberately shows no version (`docs/settings.md`). The manifest stays
 * the source of truth for `version`, and the server reports it over `GET /api/license`; the
 * values here are what the web app needs even when that read fails, plus the licence and
 * holder the panel falls back to.
 */
export const PROJECT_INFO = {
  name: 'LoFi AI Studio',
  /** SPDX identifier. The `LICENSE` file at the repository root is the full text. */
  spdxLicense: 'MIT',
  /** Who the `LICENSE` file attributes the work to — its opening line, minus the boilerplate. */
  copyrightHolder: 'Brandon Reed & LoFi AI Studio Contributors',
  repositoryUrl: 'https://github.com/brandonreed-dev/lofiaistudio',
  homepageUrl: 'https://lofiaistudio.com',
} as const;
