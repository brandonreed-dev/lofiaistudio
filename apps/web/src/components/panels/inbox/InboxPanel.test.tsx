import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useProjectScopeStore } from '@/stores/projectScopeStore';
import { InboxPanel } from './InboxPanel';
import { axeViolations, describeViolations } from '@/test/axe';
import type {
  EmailAccountConfig,
  EmailClassification,
  EmailWatchStatus,
  InboxMessage,
  InboxSummary,
  ScheduledEmail,
} from '@lofiaistudio/shared';

/**
 * Harness for the Inbox panel.
 *
 * The zustand stores and the app dialog are stubbed so these tests cover the
 * panel wiring: the sidebar (folders + smart views + accounts), the list tabs,
 * the summary card + reply box, and that an Outlook account/message renders
 * instead of crashing on missing provider metadata.
 */
const h = vi.hoisted(() => {
  const store = {
    emailAccounts: [] as EmailAccountConfig[],
    messages: {} as Record<string, InboxMessage[]>,
    selectedAccountId: null as string | null,
    folder: 'inbox' as string,
    smartView: null as 'needs-reply' | 'bills' | 'fyi' | null,
    listTab: 'all' as 'all' | 'unread' | 'priority',
    searchQuery: '',
    isLoading: false,
    summary: null as InboxSummary | null,
    syncStatus: {} as Record<string, { syncing: boolean; lastResult?: string }>,
    watchStatus: {} as Record<string, EmailWatchStatus>,
    aiError: null as string | null,
    pendingOpenMessageId: null as string | null,
    consumeOpenMessage: vi.fn(),
    loadMessage: vi.fn(async () => null as InboxMessage | null),
    scheduledEmails: [] as ScheduledEmail[],
    aiTags: {} as Record<string, EmailClassification>,
    aiSummaries: {} as Record<
      string,
      { messageId: string; bullets: string[]; actionItems: string[]; deadlines: string[]; generatedAt: string }
    >,
    loadMessages: vi.fn(async () => {}),
    loadEmailAccounts: vi.fn(async () => {}),
    saveEmailAccount: vi.fn(async () => {}),
    deleteEmailAccount: vi.fn(async () => {}),
    syncAccount: vi.fn(async () => ({ added: 0, updated: 0, errors: [] as string[] })),
    syncAllAccounts: vi.fn(async () => {}),
    sendEmail: vi.fn(async () => ({ success: true })),
    scheduleEmail: vi.fn(async () => {}),
    loadScheduledEmails: vi.fn(async () => {}),
    cancelScheduledEmail: vi.fn(async () => {}),
    setSelectedAccount: vi.fn(),
    setFolder: vi.fn(),
    setSmartView: vi.fn(),
    setListTab: vi.fn(),
    setSearchQuery: vi.fn(),
    markRead: vi.fn(async () => {}),
    toggleStar: vi.fn(async () => {}),
    moveMessage: vi.fn(async () => {}),
    loadSummary: vi.fn(async () => {}),
    loadWatchStatus: vi.fn(async () => {}),
    updateScheduledEmail: vi.fn(async () => {}),
    classifyMessage: vi.fn(async () => null),
    summarizeMessage: vi.fn(async () => null),
    generateSmartReplies: vi.fn(async () => []),
    translateMessage: vi.fn(async () => ''),
    parseThread: vi.fn(async () => []),
    getCachedSummary: vi.fn((id: string) => h.store.aiSummaries[id] ?? null),
  };
  return {
    store,
    pushToast: vi.fn(),
    info: vi.fn(async () => {}),
    prompt: vi.fn(async () => null as string | null),
    confirm: vi.fn(async () => false),
  };
});

vi.mock('@/stores/inboxStore', () => ({
  useInboxStore: Object.assign((selector?: (state: unknown) => unknown) => (selector ? selector(h.store) : h.store), {
    getState: () => h.store,
  }),
}));

vi.mock('@/stores/orchestrationStore', () => ({
  useOrchestrationStore: (selector?: (state: { pushToast: typeof h.pushToast }) => unknown) =>
    selector ? selector({ pushToast: h.pushToast }) : { pushToast: h.pushToast },
}));

