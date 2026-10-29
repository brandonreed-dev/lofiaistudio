import type {
  SocialAccount,
  SocialAccountStatus,
  SocialInboundItem,
  SocialPlatform,
  SocialPlatformDef,
  SocialPost,
  SocialPostStatus,
  SocialSummary,
} from '@lofiaistudio/shared';

/**
 * The Socials panel's local types.
 *
 * Three tabs, and the **URL is the source of truth** for which one is showing (`?tab=queue`), because
 * `/posts` deep-links into the queue — the Users panel's `?tab=` contract, and the reason the store
 * holds no tab.
 */
export type SocialsTab = 'accounts' | 'queue' | 'feed' | 'analytics';

/** A colour role a card or a badge is drawn in — mapped to CSS tokens in one place. */
export type SocialTone = 'accent' | 'green' | 'amber' | 'red' | 'blue' | 'muted';

/** One measured figure in the KPI row. */
export interface SocialsKpi {
  id: string;
  label: string;
  /** Already formatted: a count, a ratio (`3/8`), or `—` when nothing was measured. */
  value: string;
  /** Why the figure reads what it reads — the coverage rule, in words. */
  caption?: string;
  tone: SocialTone;
  /**
   * The share of a denominator, when the figure *has* one. Only a card with a real
   * denominator draws a bar; a total with nothing to divide by does not.
   */
  share?: number;
}

/**
 * An account as the grid, the card and the filter bar all read it.
 *
 * The platform's label and colour are resolved once, here, rather than in each part —
 * the reason `calendarCatalog` owns its colours.
 */
export interface AccountRow {
  account: SocialAccount;
  platformLabel: string;
  /** The brand swatch for the platform tile. */
  colour: string;
  statusLabel: string;
  statusTone: SocialTone;
  /** The audience figure, or `—` when this platform reports no follower count. */
  audience: string;
  /** One line naming the last attempt's outcome. */
  detail: string;
}

/** The two filter axes. Neither is persisted: a stale search hides every row. */
export interface SocialsFilters {
  search: string;
  platform: SocialPlatform | 'all';
}

/** Everything the panel derives from. */
export interface SocialDirectory {
  accounts: SocialAccount[];
  rows: AccountRow[];
  posts: SocialPost[];
  /** The queue's rows, in the panel's own order. */
  postRows: PostRow[];
  /** The inbound feed, as the feed tab renders it. */
  inbound: SocialInboundItem[];
  inboundRows: InboundRow[];
  summary: SocialSummary | undefined;
  platforms: SocialPlatformDef[];
  isLoading: boolean;
  error: string | undefined;
}

/**
 * One inbound item as the feed renders it.
 *
 * The account is resolved here rather than in the card, so an item whose account has since been
 * disconnected still names the platform it arrived on instead of rendering a bare author.
 */
export interface InboundRow {
  item: SocialInboundItem;
  /** `Bluesky · LoFi`, or the account's id when it is gone. */
  accountLabel: string;
  platformLabel: string;
  /** The kind, in words: "Reply", "Mention", "Comment", "Message". */
  kindLabel: string;
  kindTone: SocialTone;
  /** `2h ago`, from the item's own received time. */
  age: string;
}

/** Status metadata: the label, the tone and the sentence that explains it. */
export interface SocialStatusMeta {
  label: string;
  tone: SocialTone;
  caption: string;
}

export type { SocialAccount, SocialAccountStatus, SocialPlatform, SocialPlatformDef, SocialPostStatus };

/**
 * A post as the queue renders it.
 *
 * The account labels are resolved once here rather than in the card, so a target that has been
 * disconnected still shows *something* — its id — instead of disappearing from the row and making
 * the outcome list read as if it were shorter than the fan-out.
 */
export interface PostRow {
  post: SocialPost;
  statusLabel: string;
  statusTone: SocialTone;
  /** `Bluesky · Reddit`, or the ids of any account that is gone. */
  targetLabels: string[];
  /** When it went out, or when it is due. Absent for a draft. */
  timing: string;
  /** Why it is not out, when it is not. */
  detail: string;
}
