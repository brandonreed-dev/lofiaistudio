import { PROJECT_INFO } from '@lofiaistudio/shared';
import type { EditionDef, SupportChannelDef } from './types';

/**
 * The License panel's presentation tables.
 *
 * Everything the panel *claims* is here, so a claim is a row in a table that can be reviewed
 * and tested rather than a string buried in markup — and so `docs/license.md` can list what is
 * absent with the same vocabulary the panel uses.
 *
 * Colours for the KPI cards are literal hex because they are *data* colours (a card's
 * identity) that must read the same in both themes — the `jobCatalog` rule. The support
 * buttons tint over the theme's own tokens instead, because they are controls.
 */

/** Where commercial licensing enquiries go. The one address the project answers on. */
export const COMMERCIAL_CONTACT = 'brandonreed.dev@gmail.com';

/** The name a downloaded licence carries — the same name the repository's file has. */
export const LICENSE_DOWNLOAD_FILENAME = 'LICENSE';

/**
 * The ways to support the project.
 *
 * Every href is a page the project itself owns. **GitHub Sponsors is deliberately absent**:
 * there is no sponsorship page for this repository to point at, and a button that led nowhere
 * (or to somebody else's sponsors page) would be worse than no button. See `docs/license.md`.
 */
export const SUPPORT_CHANNELS: readonly SupportChannelDef[] = [
  {
    id: 'patreon',
    label: 'Patreon',
    description: 'Recurring support for ongoing development.',
    href: 'https://www.patreon.com/cw/BrandonReed_Dev',
    tone: 'border-[rgba(239,68,68,0.35)] bg-[rgba(239,68,68,0.12)] text-[var(--red)] hover:bg-[rgba(239,68,68,0.2)]',
  },
  {
    id: 'coffee',
    label: 'Buy me a coffee',
    description: 'A one-off thank-you.',
    href: 'https://buymeacoffee.com/brandonreeg',
    tone: 'border-[rgba(245,158,11,0.35)] bg-[rgba(245,158,11,0.12)] text-[var(--amber)] hover:bg-[rgba(245,158,11,0.2)]',
  },
  {
    id: 'paypal',
    label: 'PayPal',
    description: 'One-off support, no account needed here.',
    href: 'https://www.paypal.me/brandonreeddev',
    tone: 'border-[rgba(59,130,246,0.35)] bg-[rgba(59,130,246,0.12)] text-[var(--blue)] hover:bg-[rgba(59,130,246,0.2)]',
  },
];

/**
 * The two editions.
 *
 * The mock offers three (Community / Pro $19 / Enterprise Custom) and a key to activate. This
 * build ships **one** edition, and there is no licensing subsystem behind a second — so the
 * Pro card is absent, and the commercial card describes a conversation rather than a purchase.
 * The bullets are facts about this build, not marketing: in particular the vector feature is
 * one local SQLite index, **not** the mock's "ChromaDB, Qdrant & SQLite".
 *
 * Named constants rather than a `find()` over the array, so a component never has to assert
 * that the entry it wants exists.
 */
export const COMMUNITY_EDITION: EditionDef = {
  id: 'community',
  label: 'Community edition',
  tagline: 'MIT, for everyone — this is the build you are running.',
  features: [
    'Full source under the MIT licence, with nothing gated behind a key',
    'Every local runtime, model and generator panel, with nothing metered',
    'One local vector index on SQLite — no external database to install',
    'No telemetry, and no account required to use it',
  ],
  current: true,
};

export const COMMERCIAL_EDITION: EditionDef = {
  id: 'commercial',
  label: 'Commercial & enterprise',
  tagline: 'For a deployment the MIT licence does not cover on its own.',
  features: [
    'A commercial arrangement, agreed by email',
    'Deployment review, and support terms to suit your organisation',
    'Nothing to activate: an arrangement changes the paperwork, not the build',
  ],
  current: false,
};

/** Both editions, in card order. Exactly one is `current`, pinned by the catalogue test. */
export const LICENSE_EDITIONS: readonly EditionDef[] = [COMMUNITY_EDITION, COMMERCIAL_EDITION];

/**
 * What this panel deliberately does not offer.
 *
 * The mock draws a licence-key field, a `.lic` file upload and a plan switcher. None of them
 * has anything behind it — there is no key format, no verifier and no second edition — so they
 * are absent, and the panel says so in one line rather than leaving a reader to wonder. The
 * long form of each reason is in `docs/license.md`.
 */
export const NOT_IMPLEMENTED_NOTE =
  'This build has no licence key, activation step or expiry — MIT needs none. Edition, seat and feature limits are not enforced anywhere in the code.';

/** Where the third-party attributions live. Part of the same file, so there is no second source. */
export const ATTRIBUTION_NOTE =
  'Third-party components and their licences are listed under the NOTICE heading of the same LICENSE file.';

/**
 * The repository link, from the one shared table.
 *
 * It used to be a literal in the Settings panel's About section; the License panel needs the
 * same URL, and a second copy is how two screens start to disagree (`PROJECT_INFO`).
 */
export const REPOSITORY_URL = PROJECT_INFO.repositoryUrl;