vi.mock('@/components/ui/dialog', () => ({
  useAppDialog: () => ({ dialog: null, info: h.info, prompt: h.prompt, confirm: h.confirm }),
}));

// The drawer's body is a react-query consumer; this suite renders without a
// QueryClient, so only the *opening* of the drawer is asserted here.
vi.mock('../shared/params/TextModelParams', () => ({ TextModelParams: () => <div>PARAMS_BODY</div> }));

/**
 * The collection layer, mocked for the same reason as the drawer body above: this
 * suite renders without a QueryClient. `createEntity` is a spy so the "Create task"
 * test can assert the payload it writes to the board's `tasks` collection.
 */
const collections = vi.hoisted(() => ({
  createEntity: vi.fn(async (_collection: string, payload: unknown) => ({ id: 'created', ...(payload as object) })),
}));

vi.mock('@/lib/queries/collections', () => ({
  useCollection: () => ({ data: [] }),
  createEntity: collections.createEntity,
}));

const outlookAccount = (overrides: Partial<EmailAccountConfig> = {}): EmailAccountConfig => ({
  id: 'acc-outlook',
  provider: 'outlook',
  label: 'Work Mail',
  email: 'brandon@contoso.com',
  imapHost: 'outlook.office365.com',
  imapPort: 993,
  imapSecurity: 'ssl',
  imapUsername: 'brandon@contoso.com',
  smtpHost: 'smtp.office365.com',
  smtpPort: 587,
  smtpSecurity: 'starttls',
  smtpUsername: 'brandon@contoso.com',
  syncEnabled: true,
  syncIntervalMinutes: 5,
  status: 'disconnected',
  lastError: 'Provided authentication mechanism is not supported',
  createdAt: '2024-01-15T12:00:00.000Z',
  updatedAt: '2024-01-15T12:00:00.000Z',
  ...overrides,
});

const inboxMessage = (overrides: Partial<InboxMessage> = {}): InboxMessage => ({
  id: 'msg-1',
  accountId: 'acc-outlook',
  provider: 'outlook',
  folder: 'inbox',
  from: 'Alice <alice@example.com>',
  subject: 'Quarterly report',
  snippet: 'Numbers attached',
  body: 'Full body text',
  read: false,
  starred: false,
  flagged: false,
  answered: false,
  createdAt: '2024-01-15T12:00:00.000Z',
  updatedAt: '2024-01-15T12:00:00.000Z',
  ...overrides,
});

const summary: InboxSummary = {
  totalUnread: 5,
  totalStarred: 1,
  accounts: [{ accountId: 'acc-outlook', label: 'Work Mail', provider: 'outlook', unread: 3 }],
};

beforeEach(() => {
  vi.clearAllMocks();
  h.store.accounts = [];
  h.store.emailAccounts = [outlookAccount()];
  h.store.messages = { all: [inboxMessage()] };
  h.store.selectedAccountId = null;
  h.store.folder = 'inbox';
  h.store.smartView = null;
  h.store.listTab = 'all';
  h.store.searchQuery = '';
  h.store.isLoading = false;
  h.store.pendingOpenMessageId = null;
  h.store.summary = summary;
  h.store.syncStatus = {};
  h.store.watchStatus = {};
  h.store.scheduledEmails = [];
  h.store.aiTags = {};
  h.store.aiSummaries = {};
});

const sidebar = () => screen.getByTestId('inbox-sidebar');

