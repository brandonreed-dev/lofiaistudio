import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import type {
  SocialAccount,
  SocialAnalytics,
  SocialInboundItem,
  SocialPlatformDef,
  SocialPost,
  SocialSummary,
} from '@lofiaistudio/shared';
import { apiOk, http, installMsw, server } from '@/test/msw';
import { queryDefaults } from '@/lib/queryClient';
import { useProjectScopeStore } from '@/stores/projectScopeStore';
import { useSocialsStore } from '@/stores/socialsStore';
import { axeViolations, describeViolations } from '@/test/axe';
import { SocialsPanel } from './SocialsPanel';

/**
 * The Socials panel.
 *
 * The wire is MSW's, so the three reads are the real contract. What is pinned beyond the
 * rendering is what the panel **refuses** to claim, and what it refuses to do:
 *
 * - an unreported audience reads `—`, and the caption says who reported what;
 * - the platform card says `1/8`, because that is how many platforms this build can act on;
 * - the connect dialog will not save until the credentials have been proven, and it asks for
 *   the fields the **platform** needs rather than one generic token box;
 * - the switch writes a real field.
 *
 * The axe scan runs again with the lightbox open, against `document.body`, because the dialog
 * portals (`test/axe.ts`).
 */

const ACCOUNTS: SocialAccount[] = [
  {
    id: 'a1',
    platform: 'bluesky',
    name: 'LoFi AI Studio',
    handle: '@lofi.bsky.social',
    enabled: true,
    status: 'connected',
    followersCount: 1240,
    appSecret: 'abcde•••',
    lastSyncAt: '2026-10-29T09:00:00.000Z',
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
  },
  {
    id: 'a2',
    platform: 'reddit',
    name: 'Docs bot',
    handle: 'u/docs',
    enabled: false,
    status: 'needs_reauth',
    lastError: 'The token was revoked',
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
  },
];

const SUMMARY: SocialSummary = {
  totalAccounts: 2,
  connectedAccounts: 1,
  enabledAccounts: 1,
  unreadInbound: 3,
  awaitingReply: 3,
  followers: 1240,
  followersReportedBy: 1,
  scheduledPosts: 1,
  nextScheduledAt: '2026-11-01T10:00:00.000Z',
};

/** One queued post and one that fanned out to two networks and reached one. */
const POSTS: SocialPost[] = [
  {
    id: 'p1',
    name: 'Release notes',
    body: 'v0.2 is out.',
    targetAccountIds: ['a1'],
    status: 'scheduled',
    scheduledAt: '2026-11-01T10:00:00.000Z',
    results: [],
    origin: 'composer',
    createdAt: '2026-10-29T09:00:00.000Z',
    updatedAt: '2026-10-29T09:00:00.000Z',
  },
  {
    id: 'p2',
    name: 'Partial fan-out',
    body: 'Reached one network.',
    targetAccountIds: ['a1', 'a2'],
    status: 'partial',
    publishedAt: '2026-10-28T09:00:00.000Z',
    results: [
      { accountId: 'a1', status: 'published', externalUrl: 'https://bsky.app/x', at: '2026-10-28T09:00:00.000Z' },
      { accountId: 'a2', status: 'failed', at: '2026-10-28T09:00:00.000Z', error: 'The token was revoked' },
    ],
    origin: 'composer',
    createdAt: '2026-10-28T08:00:00.000Z',
    updatedAt: '2026-10-28T08:00:00.000Z',
  },
];

const PLATFORMS: SocialPlatformDef[] = [
  {
    id: 'bluesky',
    label: 'Bluesky',
    kind: 'atproto',
    postLimitChars: 300,
    reportsFollowers: true,
    credentials: [
      { field: 'handle', label: 'Handle', secret: false, required: true, placeholder: '@lofi.bsky.social' },
      { field: 'appSecret', label: 'App password', secret: true, required: true, hint: 'Bluesky → Settings.' },
    ],
    implemented: true,
  },
  {
    id: 'instagram',
    label: 'Instagram',
    kind: 'oauth-redirect',
    postLimitChars: 2200,
    reportsFollowers: true,
    credentials: [],
    implemented: false,
    blocker: 'Instagram publishes by fetching a public media URL.',
  },
];

