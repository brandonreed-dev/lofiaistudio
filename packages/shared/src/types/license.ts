// ============================================
// License Types
// ============================================

/**
 * What this build can prove about its own licence.
 *
 * **Reported, never stored.** The manifest and the `LICENSE` file at the repository root are
 * the source of truth, and the server is the only party that can read them — which is why
 * this travels over `GET /api/license` rather than living in a settings field (the
 * `StoragePathsInfo` precedent: the store cannot describe the directory it lives in).
 *
 * Every field that could not be read is `null` rather than a guess. A panel that renders
 * `MIT` and a version nobody read is worse than one that says it could not read them.
 *
 * There is deliberately **no** field for a licence key, an activation state, a seat count or
 * an expiry: this build has no licensing subsystem, so there is nothing to report. See
 * `docs/license.md`.
 */
export interface LicenseFacts {
  /** SPDX identifier, from the manifest's `license` field, falling back to the shared constant. */
  spdx: string;
  /** The package name, from the manifest. */
  name: string;
  /** The manifest version, or `null` when the manifest could not be read. */
  version: string | null;
  /** The copyright line the `LICENSE` file opens with, or `null` when it could not be parsed. */
  copyrightHolder: string | null;
  /** The project's repository, from the shared `PROJECT_INFO`. */
  repositoryUrl: string;
  /** The manifest's homepage, or `null`. */
  homepageUrl: string | null;
  /** Absolute path to the `LICENSE` file that was read, or `null` when none was found. */
  licensePath: string | null;
  /** The file's own text, or `null` when it could not be read. */
  licenseText: string | null;
}
