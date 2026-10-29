import { useCallback, useMemo, useRef } from 'react';
import type { SocialAnalyticsWindow } from '@lofiaistudio/shared';
import { useAppDialog } from '@/components/ui/dialog';
import { queryClient } from '@/lib/queryClient';
import { socialKeys, useSocialAnalytics } from '@/lib/queries/social';
import { useSocialsStore } from '@/stores/socialsStore';
import { filterAccounts, platformFilterOptions, socialsKpis } from './socialsHelpers';
import { filterPostRows, publishRefusal } from './socialsPanelHelpers';
import { filterInboundRows, replyDraft, unreadInbound } from './socialFeedHelpers';
import { analyticsKpis } from './socialAnalyticsHelpers';
import { SOCIALS_ABSENCE_NOTE } from './socialsCatalog';
import { useSocialDirectory } from './hooks/useSocialDirectory';
import { useSocialActions } from './hooks/useSocialActions';
import { useSocialComposer } from './hooks/useSocialComposer';
import { useSocialFeed } from './hooks/useSocialFeed';
import { useSocialsTab } from './hooks/useSocialsTab';
import { useSocialsHotkeys } from './hooks/useSocialsHotkeys';
import { SocialsHeader } from './parts/SocialsHeader';
import { SocialsFilterBar, SocialsKpiRow } from './parts/SocialsKpiRow';
import { SocialsTabs } from './parts/SocialsTabs';
import { AccountsGrid } from './parts/accounts/AccountsGrid';
import { PostQueue } from './parts/queue/PostQueue';
import { FeedTab } from './parts/feed/FeedTab';
import { FeedSyncButton } from './parts/feed/InboundCard';
import { AnalyticsTab } from './parts/analytics/AnalyticsTab';
import { SocialAccountLightbox } from './parts/lightbox/SocialAccountLightbox';
import { SocialComposerLightbox } from './parts/lightbox/SocialComposerLightbox';
import type { InboundRow, PostRow } from './types';
import type { SocialAccount } from '@lofiaistudio/shared';

/**
 * The Socials panel root.
 *
 * Deliberately thin (`docs/context/panel-refactor-pattern.md`): the reads are merged once in
 * `useSocialDirectory`, the writes live in three surfaces (`useSocialActions` for accounts,
 * `useSocialComposer` for posts, `useSocialFeed` for the feed's two), the pure derivations are
 * functions with tests, and the parts subscribe to what they need. What stays here is the wiring — the
 * tab from the URL, the filter state the store holds, the two confirmations, and the two overlays'
 * open flags.
 *
 * **The tab is the URL.** `/posts` deep-links into the queue, so `?tab=queue` has to be a real link
 * rather than store state (the Users console's contract).
 *
 * **The Analytics window is not.** It is a lens on one tab — 30, 90 or 180 days — so it lives in the
 * store: a URL would make "90 days of figures" a destination, which it is not. The payload is only
 * read while that tab is open (`useSocialAnalytics(…, enabled)`).
 *
 * **No store for the accounts or posts themselves.** They are server state (react-query), and a write
 * invalidates them, so a grid cannot show a row the server has already dropped.
 */