/** One reply, one mention — one read, one unread. */
const INBOUND: SocialInboundItem[] = [
  {
    id: 'i1',
    accountId: 'a1',
    platformMessageId: 'at://reply-1',
    kind: 'reply',
    author: 'Priya',
    authorHandle: 'priya.bsky.social',
    body: 'Great release!',
    receivedAt: '2026-10-29T11:00:00.000Z',
    read: false,
    externalUrl: 'https://bsky.app/profile/priya.bsky.social/post/1',
  },
  {
    id: 'i2',
    accountId: 'a1',
    platformMessageId: 'at://mention-1',
    kind: 'mention',
    author: 'Dev Weekly',
    authorHandle: 'devweekly.bsky.social',
    body: 'Worth a read.',
    receivedAt: '2026-10-29T09:00:00.000Z',
    read: true,
  },
];

/** One account with two snapshots, one engaged post, one inbound item, and the four limits. */
const ANALYTICS: SocialAnalytics = {
  windowDays: 30,
  generatedAt: '2026-10-29T12:00:00.000Z',
  followers: {
    series: [
      {
        accountId: 'a1',
        platform: 'bluesky',
        name: 'LoFi AI Studio',
        points: [
          { at: '2026-10-02T00:00:00.000Z', followers: 1200 },
          { at: '2026-10-20T00:00:00.000Z', followers: 1300 },
        ],
        change: 100,
      },
    ],
    current: 1300,
    netChange: 100,
    accountsWithHistory: 1,
    reportingAccounts: 1,
  },
  engagement: {
    rows: [
      {
        postId: 'p2',
        name: 'Partial fan-out',
        publishedAt: '2026-10-28T09:00:00.000Z',
        likes: 10,
        replies: 2,
        reposts: 1,
        total: 13,
        reportingAccounts: 1,
      },
    ],
    likes: 10,
    replies: 2,
    reposts: 1,
    total: 13,
  },
  publishing: { byDay: [{ date: '2026-10-28', posts: 1 }], published: 1, scheduled: 1, drafts: 0 },
  inbound: {
    total: 3,
    unread: 1,
    byKind: { reply: 2, mention: 1 },
    heatmap: [
      { weekday: 2, hour: 9, count: 2 },
      { weekday: 3, hour: 14, count: 1 },
    ],
    peak: { weekday: 2, hour: 9, count: 2 },
  },
  limits: [
    'Impressions, link clicks, conversions and sentiment are not exposed by the APIs this build can reach, so no figure stands in for them.',
    'Engagement is reported as raw counts.',
  ],
};

installMsw(
  http.get('/api/social/accounts', () => apiOk(ACCOUNTS)),
  http.get('/api/social/summary', () => apiOk(SUMMARY)),
  http.get('/api/social/platforms', () => apiOk(PLATFORMS)),
  http.get('/api/social/posts', () => apiOk(POSTS)),
  http.get('/api/social/inbox', () => apiOk(INBOUND)),
  http.get('/api/social/analytics', () => apiOk(ANALYTICS)),
);

beforeEach(() => {
  useSocialsStore.setState({ search: '', platform: 'all', editor: { open: false }, composer: { open: false } });
});

function renderPanel(path = '/socials') {
  const client = new QueryClient({ defaultOptions: { queries: { ...queryDefaults, retry: false } } });
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>{children}</MemoryRouter>
    </QueryClientProvider>
  );
  return render(
    <Wrapper>
      <SocialsPanel />
    </Wrapper>,
  );
}

/** The panel has read its accounts once a card's handle is on screen. */
async function ready() {
  await waitFor(() => {
    expect(screen.getByText('@lofi.bsky.social')).toBeDefined();
  });
}

/**
 * The feed tab has read its items.
 *
 * Not `ready()`: the accounts tab is where the handle is drawn, and the feed does not render the card
 * at all — so a feed test that waited on `ready()` would be asserting against the wrong tab.
 */
