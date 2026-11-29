import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ChatPanel } from './ChatPanel';
import { axeViolations, describeViolations } from '@/test/axe';

const { chat, channels } = vi.hoisted(() => ({
  chat: {
    sessions: {} as Record<string, { role: string; content: string; timestamp: Date }[]>,
    sessionMeta: {} as Record<string, unknown>,
    currentSessionId: null as string | null,
    templates: [] as unknown[],
    promptTemplates: [] as unknown[],
    createSession: vi.fn(),
    setCurrentSession: vi.fn(),
    systemPrompt: '',
    contextDocs: [] as { name: string }[],
    serverLoaded: false,
    hydrateFromServer: vi.fn(),
  },
  channels: { channels: [] as unknown[] },
}));

vi.mock('@/stores/chatStore', () => ({
  useChatStore: (selector: (state: typeof chat) => unknown) => selector(chat),
}));
// The header reads the channel count from the query cache.
vi.mock('@/lib/queries/channels', () => ({
  useChannels: () => ({ data: channels.channels, isLoading: false }),
}));

// The tab bodies have their own suites, so they are stubbed here to keep this
// focused on the panel's own behaviour.
vi.mock('./GroupChatPanel', () => ({ GroupChatPanel: () => <div>GROUP_STUB</div> }));
vi.mock('./parts/TextChatTab', () => ({
  TextChatTab: ({
    onOpenParams,
    onOpenHistory,
    onOpenPrompts,
  }: {
    onOpenParams: () => void;
    onOpenHistory: () => void;
    onOpenPrompts: () => void;
  }) => (
    <div>
      CHAT_STUB
      <button onClick={onOpenParams}>chat-open-params</button>
      <button onClick={onOpenHistory}>chat-open-history</button>
      <button onClick={onOpenPrompts}>chat-open-prompts</button>
    </div>
  ),
}));
vi.mock('./parts/TextHistoryTab', () => ({
  TextHistoryTab: ({ onOpenChat }: { onOpenChat: () => void }) => (
    <div>
      HISTORY_STUB
      <button onClick={onOpenChat}>history-open-chat</button>
    </div>
  ),
}));
vi.mock('./parts/TextTemplatesTab', () => ({
  TextTemplatesTab: ({ onOpenChat }: { onOpenChat: () => void }) => (
    <div>
      TEMPLATES_STUB
      <button onClick={onOpenChat}>templates-open-chat</button>
    </div>
  ),
}));
vi.mock('./parts/TextPromptsTab', () => ({
  TextPromptsTab: ({ onOpenChat }: { onOpenChat: () => void }) => (
    <div>
      PROMPTS_STUB
      <button onClick={onOpenChat}>prompts-open-chat</button>
    </div>
  ),
}));
vi.mock('./parts/TextTagsTab', () => ({
  TextTagsTab: ({ onOpenChat }: { onOpenChat: () => void }) => (
    <div>
      TAGS_STUB
      <button onClick={onOpenChat}>tags-open-chat</button>
    </div>
  ),
}));
vi.mock('./parts/channels/ChannelsTab', () => ({ ChannelsTab: () => <div>CHANNELS_STUB</div> }));
vi.mock('./parts/ChatParamsDrawer', () => ({ ChatParamsDrawer: () => <div>PARAMS_STUB</div> }));
vi.mock('./ConversationSearch', () => ({
  ConversationSearch: ({ onClose, onNavigate }: { onClose: () => void; onNavigate: (sessionId: string) => void }) => (
    <div>
      SEARCH_STUB
      <button onClick={() => onNavigate('s2')}>search-navigate</button>
      <button onClick={onClose}>search-close</button>
    </div>
  ),
}));

/** The rendered text of the blob handed to `URL.createObjectURL`. */
async function exportedText(): Promise<string> {
  const blob = vi.mocked(URL.createObjectURL).mock.calls[0]?.[0] as Blob | undefined;
  if (!blob) throw new Error('No blob was created');
  return blob.text();
}

/**
 * The Studio-wide scope, stubbed rather than fetched.
 *
 * These are presentation tests: they render one part with a hand-built store, so the ambient scope is
 * supplied here instead of behind a QueryClientProvider. `h.scope` is mutable, which is how the
 * scoping tests flip the scope without re-mounting.
 */