describe('sidebar navigation', () => {
  it('renders folders, smart views and accounts in the sidebar', () => {
    render(<InboxPanel />);

    const side = sidebar();
    for (const label of ['Inbox', 'Sent', 'Drafts', 'Starred', 'Archive', 'Trash']) {
      expect(within(side).getByRole('button', { name: new RegExp(label) })).toBeTruthy();
    }
    for (const label of ['Needs reply', 'Bills & receipts', 'FYI']) {
      expect(within(side).getByRole('button', { name: new RegExp(label) })).toBeTruthy();
    }
    expect(within(side).getByRole('button', { name: /All accounts/ })).toBeTruthy();
    expect(screen.queryByTestId('folder-strip')).toBeNull();
  });

  it('marks the active folder and switches folder on click', () => {
    render(<InboxPanel />);

    const inboxTab = within(sidebar()).getByRole('button', { name: /Inbox/ });
    const sentTab = within(sidebar()).getByRole('button', { name: /Sent/ });

    expect(inboxTab.getAttribute('aria-pressed')).toBe('true');
    expect(sentTab.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(sentTab);
    expect(h.store.setFolder).toHaveBeenCalledWith('sent');
  });

  it('toggles the smart view on click', () => {
    render(<InboxPanel />);

    fireEvent.click(within(sidebar()).getByRole('button', { name: /Needs reply/ }));
    expect(h.store.setSmartView).toHaveBeenCalledWith('needs-reply');
  });

  it('shows unread badges from the server summary for both scopes', () => {
    render(<InboxPanel />);

    expect(within(within(sidebar()).getByRole('button', { name: /Inbox/ })).getByText('5')).toBeTruthy();
    const accountRow = screen.getByTitle('Provided authentication mechanism is not supported');
    expect(within(accountRow).getByText('3')).toBeTruthy();
  });
});

describe('account rail', () => {
  it('shows a Live badge while a mailbox watch is connected', () => {
    h.store.watchStatus = {
      'acc-outlook': { accountId: 'acc-outlook', phase: 'watching', attempts: 0, mailbox: 'INBOX' },
    };
    render(<InboxPanel />);

    expect(screen.getByTestId('watch-live').textContent).toBe('Live');
  });

  it('shows a reconnecting badge with the reason when the watch is down', () => {
    h.store.watchStatus = {
      'acc-outlook': { accountId: 'acc-outlook', phase: 'retrying', attempts: 3, lastError: 'Authentication failed' },
    };
    render(<InboxPanel />);

    const badge = screen.getByTestId('watch-retrying');
    expect(badge.textContent).toBe('Reconnecting');
    expect(badge.getAttribute('title')).toMatch(/attempt 3/);
    expect(badge.getAttribute('title')).toMatch(/Authentication failed/);
  });

  it('shows no live badge when the server reports no watch', () => {
    render(<InboxPanel />);

    expect(screen.queryByTestId('watch-live')).toBeNull();
    expect(screen.queryByTestId('watch-retrying')).toBeNull();
  });

  it('surfaces the provider auth error instead of hiding it behind a sync summary', () => {
    h.store.syncStatus = { 'acc-outlook': { syncing: false, lastResult: '+0 new, ~0 updated' } };
    render(<InboxPanel />);

    expect(screen.getByText('Provided authentication mechanism is not supported')).toBeTruthy();
  });

  it('renders an in-flight sync state', () => {
    h.store.syncStatus = { 'acc-outlook': { syncing: true } };
    render(<InboxPanel />);

    expect(screen.getByText('Syncing…')).toBeTruthy();
    expect(document.querySelector('[data-tone="syncing"]')).not.toBeNull();
  });

  it('disables the per-account sync button while a sync is running', () => {
    h.store.syncStatus = { 'acc-outlook': { syncing: true } };
    render(<InboxPanel />);

    expect((screen.getByTitle('Sync') as HTMLButtonElement).disabled).toBe(true);
  });

  it('opens the same form for editing, prefilled with the account', () => {
    render(<InboxPanel />);

    fireEvent.click(screen.getByTitle('Edit account'));

    expect(screen.getByRole('heading', { name: 'Edit Email Account' })).toBeTruthy();
    // The form opens with the saved account in it, not an empty one.
    expect((screen.getByDisplayValue('outlook.office365.com') as HTMLInputElement).value).toBe('outlook.office365.com');
  });

  it('offers "sign in again" for an account whose sign-in was refused', () => {
    h.store.emailAccounts = [
      outlookAccount({ status: 'needs_auth', authMethod: 'oauth2', lastError: 'Sign-in required' }),
    ];
    render(<InboxPanel />);

    // The rail names the repair action, and the form explains it.
    expect(screen.getByTitle('Sign in again')).toBeTruthy();
    fireEvent.click(screen.getByTitle('Sign in again'));
    expect(screen.getByTestId('needs-auth-banner')).toBeTruthy();
  });

  it('asks before removing an account, and does nothing when refused', async () => {
    render(<InboxPanel />);

    fireEvent.click(screen.getByTitle('Remove'));
    await waitFor(() => expect(h.confirm).toHaveBeenCalled());

    expect(h.store.deleteEmailAccount).not.toHaveBeenCalled();
  });

  it('removes the account once the removal is confirmed', async () => {
    h.confirm.mockResolvedValueOnce(true);
    render(<InboxPanel />);

    fireEvent.click(screen.getByTitle('Remove'));

    await waitFor(() => expect(h.store.deleteEmailAccount).toHaveBeenCalledWith('acc-outlook'));
  });
});

describe('scheduled mail', () => {
  const queued = (overrides: Partial<ScheduledEmail> = {}): ScheduledEmail => ({
    id: 'sched-1',
    accountId: 'acc-outlook',
    composeRequest: { accountId: 'acc-outlook', to: ['alice@example.com'], subject: 'Weekly report', body: 'Body' },
    scheduledAt: new Date(Date.now() + 3_600_000).toISOString(),
    status: 'pending',
    createdAt: new Date().toISOString(),
    ...overrides,
  });

  it('lists queued mail with its recipients and send time', () => {
    h.store.scheduledEmails = [queued()];
    render(<InboxPanel />);

    expect(screen.getByText('Weekly report')).toBeTruthy();
    expect(screen.getByText(/in 1 h/)).toBeTruthy();
  });

  it('reschedules a queued email from the prompt', async () => {
    h.store.scheduledEmails = [queued()];
    h.prompt.mockResolvedValueOnce('2030-01-01 09:00');
    render(<InboxPanel />);

    fireEvent.click(screen.getByTitle('Reschedule'));

    await waitFor(() =>
      expect(h.store.updateScheduledEmail).toHaveBeenCalledWith('sched-1', {
        scheduledAt: new Date('2030-01-01T09:00').toISOString(),
      }),
    );
  });

  it('refuses a reschedule it cannot parse', async () => {
    h.store.scheduledEmails = [queued()];
    h.prompt.mockResolvedValueOnce('sometime next week');
    render(<InboxPanel />);

    fireEvent.click(screen.getByTitle('Reschedule'));

    await waitFor(() => expect(h.pushToast).toHaveBeenCalledWith('That is not a valid date and time'));
    expect(h.store.updateScheduledEmail).not.toHaveBeenCalled();
  });
});

describe('reading pane actions', () => {
  it('marks a read message unread again', async () => {
    h.store.messages = { all: [inboxMessage({ read: true })] };
    render(<InboxPanel />);

    fireEvent.click(screen.getByText('Quarterly report'));
    fireEvent.click(screen.getByTitle('Mark unread'));

    await waitFor(() => expect(h.store.markRead).toHaveBeenCalledWith('msg-1', false));
  });

  it('tags a message on demand and reports what came back', async () => {
    h.store.classifyMessage.mockResolvedValueOnce({
      spam: false,
      spamScore: 0,
      urgency: 'high',
      tags: ['invoice'],
    });
    render(<InboxPanel />);

    fireEvent.click(screen.getByText('Quarterly report'));
    fireEvent.click(screen.getByTitle('AI Tag this message'));

    await waitFor(() => expect(h.pushToast).toHaveBeenCalledWith(expect.stringContaining('invoice')));
  });

  it('surfaces why an AI action failed instead of going quiet', async () => {
    h.store.aiError = 'No text model is configured';
    h.store.summarizeMessage.mockResolvedValueOnce(null);
    render(<InboxPanel />);

    fireEvent.click(screen.getByText('Quarterly report'));
    fireEvent.click(screen.getByTitle('AI Summarize'));

    await waitFor(() =>
      expect(h.pushToast).toHaveBeenCalledWith(expect.stringContaining('No text model is configured')),
    );
  });

  it('archives the open message from the action bar', async () => {
    render(<InboxPanel />);

    fireEvent.click(screen.getByText('Quarterly report'));
    fireEvent.click(screen.getByTitle('Archive (e)'));

    await waitFor(() => expect(h.store.moveMessage).toHaveBeenCalledWith('msg-1', 'archive'));
  });

  it('offers the on-device summary card with its chip row', () => {
    h.store.aiSummaries = {
      'msg-1': {
        messageId: 'msg-1',
        bullets: ['Priya wants a January quote'],
        actionItems: ['Send the quote'],
        deadlines: [],
        generatedAt: new Date().toISOString(),
      },
    };
    render(<InboxPanel />);

    fireEvent.click(screen.getByText('Quarterly report'));

    const detail = screen.getByTestId('message-detail');
    expect(within(detail).getByText(/Summary · On-device/)).toBeTruthy();
    expect(within(detail).getByText('Priya wants a January quote')).toBeTruthy();
    expect(within(detail).getByText('Draft reply')).toBeTruthy();
    expect(within(detail).getByText('Extract tasks')).toBeTruthy();
  });

  it('drafts a tone-aware reply and sends it', async () => {
    h.store.generateSmartReplies.mockResolvedValue([
      { id: 'r1', text: 'Friendly draft', tone: 'friendly' },
      { id: 'r2', text: 'Concise draft', tone: 'concise' },
    ]);
    render(<InboxPanel />);

    fireEvent.click(screen.getByText('Quarterly report'));
    const detail = screen.getByTestId('message-detail');
    fireEvent.change(within(detail).getByLabelText('Reply tone'), { target: { value: 'Concise' } });
    fireEvent.click(within(detail).getByRole('button', { name: '✦ Draft with AI' }));

    expect(h.store.generateSmartReplies).toHaveBeenCalledWith('msg-1');
    // The tone picker selects the matching smart reply; assert on the raw
    // `.value` because this suite uses plain vitest matchers (no jest-dom).
    await waitFor(() =>
      expect((within(detail).getByTestId('reply-draft') as HTMLTextAreaElement).value).toBe('Concise draft'),
    );

    fireEvent.click(within(detail).getByRole('button', { name: 'Send' }));
    await waitFor(() =>
      expect(h.store.sendEmail).toHaveBeenCalledWith(
        expect.objectContaining({ accountId: 'acc-outlook', replyToMessageId: 'msg-1' }),
      ),
    );
  });

  it('shows the provider branding in the reading pane header', () => {
    render(<InboxPanel />);

    fireEvent.click(screen.getByText('Quarterly report'));

    // Outlook branding must resolve rather than crashing on a missing entry.
    const avatar = screen.getByTestId('provider-avatar');
    expect(avatar.getAttribute('title')).toBe('Outlook');
    expect(avatar.getAttribute('style')).toMatch(/0f6cbd|rgb\(15,\s*108,\s*189\)/);
  });
});

describe('message list', () => {
  it('renders an Outlook message with its AI subtitle', () => {
    render(<InboxPanel />);

    expect(screen.getByText('Alice <alice@example.com>')).toBeTruthy();
    expect(screen.getByText('Quarterly report')).toBeTruthy();
    expect(screen.getByText('Numbers attached')).toBeTruthy();
  });

  it('marks the active list tab and switches tab on click', () => {
    render(<InboxPanel />);

    const tabs = screen.getByTestId('list-tabs');
    expect(within(tabs).getByRole('button', { name: 'All' }).getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(within(tabs).getByRole('button', { name: 'Unread' }));
    expect(h.store.setListTab).toHaveBeenCalledWith('unread');
  });

  it('routes search input into the store query', () => {
    render(<InboxPanel />);

    fireEvent.change(screen.getByLabelText('Search messages'), { target: { value: 'nothing matches' } });

    expect(h.store.setSearchQuery).toHaveBeenCalledWith('nothing matches');
  });

  it('shows the empty state when the filtered search has no results', () => {
    h.store.searchQuery = 'nothing matches';
    render(<InboxPanel />);

    expect(screen.getByText(/Nothing here/)).toBeTruthy();
  });

  it('opens the compose modal', () => {
    render(<InboxPanel />);

    fireEvent.click(screen.getByTitle('Compose (c)'));

    expect(screen.getByRole('heading', { name: 'Compose' })).toBeTruthy();
  });

  it('opens the model & parameters drawer from the model pill', () => {
    render(<InboxPanel />);

    expect(screen.queryByText('PARAMS_BODY')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Model and parameters/ }));

    expect(screen.getByText('PARAMS_BODY')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Model & parameters' })).toBeTruthy();
  });

  it('closes the drawer from its close button', () => {
    render(<InboxPanel />);

    fireEvent.click(screen.getByRole('button', { name: /Model and parameters/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Close parameters' }));

    expect(screen.queryByText('PARAMS_BODY')).toBeNull();
  });

  it('opens a message another panel deep-linked to, clearing the filters', async () => {
    // The Calendar's "Open in Inbox" arrives as a pending id; the message may
    // live in a folder the panel is not showing, so it is looked up by id.
    h.store.pendingOpenMessageId = 'msg-archived';
    h.store.loadMessage.mockResolvedValue(inboxMessage({ id: 'msg-archived', folder: 'archive' }));

    render(<InboxPanel />);

    await waitFor(() => expect(h.store.consumeOpenMessage).toHaveBeenCalled());
    expect(h.store.loadMessage).toHaveBeenCalledWith('msg-archived');
    expect(h.store.setFolder).toHaveBeenCalledWith('archive');
    expect(h.store.setListTab).toHaveBeenCalledWith('all');
    expect(h.store.setSearchQuery).toHaveBeenCalledWith('');
  });

  it('spends a deep-link request even when the message is gone', async () => {
    h.store.pendingOpenMessageId = 'missing';
    h.store.loadMessage.mockResolvedValue(null);

    render(<InboxPanel />);

    await waitFor(() => expect(h.store.consumeOpenMessage).toHaveBeenCalled());
    expect(h.store.setFolder).not.toHaveBeenCalled();
  });

  it('has no accessibility violations', async () => {
    render(<InboxPanel />);

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});

describe('create task from a message', () => {
  it('writes a card to the board’s tasks collection, from the message', async () => {
    render(<InboxPanel />);

    fireEvent.click(screen.getByText('Quarterly report'));
    fireEvent.click(await screen.findByTitle('Create task'));

    await waitFor(() =>
      expect(collections.createEntity).toHaveBeenCalledWith(
        'tasks',
        expect.objectContaining({
          name: 'Quarterly report',
          status: 'todo',
          priority: 'medium',
          key: 'LFS-101',
          description: expect.stringContaining('Alice <alice@example.com>'),
        }),
      ),
    );
    // The panel says where the card went, rather than claiming a job was scheduled.
    await waitFor(() => expect(h.pushToast).toHaveBeenCalledWith(expect.stringContaining('Task created in Tasks')));
  });
});

describe('the project scope', () => {
  afterEach(() => useProjectScopeStore.setState({ scopeId: '' }));

  /** The mailbox in the fixture belongs to `project-aiclip`; the others do not. */
  function ownTheMailbox() {
    h.store.emailAccounts = [outlookAccount({ projectId: 'project-aiclip' })];
  }

  it('keeps the mailbox, its messages and its row when the scope matches', () => {
    ownTheMailbox();
    useProjectScopeStore.setState({ scopeId: 'project-aiclip' });

    render(<InboxPanel />);

    expect(within(sidebar()).getByText('Work Mail')).toBeTruthy();
    expect(screen.getByText('Quarterly report')).toBeTruthy();
  });

  it('hides another project’s mailbox and says the scope is why, not that nothing exists', () => {
    ownTheMailbox();
    useProjectScopeStore.setState({ scopeId: 'project-lofiaistudio' });

    render(<InboxPanel />);

    // The rail: the mailbox is gone, and the caption names the reason rather than "connect one".
    expect(within(sidebar()).queryByText('Work Mail')).toBeNull();
    expect(within(sidebar()).getByText(/No mailboxes in/)).toBeTruthy();
    expect(within(sidebar()).queryByText('No email accounts connected.')).toBeNull();

    // The list: a message inherits its mailbox's project, so it goes with it — and the list says so
    // instead of "You're all caught up", which would claim the inbox had been read.
    expect(screen.queryByText('Quarterly report')).toBeNull();
    expect(screen.getByText(/No messages in/)).toBeTruthy();
  });
});