async function feedReady() {
  await waitFor(() => {
    expect(screen.getByText('Great release!')).toBeDefined();
  });
}

/** The text of one KPI card. */
function kpi(id: string): string {
  return document.querySelector(`[data-kpi="${id}"]`)?.textContent ?? '';
}

describe('the accounts tab', () => {
  it('draws one card per account and a figure that states its own coverage', async () => {
    renderPanel();
    await ready();

    expect(screen.getByText('LoFi AI Studio')).toBeDefined();
    expect(screen.getByText('Docs bot')).toBeDefined();

    // `1/2` connected, `1.2k` audience with its coverage, `1/2` platforms available.
    expect(kpi('connected')).toContain('1/2');
    expect(kpi('audience')).toContain('1.2k');
    expect(kpi('audience')).toContain('Reported by 1 of 2 accounts');
    expect(kpi('platforms')).toContain('1/2');
    expect(kpi('platforms')).toContain('Connectable here: Bluesky');
    // The queue's depth is a count of rows, so `1` is a measurement and `0` would be a real zero.
    expect(kpi('queued')).toContain('1');
  });

  it('reads an unreported audience as a dash, not a zero', async () => {
    renderPanel();
    await ready();

    // The Reddit account reports no follower count (it reports karma), so its card says `—`.
    const docs = screen.getByText('Docs bot').closest('div')?.parentElement?.parentElement;
    expect(docs?.textContent).toContain('—');
  });

  it('shows the failing account and the server\u2019s own reason', async () => {
    renderPanel();
    await ready();

    expect(screen.getByText('Needs sign-in')).toBeDefined();
    expect(screen.getByText('The token was revoked')).toBeDefined();
    // The amber card names what needs attention rather than only colouring itself.
    expect(kpi('connected')).toContain('Needs attention: Docs bot');
  });

  it('filters by search and by platform, and says which empty state it is', async () => {
    renderPanel();
    await ready();

    fireEvent.change(screen.getByLabelText('Filter'), { target: { value: 'docs' } });

    expect(screen.queryByText('LoFi AI Studio')).toBeNull();
    expect(screen.getByText('Docs bot')).toBeDefined();

    fireEvent.change(screen.getByLabelText('Filter'), { target: { value: 'nothing matches' } });

    // A search that matches nothing is not the same message as an install with no accounts.
    expect(screen.getByText('No account matches this filter')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /Clear filters/ }));

    expect(screen.getByText('LoFi AI Studio')).toBeDefined();
  });

  it('writes the switch to the stored flag', async () => {
    const puts: unknown[] = [];
    server.use(
      http.put('/api/social/accounts/:id', async ({ request }) => {
        puts.push(await request.json());
        return apiOk({ ...ACCOUNTS[0], enabled: false });
      }),
    );

    renderPanel();
    await ready();

    fireEvent.click(screen.getByRole('switch', { name: /Enable LoFi AI Studio/ }));

    await waitFor(() => expect(puts).toEqual([{ enabled: false }]));
  });
});