const h = vi.hoisted(() => ({
  scope: { scopeId: '', label: 'All projects', visible: (_record: unknown) => true },
}));

vi.mock('../shared/useProjectScope', () => ({
  useProjectScope: () => ({
    projects: [],
    scopeId: h.scope.scopeId,
    effectiveScopeId: h.scope.scopeId,
    project: undefined,
    label: h.scope.label,
    setScopeId: () => {},
    isVisible: h.scope.visible,
    createProjectId: 'project-internal',
  }),
}));

describe('ChatPanel', () => {
  let createObjectURL: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    chat.sessions = {};
    chat.sessionMeta = {};
    chat.currentSessionId = null;
    chat.templates = [];
    chat.promptTemplates = [];
    chat.systemPrompt = '';
    chat.contextDocs = [];
    chat.serverLoaded = false;
    chat.createSession.mockReset();
    chat.setCurrentSession.mockReset();
    chat.hydrateFromServer.mockReset();
    channels.channels = [];

    createObjectURL = vi.fn(() => 'blob:mock');
    URL.createObjectURL = createObjectURL as unknown as typeof URL.createObjectURL;
    URL.revokeObjectURL = vi.fn();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders the panel heading', () => {
    render(<ChatPanel />);

    expect(screen.getByRole('heading', { name: 'Chat' })).toBeTruthy();
  });

  it('opens on the Chat tab', () => {
    render(<ChatPanel />);

    expect(screen.getByText('CHAT_STUB')).toBeTruthy();
    expect(screen.queryByText('GROUP_STUB')).toBeNull();
    expect(screen.queryByText('HISTORY_STUB')).toBeNull();
    expect(screen.queryByText('TEMPLATES_STUB')).toBeNull();
    expect(screen.queryByText('PROMPTS_STUB')).toBeNull();
    expect(screen.queryByText('TAGS_STUB')).toBeNull();
    expect(screen.queryByText('CHANNELS_STUB')).toBeNull();
  });

  it('switches between tabs', () => {
    render(<ChatPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Group' }));
    expect(screen.getByText('GROUP_STUB')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^History/ }));
    expect(screen.getByText('HISTORY_STUB')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^Templates/ }));
    expect(screen.getByText('TEMPLATES_STUB')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^Prompts/ }));
    expect(screen.getByText('PROMPTS_STUB')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^Tags/ }));
    expect(screen.getByText('TAGS_STUB')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^Channels/ }));
    expect(screen.getByText('CHANNELS_STUB')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Chat' }));
    expect(screen.getByText('CHAT_STUB')).toBeTruthy();
  });

  it('shows the session, prompt, tag and channel counts on the tabs', () => {
    chat.sessions = { s1: [], s2: [] };
    // The History badge counts session *metadata*, scoped — not the hydrated message map.
    chat.sessionMeta = { s1: { id: 's1' }, s2: { id: 's2' } };
    chat.templates = [{}, {}];
    chat.promptTemplates = [{}];
    channels.channels = [{}];
    render(<ChatPanel />);

    expect(screen.getByRole('button', { name: 'History 2' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Templates 2' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Prompts 1' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Tags 0' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Channels 1' })).toBeTruthy();
  });

  it('hydrates from the server once on mount', () => {
    render(<ChatPanel />);

    expect(chat.hydrateFromServer).toHaveBeenCalledTimes(1);
  });

  it('does not re-hydrate when the store is already loaded', () => {
    chat.serverLoaded = true;
    render(<ChatPanel />);

    expect(chat.hydrateFromServer).not.toHaveBeenCalled();
  });

  it('creates a session once hydration settles with none selected', () => {
    chat.serverLoaded = true;
    render(<ChatPanel />);

    expect(chat.createSession).toHaveBeenCalledTimes(1);
  });

  it('does not spawn a session before hydration settles', () => {
    render(<ChatPanel />);

    expect(chat.createSession).not.toHaveBeenCalled();
  });

  it('does not spawn a session when one is already selected', () => {
    chat.serverLoaded = true;
    chat.currentSessionId = 's1';
    render(<ChatPanel />);

    expect(chat.createSession).not.toHaveBeenCalled();
  });

  it('toggles search with Cmd+K and Ctrl+K', () => {
    render(<ChatPanel />);

    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    expect(screen.getByText('SEARCH_STUB')).toBeTruthy();

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(screen.queryByText('SEARCH_STUB')).toBeNull();
  });

  it('ignores other key presses', () => {
    render(<ChatPanel />);

    fireEvent.keyDown(window, { key: 'j', metaKey: true });
    fireEvent.keyDown(window, { key: 'k' });

    expect(screen.queryByText('SEARCH_STUB')).toBeNull();
  });

  it('stops listening for the shortcut once unmounted', () => {
    const { unmount } = render(<ChatPanel />);
    unmount();

    fireEvent.keyDown(window, { key: 'k', metaKey: true });

    expect(screen.queryByText('SEARCH_STUB')).toBeNull();
  });

  it('starts a new chat from the header', () => {
    chat.currentSessionId = 's1';
    render(<ChatPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'New chat' }));

    expect(chat.createSession).toHaveBeenCalledTimes(1);
    expect(screen.getByText('CHAT_STUB')).toBeTruthy();
  });

  it('hides Export until the session has messages', () => {
    chat.currentSessionId = 's1';
    chat.sessions = { s1: [] };
    render(<ChatPanel />);

    expect(screen.queryByRole('button', { name: 'Export' })).toBeNull();
  });

  it('exports the conversation as markdown', async () => {
    chat.currentSessionId = 's1';
    chat.sessions = { s1: [{ role: 'user', content: 'hello', timestamp: new Date() }] };
    chat.systemPrompt = 'be nice';
    chat.contextDocs = [{ name: 'doc.md' }];
    render(<ChatPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Export' }));

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    const text = await exportedText();
    expect(text).toContain('Context Documents: doc.md');
    expect(text).toContain('System: be nice');
    expect(text).toContain('User: hello');
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock');
  });

  it('opens search from the header button', () => {
    chat.currentSessionId = 's1';
    render(<ChatPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Search conversations' }));

    expect(screen.getByText('SEARCH_STUB')).toBeTruthy();
  });

  it('selects a search result and returns to chat', () => {
    chat.currentSessionId = 's1';
    render(<ChatPanel />);
    fireEvent.click(screen.getByRole('button', { name: /^History/ }));
    fireEvent.keyDown(window, { key: 'k', metaKey: true });

    fireEvent.click(screen.getByText('search-navigate'));

    expect(chat.setCurrentSession).toHaveBeenCalledWith('s2');
    expect(screen.queryByText('SEARCH_STUB')).toBeNull();
    expect(screen.getByText('CHAT_STUB')).toBeTruthy();
  });

  it('closes search without selecting anything', () => {
    chat.currentSessionId = 's1';
    render(<ChatPanel />);
    fireEvent.keyDown(window, { key: 'k', metaKey: true });

    fireEvent.click(screen.getByText('search-close'));

    expect(screen.queryByText('SEARCH_STUB')).toBeNull();
    expect(chat.setCurrentSession).not.toHaveBeenCalled();
  });

  it('opens the parameters drawer from the chat tab', () => {
    chat.currentSessionId = 's1';
    render(<ChatPanel />);

    expect(screen.queryByText('PARAMS_STUB')).toBeNull();

    fireEvent.click(screen.getByText('chat-open-params'));
    expect(screen.getByText('PARAMS_STUB')).toBeTruthy();
  });

  it('returns to chat from the history, templates, prompts and tags tabs', () => {
    render(<ChatPanel />);

    fireEvent.click(screen.getByRole('button', { name: /^History/ }));
    fireEvent.click(screen.getByText('history-open-chat'));
    expect(screen.getByText('CHAT_STUB')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^Templates/ }));
    fireEvent.click(screen.getByText('templates-open-chat'));
    expect(screen.getByText('CHAT_STUB')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^Prompts/ }));
    fireEvent.click(screen.getByText('prompts-open-chat'));
    expect(screen.getByText('CHAT_STUB')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^Tags/ }));
    fireEvent.click(screen.getByText('tags-open-chat'));
    expect(screen.getByText('CHAT_STUB')).toBeTruthy();
  });

  it('jumps to the history tab from the chat sidebar', () => {
    render(<ChatPanel />);

    fireEvent.click(screen.getByText('chat-open-history'));

    expect(screen.getByText('HISTORY_STUB')).toBeTruthy();
  });

  it('has no accessibility violations', async () => {
    render(<ChatPanel />);

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
