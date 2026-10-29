import { create } from 'zustand';
import type { SocialAnalyticsWindow, SocialPlatform } from '@lofiaistudio/shared';

/**
 * The Socials panel's view state.
 *
 * Only what genuinely crosses component boundaries is here: the search text and the platform filter
 * (the filter bar writes them, the grid reads them), and the two overlays — the account editor and
 * the composer — because several controls open each of them, so one store action beats threading a
 * callback through three parts.
 *
 * **Neither the tab nor a filter is persisted.** The tab is URL state (`?tab=queue`, so `/posts` can
 * deep-link into it), and a stale search that hides every account is a worse greeting than the full
 * list — the Storage panel's rule. The License panel makes the same call for the same reason.
 *
 * Server state (accounts, posts, the summary, the catalogue) is *not* here — that is react-query's
 * (`lib/queries/social.ts`), which refreshes itself on every write.
 */

interface SocialsAccountEditorState {
  open: boolean;
  /** The account being edited; absent means "connect a new one". */
  accountId?: string;
}

interface SocialsComposerState {
  open: boolean;
  /** The post being edited; absent means "write a new one". */
  postId?: string;
  /** A prefill for a new post — the feed's Reply flow. Never set with an `postId`. */
  draft?: SocialsComposerSeed;
}

/** What a Reply starts the composer with: the account it came from, a mention to answer, and the item. */
export interface SocialsComposerSeed {
  accountIds: string[];
  body: string;
  /** The inbound item being answered — stamped `repliedAt` once the answer is published. */
  inboundId?: string;
}

interface SocialsState {
  search: string;
  platform: SocialPlatform | 'all';
  editor: SocialsAccountEditorState;
  composer: SocialsComposerState;
  /** The Analytics lens. Deliberately neither persisted nor in the URL: it is not a destination. */
  analyticsWindow: SocialAnalyticsWindow;
  setSearch: (search: string) => void;
  setPlatform: (platform: SocialPlatform | 'all') => void;
  setAnalyticsWindow: (window: SocialAnalyticsWindow) => void;
  openEditor: (accountId?: string) => void;
  closeEditor: () => void;
  openComposer: (postId?: string) => void;
  /** Open the composer addressed to one account, with the mention already typed. */
  openReply: (seed: SocialsComposerSeed) => void;
  closeComposer: () => void;
}

export const useSocialsStore = create<SocialsState>((set) => ({
  search: '',
  platform: 'all',
  editor: { open: false },
  composer: { open: false },
  analyticsWindow: 30,

  setSearch: (search) => set({ search }),
  setPlatform: (platform) => set({ platform }),
  setAnalyticsWindow: (analyticsWindow) => set({ analyticsWindow }),
  openEditor: (accountId) => set({ editor: accountId ? { open: true, accountId } : { open: true } }),
  closeEditor: () => set({ editor: { open: false } }),
  openComposer: (postId) => set({ composer: postId ? { open: true, postId } : { open: true } }),
  // A reply is a *new* post, so it never carries a `postId` — and a stale one would make the composer
  // think it was editing the item it is answering.
  openReply: (seed) => set({ composer: { open: true, draft: seed } }),
  closeComposer: () => set({ composer: { open: false } }),
}));