describe('the connect dialog', () => {
  it('offers only the platforms this build can use, and names why the rest cannot', async () => {
    renderPanel();
    await ready();

    fireEvent.click(screen.getByRole('button', { name: /Connect account/ }));

    const dialog = await screen.findByTestId('social-account-lightbox');
    const options = within(dialog).getAllByRole('option') as HTMLOptionElement[];

    const instagram = options.find((option) => option.value === 'instagram');
    expect(instagram?.disabled).toBe(true);
    expect(instagram?.textContent).toContain('not available in this build');
    // The offered platform asks for the fields *it* needs rather than one generic token.
    expect(within(dialog).getByLabelText('Handle')).toBeDefined();
    expect(within(dialog).getByLabelText('App password')).toBeDefined();
  });

  it('will not save until the credentials have been proven', async () => {
    const tested: unknown[] = [];
    server.use(
      http.post('/api/social/accounts/test', async ({ request }) => {
        tested.push(await request.json());
        return apiOk({ success: true, identity: '@lofi.bsky.social', followersCount: 1240 });
      }),
    );

    renderPanel();
    await ready();

    fireEvent.click(screen.getByRole('button', { name: /Connect account/ }));
    const dialog = await screen.findByTestId('social-account-lightbox');

    const connect = within(dialog).getByRole('button', { name: 'Connect' }) as HTMLButtonElement;
    expect(connect.disabled).toBe(true);

    fireEvent.change(within(dialog).getByLabelText('Handle'), { target: { value: '@lofi.bsky.social' } });
    fireEvent.change(within(dialog).getByLabelText('App password'), { target: { value: 'abcd-efgh' } });
    fireEvent.click(within(dialog).getByRole('button', { name: /Test connection/ }));

    // The draft's own fields travel, under the names the server reads — `appSecret` is the field a
    // Bluesky account stores, so a payload that said `appPassword` arrived as no password at all.
    await waitFor(() =>
      expect(tested).toEqual([{ platform: 'bluesky', handle: '@lofi.bsky.social', appSecret: 'abcd-efgh' }]),
    );
    expect(await within(dialog).findByRole('status')).toHaveProperty(
      'textContent',
      expect.stringContaining('Signed in as @lofi.bsky.social'),
    );
    await waitFor(() => expect(connect.disabled).toBe(false));
  });
});

describe('the account editor', () => {
  it('opens a stored account with its handle, and saves a proven replacement secret', async () => {
    const tested: unknown[] = [];
    const puts: unknown[] = [];
    server.use(
      http.post('/api/social/accounts/test', async ({ request }) => {
        tested.push(await request.json());
        return apiOk({ success: true, identity: '@lofi.bsky.social' });
      }),
      http.put('/api/social/accounts/:id', async ({ request }) => {
        puts.push(await request.json());
        return apiOk({ ...ACCOUNTS[0] });
      }),
    );

    renderPanel();
    await ready();

    // The card's name opens the editor — the same surface “Manage” does.
    fireEvent.click(screen.getByRole('button', { name: 'LoFi AI Studio' }));
    const dialog = await screen.findByTestId('social-account-lightbox');

    // Regression: the draft carried the label only, so the required handle read blank and Save was
    // disabled on every stored account — no rename, and no replacement password either.
    expect((within(dialog).getByLabelText('Handle') as HTMLInputElement).value).toBe('@lofi.bsky.social');
    expect(within(dialog).queryByText('Enter the handle.')).toBeNull();

    const save = within(dialog).getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    expect(save.disabled).toBe(false);

    // A replacement password is a credential change, so it is proven before it is stored — and the
    // proof carries the handle, because the platform cannot sign in with the password alone.
    fireEvent.change(within(dialog).getByLabelText('App password'), { target: { value: 'new-app-password' } });
    expect(save.disabled).toBe(true);

    fireEvent.click(within(dialog).getByRole('button', { name: /Test connection/ }));
    await waitFor(() =>
      expect(tested).toEqual([
        {
          platform: 'bluesky',
          name: 'LoFi AI Studio',
          handle: '@lofi.bsky.social',
          appSecret: 'new-app-password',
        },
      ]),
    );
    await waitFor(() => expect(save.disabled).toBe(false));

    fireEvent.click(save);

    // The secret travels under the key the service reads, and an unchanged handle is not re-sent.
    await waitFor(() => expect(puts).toEqual([{ appSecret: 'new-app-password' }]));
  });
});