export function SocialsPanel() {
  const dialog = useAppDialog();
  const directory = useSocialDirectory();
  const actions = useSocialActions();
  const composer = useSocialComposer();
  const feedState = useSocialFeed();
  const [tab, setTab] = useSocialsTab();

  const search = useSocialsStore((state) => state.search);
  const platform = useSocialsStore((state) => state.platform);
  const editor = useSocialsStore((state) => state.editor);
  const composerState = useSocialsStore((state) => state.composer);
  const setSearch = useSocialsStore((state) => state.setSearch);
  const setPlatform = useSocialsStore((state) => state.setPlatform);
  const openEditor = useSocialsStore((state) => state.openEditor);
  const closeEditor = useSocialsStore((state) => state.closeEditor);
  const analyticsWindow = useSocialsStore((state) => state.analyticsWindow);
  const setAnalyticsWindow = useSocialsStore((state) => state.setAnalyticsWindow);
  const openComposer = useSocialsStore((state) => state.openComposer);
  const openReply = useSocialsStore((state) => state.openReply);
  const closeComposer = useSocialsStore((state) => state.closeComposer);

  const searchRef = useRef<HTMLInputElement>(null);

  const rows = useMemo(() => filterAccounts(directory.rows, { search, platform }), [directory.rows, search, platform]);
  const options = useMemo(() => platformFilterOptions(directory.rows), [directory.rows]);
  const kpis = useMemo(() => socialsKpis(directory), [directory]);
  const queue = useMemo(() => filterPostRows(directory.postRows, search), [directory.postRows, search]);
  const feed = useMemo(() => filterInboundRows(directory.inboundRows, search), [directory.inboundRows, search]);
  const unread = useMemo(() => unreadInbound(directory.inbound), [directory.inbound]);
  const analytics = useSocialAnalytics(analyticsWindow, tab === 'analytics');
  const analyticsFigures = useMemo(
    () => (analytics.data ? analyticsKpis(analytics.data) : undefined),
    [analytics.data],
  );

  /** Both filters clear together, so "Clear filters" cannot leave a hidden one behind. */
  const clearFilters = useCallback(() => {
    setSearch('');
    setPlatform('all');
  }, [setPlatform, setSearch]);

  const handleRemove = useCallback(
    async (account: SocialAccount) => {
      const confirmed = await dialog.confirm({
        title: `Disconnect ${account.name}?`,
        message:
          'The stored credential is deleted. Nothing already published is affected, and you can connect the account again at any time.',
        confirmLabel: 'Disconnect',
        danger: true,
      });
      if (!confirmed) return;
      await actions.remove(account);
      closeEditor();
    },
    [actions, closeEditor, dialog],
  );

  const handleDeletePost = useCallback(
    async (row: PostRow) => {
      const confirmed = await dialog.confirm({
        title: `Delete “${row.post.name}”?`,
        message:
          'Only this record is removed. A post that already went out stays on the network — deleting here cannot recall it.',
        confirmLabel: 'Delete',
        danger: true,
      });
      if (!confirmed) return;
      await composer.remove(row.post);
    },
    [composer, dialog],
  );

  /**
   * Reply, as a prefill rather than a second write path.
   *
   * The composer is the one place a post is created, so a reply is a new post addressed to the author —
   * which is why the tab says plainly that it is not threaded (`SOCIALS_FEED_NOTE`).
   */
  const handleReply = useCallback((row: InboundRow) => openReply(replyDraft(row)), [openReply]);

  useSocialsHotkeys({
    onFocusSearch: () => searchRef.current?.focus(),
    // The feed has no "new" of its own, so the shortcut opens the composer there too.
    onNewAccount: () => (tab === 'queue' || tab === 'feed' ? openComposer() : openEditor()),
    onEscape: () => {
      if (composerState.open) closeComposer();
      else closeEditor();
    },
  });

  const selected = editor.accountId ? directory.accounts.find((account) => account.id === editor.accountId) : undefined;
  const selectedPost = composerState.postId
    ? directory.posts.find((post) => post.id === composerState.postId)
    : undefined;

  return (
    <div className="mx-auto flex h-full flex-col px-7 pb-12 pt-6">
      <SocialsHeader onConnect={() => openEditor()} onCompose={() => openComposer()} busy={actions.busy} tab={tab} />

      <SocialsKpiRow kpis={tab === 'analytics' && analyticsFigures ? analyticsFigures : kpis} />

      <SocialsTabs
        tab={tab}
        onTab={setTab}
        accountCount={directory.rows.length}
        queueCount={directory.posts.length}
        feedCount={directory.inbound.length}
        unreadCount={unread}
      />

      {/*
        No filter bar on Analytics: a search box that filters nothing is a lie about what the tab does,
        and each of its three cards has its own scope sentence.
      */}
      {tab !== 'analytics' && (
        <SocialsFilterBar
          inputRef={searchRef}
          search={search}
          onSearch={setSearch}
          {...(tab === 'accounts'
            ? { platform, onPlatform: (value: 'all' | string) => setPlatform(value as typeof platform) }
            : {})}
          options={
            tab === 'accounts'
              ? options
              : tab === 'queue'
                ? [{ value: 'all', label: 'All posts', count: directory.posts.length }]
                : [{ value: 'all', label: 'All items', count: directory.inbound.length }]
          }
          total={
            tab === 'accounts'
              ? directory.rows.length
              : tab === 'queue'
                ? directory.posts.length
                : directory.inbound.length
          }
        />
      )}

      <div className="min-h-0 flex-1 overflow-y-auto">
        {directory.isLoading ? (
          <div className="py-10 text-center text-[13px] text-[var(--text-3)]">Loading…</div>
        ) : tab === 'accounts' ? (
          <AccountsGrid
            rows={rows}
            total={directory.rows.length}
            busy={actions.busy}
            {...(directory.error ? { error: directory.error } : {})}
            onRetry={() => void queryClient.invalidateQueries({ queryKey: socialKeys.accounts })}
            onClearFilters={clearFilters}
            onOpen={openEditor}
            onToggle={(account, enabled) => void actions.setEnabled(account, enabled)}
            onConnect={() => openEditor()}
          />
        ) : tab === 'queue' ? (
          <PostQueue
            rows={queue}
            total={directory.postRows.length}
            busy={composer.busy}
            {...(directory.error ? { error: directory.error } : {})}
            search={search}
            refusalFor={publishRefusal}
            onRetry={() => void queryClient.invalidateQueries({ queryKey: socialKeys.posts })}
            onClearSearch={() => setSearch('')}
            onPublish={(row) => void composer.publishExisting(row.post)}
            onEdit={openComposer}
            onDelete={(row) => void handleDeletePost(row)}
            onCompose={() => openComposer()}
          />
        ) : tab === 'feed' ? (
          <>
            <div className="mb-3 flex items-center justify-between gap-3">
              <p className="text-[12px] text-[var(--text-3)]">
                {unread === 0 ? 'Everything here has been read.' : `${unread} unread of ${directory.inbound.length}.`}
                {/* The summary's own count, so the feed and the KPI row cannot disagree about it. */}
                {typeof directory.summary?.awaitingReply === 'number' && directory.summary.awaitingReply > 0 && (
                  <span className="ml-1">{directory.summary.awaitingReply} awaiting a reply.</span>
                )}
              </p>
              <FeedSyncButton busy={feedState.busy} onClick={() => void feedState.sync()} />
            </div>
            <FeedTab
              rows={feed}
              total={directory.inbound.length}
              accounts={directory.rows.filter((row) => row.account.enabled).length}
              search={search}
              busy={feedState.busy}
              {...(feedState.error ? { error: feedState.error } : {})}
              {...(feedState.outcome ? { outcome: feedState.outcome } : {})}
              onSync={() => void feedState.sync()}
              onRetry={() => void queryClient.invalidateQueries({ queryKey: socialKeys.inbound })}
              onClearSearch={() => setSearch('')}
              onReply={handleReply}
              onToggleRead={(row) => void feedState.toggleRead(row)}
              onConnect={() => openEditor()}
            />
          </>
        ) : (
          <AnalyticsTab
            analytics={analytics.data}
            windowDays={analyticsWindow}
            isLoading={analytics.isLoading}
            {...(analytics.error instanceof Error ? { error: analytics.error.message } : {})}
            onWindow={(window: SocialAnalyticsWindow) => setAnalyticsWindow(window)}
            onRetry={() => void queryClient.invalidateQueries({ queryKey: socialKeys.analytics })}
          />
        )}

        {(tab === 'accounts' || tab === 'queue') && (
          <p className="mt-4 text-[11.5px] leading-relaxed text-[var(--text-3)]">{SOCIALS_ABSENCE_NOTE}</p>
        )}
      </div>

      {editor.open && (
        <SocialAccountLightbox
          {...(selected ? { account: selected } : {})}
          platforms={directory.platforms}
          busy={actions.busy}
          onTest={actions.test}
          onConnect={actions.connect}
          onUpdate={actions.update}
          onRemove={(account) => void handleRemove(account)}
          onAuthorizeX={actions.authorizeX}
          onCompleteX={actions.completeX}
          onClose={closeEditor}
        />
      )}

      {composerState.open && (
        <SocialComposerLightbox
          {...(selectedPost ? { post: selectedPost } : {})}
          {...(composerState.draft ? { seed: composerState.draft } : {})}
          accounts={directory.accounts}
          busy={composer.busy}
          onSave={composer.save}
          onPublish={composer.publish}
          onClose={closeComposer}
        />
      )}

      {dialog.dialog}
    </div>
  );
}
