import { socialPlatformDef } from '@lofiaistudio/shared';
import type { SocialAccountStatus, SocialPlatform, SocialPostStatus } from './types';
import type { SocialTone, SocialStatusMeta } from './types';

/**
 * The panel's one display table: platform → colour and label, status → word and tone.
 *
 * Kept here rather than in each part for the reason `runtimeCatalog` and
 * `calendarCatalog` exist: the card, the tile, the filter chip and the lightbox all
 * draw the same platform, and three colour tables would drift. The *labels* come from
 * the shared catalogue (the server reads the same rows), so only presentation lives
 * here.
 */

/**
 * The brand swatch per platform.
 *
 * A display concern, deliberately not in `packages/shared`: the platform table there is
 * identity that the server also reads, and the server has no opinion about colour. The
 * Integrations panel made the same call for cloud providers.
 */
export const PLATFORM_COLOURS: Record<SocialPlatform, string> = {
  bluesky: '#0085ff',
  reddit: '#ff4500',
  x: '#0f1419',
  youtube: '#ff0000',
  facebook: '#1877f2',
  instagram: '#e4405f',
  linkedin: '#0a66c2',
  tiktok: '#00f2fe',
};

/** The swatch for a platform; the accent when the union does not know it. */
export function platformColour(platform: SocialPlatform): string {
  return PLATFORM_COLOURS[platform] ?? 'var(--accent)';
}

/** The human label for a platform, falling back to the id. */
export function platformLabel(platform: SocialPlatform): string {
  return socialPlatformDef(platform)?.label ?? platform;
}

/**
 * What each connectivity state means, in the words the card uses.
 *
 * `caption` is not decoration: a card that reads "Needs re-auth" without saying what
 * happened leaves the user to guess, and the server already knows the answer
 * (`lastError`), so the card shows that first and this as the fallback.
 */
export const STATUS_META: Record<SocialAccountStatus, SocialStatusMeta> = {
  connected: { label: 'Connected', tone: 'green', caption: 'The last call to this platform succeeded.' },
  needs_reauth: {
    label: 'Needs sign-in',
    tone: 'red',
    caption: 'The saved credentials were refused. Reconnect the account.',
  },
  error: { label: 'Error', tone: 'amber', caption: 'The last call failed. The message is shown below.' },
  unchecked: { label: 'Not checked', tone: 'muted', caption: 'Nothing has called this platform yet.' },
};

/**
 * What each post state means.
 *
 * `partial` is the state this panel exists to be honest about: a fan-out that reached one network
 * and was refused by another is neither a success nor a failure, and either reading would be wrong.
 */
export const POST_STATUS_META: Record<SocialPostStatus, { label: string; tone: SocialTone; caption: string }> = {
  draft: { label: 'Draft', tone: 'muted', caption: 'Saved, not published.' },
  scheduled: { label: 'Scheduled', tone: 'blue', caption: 'The queue will publish it at the time shown.' },
  publishing: { label: 'Publishing', tone: 'amber', caption: 'Sending now.' },
  published: { label: 'Published', tone: 'green', caption: 'Every target accepted the post.' },
  partial: {
    label: 'Partial',
    tone: 'amber',
    caption: 'Some targets accepted the post and some did not. The reasons are on the row.',
  },
  failed: { label: 'Failed', tone: 'red', caption: 'No target accepted the post. The reasons are on the row.' },
};

/** The tone → class table, so a tone is never re-derived in a component. */
export const TONE_CLASS: Record<SocialTone, { text: string; bar: string }> = {
  accent: { text: 'text-[var(--accent)]', bar: 'bg-[var(--accent)]' },
  green: { text: 'text-[var(--green)]', bar: 'bg-[var(--green)]' },
  amber: { text: 'text-[var(--amber)]', bar: 'bg-[var(--amber)]' },
  red: { text: 'text-[var(--red)]', bar: 'bg-[var(--red)]' },
  blue: { text: 'text-[var(--blue)]', bar: 'bg-[var(--blue)]' },
  muted: { text: 'text-[var(--text-3)]', bar: 'bg-[var(--bg-4)]' },
};

/** The tone's CSS colour, for an inline `borderTop`/`background`. */
export const TONE_COLOUR: Record<SocialTone, string> = {
  accent: 'var(--accent)',
  green: 'var(--green)',
  amber: 'var(--amber)',
  red: 'var(--red)',
  blue: 'var(--blue)',
  muted: 'var(--text-3)',
};

/**
 * What each kind of inbound item is, in one word.
 *
 * Bluesky reports replies and mentions and has no DM endpoint an app password can reach, so a Bluesky
 * item is never a message; Reddit's inbox returns comments and private messages. The four kinds are
 * the union of what the two clients can actually deliver.
 */
export const INBOUND_KIND_META: Record<string, { label: string; tone: SocialTone; caption: string }> = {
  reply: { label: 'Reply', tone: 'accent', caption: 'Someone answered a post from this account.' },
  mention: { label: 'Mention', tone: 'blue', caption: 'This account was named in someone else’s post.' },
  comment: { label: 'Comment', tone: 'accent', caption: 'A comment on a post from this account.' },
  dm: { label: 'Message', tone: 'green', caption: 'A private message to this account.' },
};

/** The meta for an inbound kind, falling back to a neutral badge for a kind not in the table. */
export function inboundKindMeta(kind: string): { label: string; tone: SocialTone; caption: string } {
  return INBOUND_KIND_META[kind] ?? { label: kind, tone: 'muted', caption: 'The platform reported this item.' };
}

/**
 * The panel's standing statement about what it can and cannot do.
 *
 * A reader arriving from the design looks for X, Instagram, LinkedIn and TikTok. Each
 * tile explains itself in the grid, and this one line states the rule behind all of
 * them rather than leaving eight separate reasons to be inferred as bugs.
 */
export const SOCIALS_ABSENCE_NOTE =
  'Only platforms that can sign in from a loopback-only build are offered. Everything else is listed with the reason it cannot, so a tile never pretends to be a feature.';

/**
 * What the feed does *not* do, stated where the feed is.
 *
 * The one place a reader will assume something and not get it, so it is said rather than discovered.
 * Both halves are true at once now: a Bluesky answer really is a threaded reply (the item carries the
 * thread refs), and an answer on a platform that reports no thread is a new post that mentions the
 * author. Reading is a pull either way.
 */
export const SOCIALS_FEED_NOTE =
  'On Bluesky an answer is posted as a reply in the thread. On a platform that reports no thread — and for any item whose thread refs were incomplete — it becomes a new post that mentions the author instead. Reading a feed is a sync on a timer, not a push: new items appear within fifteen minutes, or immediately with Sync now.';