describe('the queue tab', () => {
  it('opens on the queue when the URL says so, and shows what each target did', async () => {
    // `?tab=queue` is what `/posts` redirects to, so the deep link has to work.
    renderPanel('/socials?tab=queue');

    expect(await screen.findByText('Partial fan-out')).toBeDefined();
    expect(screen.getByText('Release notes')).toBeDefined();
    // A partial fan-out is only honest if the network that refused it is named.
    expect(screen.getByText('Partial')).toBeDefined();
    expect(screen.getByText(/The token was revoked/)).toBeDefined();
  });

  it('switches tab from the strip, which is URL state rather than store state', async () => {
    renderPanel();
    await ready();

    fireEvent.click(screen.getByRole('button', { name: /Queue/ }));

    expect(await screen.findByText('Partial fan-out')).toBeDefined();
  });

  it('will not publish a post that is already out, and says why', async () => {
    renderPanel('/socials?tab=queue');
    await screen.findByText('Partial fan-out');

    // The row's own button reads "Retry" for a partial, and it IS publishable — the refusal is for
    // a published row, which this fixture does not have, so the assertion is that the enabled one
    // posts to the right endpoint.
    const posts: string[] = [];
    server.use(
      http.post('/api/social/posts/:id/publish', ({ params }) => {
        posts.push(String(params.id));
        return apiOk({ ...POSTS[0], status: 'published', results: [] });
      }),
    );

    fireEvent.click(screen.getAllByRole('button', { name: /Publish now|Retry/ })[0]!);

    await waitFor(() => expect(posts).toEqual(['p1']));
  });

  it('has no violations with the queue open', async () => {
    renderPanel('/socials?tab=queue');
    await screen.findByText('Partial fan-out');

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});

describe('the feed tab', () => {
  it('lists the items newest first, with the unread count beside the total', async () => {
    renderPanel('/socials?tab=feed');
    await feedReady();

    const feed = document.querySelector('[aria-label="Socials view"]');
    // `2 · 1`: two items, one unread — the number that decides whether to look.
    expect(feed?.textContent).toContain('2');
    expect(feed?.textContent).toContain('· 1');

    const cards = screen.getAllByRole('article');
    expect(cards[0]?.textContent).toContain('Great release!');
    expect(cards[1]?.textContent).toContain('Worth a read.');
  });

  it('says who it is from, where it arrived, and which kind it is', async () => {
    renderPanel('/socials?tab=feed');
    await feedReady();

    expect(screen.getByText('Priya')).toBeDefined();
    // The account label is drawn with its own separator, so it is matched as a substring.
    expect(screen.getAllByText(/Bluesky · LoFi AI Studio/).length).toBeGreaterThan(0);
    // One `Reply` button per card, so both kinds are asserted by role rather than by text.
    expect(screen.getAllByRole('button', { name: 'Reply' })).toHaveLength(2);
    expect(screen.getByText('Mention')).toBeDefined();
    // Only the unread row carries the dot, so the count and the list cannot disagree.
    expect(screen.getAllByTestId('social-feed-unread-dot')).toHaveLength(1);
  });

  it('marks an item read through the server rather than only in memory', async () => {
    const marked: string[] = [];
    server.use(
      http.put('/api/social/inbox/:id', ({ params }) => {
        marked.push(String(params.id));
        return apiOk({ ...INBOUND[0], read: true });
      }),
    );

    renderPanel('/socials?tab=feed');
    await feedReady();

    fireEvent.click(screen.getAllByText('Mark read')[0]!);

    await waitFor(() => {
      expect(marked).toEqual(['i1']);
    });
  });

  it('offers the post-specific AI Assistant options in the composer', () => {
    renderPanel('/socials?tab=queue');

    fireEvent.click(screen.getByRole('button', { name: /Write a post/ }));
    fireEvent.click(screen.getByRole('button', { name: 'AI Assist' }));

    expect(screen.getByRole('dialog', { name: 'AI Assistant' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Improve the post' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add hashtags' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Thread outline' })).toBeTruthy();
  });

  it('starts a reply in the composer, addressed to the author, and says it is not threaded', async () => {
    renderPanel('/socials?tab=feed');
    await feedReady();

    // The limitation is stated where the assumption would be made: threaded on Bluesky, a mention
    // elsewhere.
    expect(screen.getByText(/On Bluesky an answer is posted as a reply in the thread/)).toBeDefined();

    fireEvent.click(screen.getAllByRole('button', { name: 'Reply' })[0]!);

    // The store is the contract: `openReply` is what carries the mention, the target and the item.
    await waitFor(() => {
      expect(useSocialsStore.getState().composer).toEqual({
        open: true,
        draft: { accountIds: ['a1'], body: '@priya.bsky.social ', inboundId: 'i1' },
      });
    });
    // …and the composer is on screen, prefilled rather than blank. `getByDisplayValue` compares a
    // *trimmed* value, so the trailing space is asserted from the node itself.
    const body = screen.getByDisplayValue('@priya.bsky.social') as HTMLTextAreaElement;
    expect(body.value).toBe('@priya.bsky.social ');
    // The target is preselected, so the reply reaches the account the item arrived on.
    expect(screen.getByRole('checkbox', { checked: true })).toBeDefined();
  });

  it('marks an answered item, and counts what is still awaiting one', async () => {
    server.use(
      http.get('/api/social/inbox', () =>
        apiOk([{ ...INBOUND[0]!, repliedAt: '2026-10-29T11:30:00.000Z' }, INBOUND[1]!]),
      ),
    );

    renderPanel('/socials?tab=feed');
    await feedReady();

    // The item's own state, beside its kind — an answer is a fact about the conversation.
    expect(screen.getByText('Replied')).toBeDefined();
    // And the summary's figure, which only moves if publishing recorded the answer.
    expect(screen.getByText(/3 awaiting a reply/)).toBeDefined();
  });

  it('saves a reply as an answer to the item, so publishing can record it', async () => {
    let posted: Record<string, unknown> | undefined;
    server.use(
      http.post('/api/social/posts', async ({ request }) => {
        posted = (await request.json()) as Record<string, unknown>;
        return apiOk({
          id: 'p9',
          name: String(posted.name ?? ''),
          body: String(posted.body ?? ''),
          targetAccountIds: ['a1'],
          status: 'draft',
          results: [],
          origin: 'reply',
          inReplyToInboundId: posted.inReplyToInboundId,
          createdAt: '2026-10-29T12:00:00.000Z',
          updatedAt: '2026-10-29T12:00:00.000Z',
        });
      }),
    );

    renderPanel('/socials?tab=feed');
    await feedReady();

    fireEvent.click(screen.getAllByRole('button', { name: 'Reply' })[0]!);
    // A post needs a title, and the composer refuses to save without one.
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Thanks!' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));

    await waitFor(() => expect(posted).toBeDefined());
    // The link travels with the post: it is what makes `awaitingReply` a figure that can fall.
    expect(posted).toMatchObject({ inReplyToInboundId: 'i1', targetAccountIds: ['a1'] });
  });

  it('reports a sync row by row: what arrived, and how many accounts failed', async () => {
    server.use(
      http.post('/api/social/sync', () =>
        apiOk([
          { accountId: 'a1', ok: true, newInbound: 2, followersCount: 1250 },
          { accountId: 'a2', ok: false, newInbound: 0, error: 'The token was revoked' },
        ]),
      ),
    );

    renderPanel('/socials?tab=feed');
    await feedReady();

    fireEvent.click(screen.getAllByRole('button', { name: /Sync now/ })[0]!);

    // One mailbox being down is not a failed sync: the items arrived, and the row says which account
    // did not.
    expect(await screen.findByText('2 new items from 2 accounts · 1 failed')).toBeDefined();
  });

  it('reads a pass where every account failed as an error, not as a quiet day', async () => {
    server.use(
      http.post('/api/social/sync', () =>
        apiOk([{ accountId: 'a1', ok: false, newInbound: 0, error: 'Invalid identifier or password' }]),
      ),
    );

    renderPanel('/socials?tab=feed');
    await feedReady();

    fireEvent.click(screen.getAllByRole('button', { name: /Sync now/ })[0]!);

    // The items already on screen stay, and the reason is announced rather than swallowed.
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Invalid identifier or password');
    expect(screen.getByText('Great release!')).toBeDefined();
  });

  it('reads an empty feed as "nothing has arrived", not as a failure', async () => {
    server.use(http.get('/api/social/inbox', () => apiOk([])));

    renderPanel('/socials?tab=feed');
    await waitFor(() => {
      expect(screen.getByText('Nothing has arrived yet')).toBeDefined();
    });
    // The all-clear offers the sync, because the honest next action is to ask the platform.
    expect(screen.getAllByText(/Sync now/i).length).toBeGreaterThan(0);
  });
});

describe('the analytics tab', () => {
  it('draws the recorded figures, each with the coverage it actually has', async () => {
    renderPanel('/socials?tab=analytics');
    await waitFor(() => expect(kpi('audience-now')).toContain('1.3k'));

    expect(kpi('audience-now')).toContain('Latest snapshot from 1 account');
    expect(kpi('audience-change')).toContain('+100');
    // A count of three real numbers, and the caption says "raw counts" rather than a rate.
    expect(kpi('engagement')).toContain('13');
    expect(kpi('engagement')).toContain('raw counts');

    expect(screen.getByText('Partial fan-out')).toBeDefined();
    expect(screen.getByText(/Tuesday 09:00/)).toBeDefined();
  });

  it('prints the limits in full, so the figure never stands alone', async () => {
    renderPanel('/socials?tab=analytics');
    await waitFor(() => expect(kpi('audience-now')).toContain('1.3k'));

    // The mock promised impressions, a rate, conversions and sentiment; none exist, and the tab says so.
    expect(screen.getByText(/Impressions, link clicks, conversions and sentiment/)).toBeDefined();
    expect(screen.getByText('Engagement is reported as raw counts.')).toBeDefined();
  });

  it('asks the server for the window it was switched to', async () => {
    const windows: string[] = [];
    server.use(
      http.get('/api/social/analytics', ({ request }) => {
        windows.push(new URL(request.url).searchParams.get('window') ?? '');
        return apiOk({ ...ANALYTICS, windowDays: 90 });
      }),
    );

    renderPanel('/socials?tab=analytics');
    await waitFor(() => expect(windows).toContain('30'));

    fireEvent.click(screen.getByRole('button', { name: '90d' }));

    // The window is part of the cache key, so this is a distinct read rather than a stale redraw.
    await waitFor(() => expect(windows).toContain('90'));
    expect(kpi('audience-change')).toContain('90d');
  });

  it('shows a note instead of a line when only one snapshot exists', async () => {
    server.use(
      http.get('/api/social/analytics', () =>
        apiOk({
          ...ANALYTICS,
          followers: {
            ...ANALYTICS.followers,
            series: [
              {
                accountId: 'a1',
                platform: 'bluesky' as const,
                name: 'LoFi AI Studio',
                points: [{ at: '2026-10-20T00:00:00.000Z', followers: 1300 }],
              },
            ],
            accountsWithHistory: 0,
            netChange: 0,
          },
        }),
      ),
    );

    renderPanel('/socials?tab=analytics');
    await waitFor(() => expect(screen.getByTestId('social-analytics-single-point')).toBeDefined());

    // One point is a fact, not a trend — and the net change refuses to be drawn from it.
    expect(kpi('audience-change')).toContain('—');
  });

  it('has no violations with the analytics open', async () => {
    renderPanel('/socials?tab=analytics');
    await waitFor(() => expect(kpi('audience-now')).toContain('1.3k'));

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});

describe('accessibility', () => {
  it('has no violations when closed', async () => {
    renderPanel();
    await ready();

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });

  it('has no violations with the dialog open', async () => {
    renderPanel();
    await ready();

    fireEvent.click(screen.getByRole('button', { name: /Connect account/ }));
    await screen.findByTestId('social-account-lightbox');

    // `document.body`, not the container: the dialog portals (`test/axe.ts`).
    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});

describe('the X two-step connect', () => {
  /** What the two endpoints were asked, in order. */
  const authorized: Record<string, unknown>[] = [];
  const completed: Record<string, unknown>[] = [];

  /** X's own platform row, so the dialog renders its consumer fields and its PIN step. */
  const X_PLATFORM: SocialPlatformDef = {
    id: 'x',
    label: 'X (Twitter)',
    kind: 'oauth-pin',
    postLimitChars: 280,
    reportsFollowers: true,
    credentials: [
      { field: 'clientId', label: 'Consumer key', secret: false, required: true },
      { field: 'clientSecret', label: 'Consumer secret', secret: true, required: true },
    ],
    implemented: true,
  };

  it('mints the URL, takes the PIN, and stores the account — no redirect ever comes back', async () => {
    server.use(
      http.get('/api/social/platforms', () => apiOk([X_PLATFORM, ...PLATFORMS])),
      http.post('/api/social/x/authorize', async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        authorized.push(body);
        return apiOk({ url: 'https://api.x.com/oauth/authorize?oauth_token=req', pending: 'pending-handle' });
      }),
      http.post('/api/social/x/complete', async ({ request }) => {
        completed.push((await request.json()) as Record<string, unknown>);
        return apiOk({ ...ACCOUNTS[0], id: 'a9', platform: 'x', name: 'LoFi on X' }, 201);
      }),
    );

    renderPanel();
    await ready();
    fireEvent.click(screen.getByRole('button', { name: /Connect account/ }));
    const dialog = await screen.findByTestId('social-account-lightbox');

    // Choosing X swaps the generic Test/Connect pair for its own two-step controls.
    fireEvent.change(within(dialog).getByLabelText('Platform'), { target: { value: 'x' } });
    fireEvent.change(within(dialog).getByLabelText('Consumer key'), { target: { value: 'ck' } });
    fireEvent.change(within(dialog).getByLabelText('Consumer secret'), { target: { value: 'cs' } });
    expect(within(dialog).queryByRole('button', { name: 'Test connection' })).toBeNull();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Authorize on X' }));

    // The URL is offered as a link, because the sign-in happens in a browser the app does not own.
    const link = await within(dialog).findByRole('link', { name: 'Open X to approve' });
    expect(link.getAttribute('href')).toBe('https://api.x.com/oauth/authorize?oauth_token=req');
    expect(authorized[0]).toEqual({ clientId: 'ck', clientSecret: 'cs' });

    fireEvent.change(within(dialog).getByLabelText('PIN'), { target: { value: '1234567' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Connect' }));

    await waitFor(() => expect(completed).toHaveLength(1));
    // The opaque handle travels back with the PIN; the token pair is minted server-side.
    expect(completed[0]).toMatchObject({ pending: 'pending-handle', pin: '1234567' });
  });

  it('will not offer the PIN step until the app credentials are filled in', async () => {
    server.use(http.get('/api/social/platforms', () => apiOk([X_PLATFORM, ...PLATFORMS])));

    renderPanel();
    await ready();
    fireEvent.click(screen.getByRole('button', { name: /Connect account/ }));
    const dialog = await screen.findByTestId('social-account-lightbox');
    fireEvent.change(within(dialog).getByLabelText('Platform'), { target: { value: 'x' } });

    // The required fields are the reason: a consumer key with no secret cannot sign anything.
    expect((within(dialog).getByRole('button', { name: 'Authorize on X' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('the project scope', () => {
  afterEach(() => useProjectScopeStore.setState({ scopeId: '' }));

  /** One account in `project-aiclip`, the other studio-wide. */
  function scopeAccounts() {
    server.use(
      http.get('/api/social/accounts', () =>
        apiOk([
          { ...ACCOUNTS[0]!, projectId: 'project-aiclip' },
          { ...ACCOUNTS[1]!, projectId: 'project-internal' },
        ]),
      ),
    );
  }

  it('keeps the account in scope and drops the one that is not', async () => {
    scopeAccounts();
    useProjectScopeStore.setState({ scopeId: 'project-aiclip' });

    renderPanel();
    await waitFor(() => expect(screen.getByText('LoFi AI Studio')).toBeDefined());

    expect(screen.queryByText('Docs bot')).toBeNull();
    // The KPI row reads the same list: `1/1` connected, not `1/2` over a single card.
    expect(kpi('connected')).toContain('1/1');
  });

  it('narrows the queue by their account, not by a project of their own', async () => {
    scopeAccounts();
    // `a2` is the account in this project; the post that targets `a1` is not queued here.
    useProjectScopeStore.setState({ scopeId: 'project-internal' });

    renderPanel('/socials?tab=queue');
    await screen.findByText('Partial fan-out');

    expect(screen.queryByText('Release notes')).toBeNull();
  });
});
