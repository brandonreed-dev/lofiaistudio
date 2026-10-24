/**
 * Panel-local types for the License panel.
 *
 * These live here rather than in the helper modules so the pure helpers stay about behaviour
 * and the shared shapes have one home (`docs/panel-refactor-pattern.md`, "File layout"). The
 * facts themselves are `LicenseFacts` from `@lofiaistudio/shared`, because the server produces
 * them and both sides must agree on what a missing value looks like.
 */

import type { LicenseFacts } from '@lofiaistudio/shared';

/** The four figures at the top of the panel. */
export type LicenseKpiId = 'licence' | 'edition' | 'build' | 'outbound';

/**
 * One figure.
 *
 * There is no `ratio`: none of these has a denominator, and a bar drawn against nothing is
 * the "figure with no measurement" failure the Models and Jobs panels document.
 */
export interface LicenseKpi {
  id: LicenseKpiId;
  label: string;
  /** The figure, or `'—'` when nothing could be read. */
  value: string;
  /** What the figure is made of, or why it is missing. */
  detail: string;
  /** A data colour (a card's identity), so it is a literal hex that reads the same in both themes. */
  color: string;
}

/** A way to support the project. Every one is a page the project itself owns. */
export interface SupportChannelDef {
  id: 'patreon' | 'coffee' | 'paypal';
  label: string;
  description: string;
  href: string;
  /** The button's brand tint, over the theme's own tokens. */
  tone: string;
}

/**
 * An edition card.
 *
 * `current` is a property of the *build*, not of a purchase: this app ships one edition, and
 * there is no code path that could select another. Exactly one entry is `true`, pinned by
 * `licenseCatalog.test.ts`.
 */
export interface EditionDef {
  id: 'community' | 'commercial';
  label: string;
  tagline: string;
  /** Bullets. Every one is a fact about this build, or a description of a conversation. */
  features: readonly string[];
  current: boolean;
}

/** What the panel's hook returns: the facts, plus whether the server actually answered. */
export interface LicenseView {
  facts: LicenseFacts;
  /** False when the panel is showing the shared fallbacks because the read failed. */
  reported: boolean;
  loading: boolean;
}
