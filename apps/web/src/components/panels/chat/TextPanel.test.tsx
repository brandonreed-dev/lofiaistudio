import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { TextPanel } from './TextPanel';
import { axeViolations, describeViolations } from '@/test/axe';

const { chat } = vi.hoisted(() => ({
  chat: {
    sessions: {} as Record<string, { role: string; content: string; timestamp: Date }[]>,
    currentSessionId: null as string | null,
    templates: [] as unknown[],
    createSession: vi.fn(),
    setCurrentSession: vi.fn(),
    systemPrompt: '',
    contextDocs: [] as { name: string }[],
    serverLoaded: false,
    hydrateFromServer: vi.fn(),
  },
}));

vi.mock('@/stores/chatStore', () => ({
  useChatStore: (selector: (state: typeof chat) => unknown) => selector(chat),
}));

// The tab bodies have their own suites (or are covered by later batches), so
// they are stubbed here to keep this focused on the panel's own behaviour.
vi.mock('./GroupChatPanel', () => ({ GroupChatPanel: () => <div>GROUP_STUB</div> }));
vi.mock('./parts/TextChatTab', () => ({ TextChatTab: () => <div>CHAT_STUB</div> }));
vi.mock('./parts/TextParamsPanel', () => ({ TextParamsPanel: () => <div>PARAMS_STUB</div> }));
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

describe('TextPanel', () => {
  let createObjectURL: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    chat.sessions = {};
    chat.currentSessionId = null;
    chat.templates = [];
    chat.systemPrompt = '';
    chat.contextDocs = [];
    chat.serverLoaded = false;
    chat.createSession.mockReset();
    chat.setCurrentSession.mockReset();
    chat.hydrateFromServer.mockReset();

    createObjectURL = vi.fn(() => 'blob:mock');
    URL.createObjectURL = createObjectURL as unknown as typeof URL.createObjectURL;
    URL.revokeObjectURL = vi.fn();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders the panel heading', () => {
    render(<TextPanel />);

    expect(screen.getByRole('heading', { name: 'Text' })).toBeTruthy();
    expect(screen.getByText(/AI chat platform with voice, memory/)).toBeTruthy();
  });

  it('opens on the Chat tab', () => {
    render(<TextPanel />);

    expect(screen.getByText('CHAT_STUB')).toBeTruthy();
    expect(screen.queryByText('GROUP_STUB')).toBeNull();
    expect(screen.queryByText('HISTORY_STUB')).toBeNull();
    expect(screen.queryByText('TEMPLATES_STUB')).toBeNull();
  });

  it('switches between tabs', () => {
    render(<TextPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Group Chat' }));
    expect(screen.getByText('GROUP_STUB')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^History/ }));
    expect(screen.getByText('HISTORY_STUB')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^Templates/ }));
    expect(screen.getByText('TEMPLATES_STUB')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Chat' }));
    expect(screen.getByText('CHAT_STUB')).toBeTruthy();
  });

  it('shows the session and template counts on the tabs', () => {
    chat.sessions = { s1: [], s2: [] };
    chat.templates = [{}, {}];
    render(<TextPanel />);

    expect(screen.getByRole('button', { name: 'History 2' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Templates 2' })).toBeTruthy();
  });

  it('hydrates from the server once on mount', () => {
    render(<TextPanel />);

    expect(chat.hydrateFromServer).toHaveBeenCalledTimes(1);
  });

  it('does not re-hydrate when the store is already loaded', () => {
    chat.serverLoaded = true;
    render(<TextPanel />);

    expect(chat.hydrateFromServer).not.toHaveBeenCalled();
  });

  it('creates a session once hydration settles with none selected', () => {
    chat.serverLoaded = true;
    render(<TextPanel />);

    expect(chat.createSession).toHaveBeenCalledTimes(1);
  });

  it('does not spawn a session before hydration settles', () => {
    render(<TextPanel />);

    // Otherwise an empty session would be created before the hydrated one,
    // with its history, arrives.
    expect(chat.createSession).not.toHaveBeenCalled();
  });

  it('does not spawn a session when one is already selected', () => {
    chat.serverLoaded = true;
    chat.currentSessionId = 's1';
    render(<TextPanel />);

    expect(chat.createSession).not.toHaveBeenCalled();
  });

  it('toggles search with Cmd+K and Ctrl+K', () => {
    render(<TextPanel />);

    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    expect(screen.getByText('SEARCH_STUB')).toBeTruthy();

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(screen.queryByText('SEARCH_STUB')).toBeNull();
  });

  it('ignores other key presses', () => {
    render(<TextPanel />);

    fireEvent.keyDown(window, { key: 'j', metaKey: true });
    fireEvent.keyDown(window, { key: 'k' });

    expect(screen.queryByText('SEARCH_STUB')).toBeNull();
  });

  it('stops listening for the shortcut once unmounted', () => {
    const { unmount } = render(<TextPanel />);
    unmount();

    fireEvent.keyDown(window, { key: 'k', metaKey: true });

    expect(screen.queryByText('SEARCH_STUB')).toBeNull();
  });

  it('starts a new chat from the header', () => {
    chat.currentSessionId = 's1';
    render(<TextPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'New Chat' }));

    expect(chat.createSession).toHaveBeenCalledTimes(1);
    expect(screen.getByText('CHAT_STUB')).toBeTruthy();
  });

  it('starts a new chat from the history tab', () => {
    chat.currentSessionId = 's1';
    render(<TextPanel />);

    fireEvent.click(screen.getByRole('button', { name: /^History/ }));
    fireEvent.click(screen.getByRole('button', { name: 'New Chat' }));

    expect(chat.createSession).toHaveBeenCalledTimes(1);
    expect(screen.getByText('CHAT_STUB')).toBeTruthy();
  });

  it('toggles the parameters sidebar', () => {
    chat.currentSessionId = 's1';
    render(<TextPanel />);

    expect(screen.queryByText('PARAMS_STUB')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Parameters' }));
    expect(screen.getByText('PARAMS_STUB')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Parameters' }));
    expect(screen.queryByText('PARAMS_STUB')).toBeNull();
  });

  it('hides Export until the session has messages', () => {
    chat.currentSessionId = 's1';
    chat.sessions = { s1: [] };
    render(<TextPanel />);

    expect(screen.queryByRole('button', { name: 'Export' })).toBeNull();
  });

  it('exports the conversation as markdown', async () => {
    chat.currentSessionId = 's1';
    chat.sessions = { s1: [{ role: 'user', content: 'hello', timestamp: new Date() }] };
    chat.systemPrompt = 'be nice';
    chat.contextDocs = [{ name: 'doc.md' }];
    render(<TextPanel />);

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
    render(<TextPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Search (Cmd+K)' }));

    expect(screen.getByText('SEARCH_STUB')).toBeTruthy();
  });

  it('selects a search result and returns to chat', () => {
    chat.currentSessionId = 's1';
    render(<TextPanel />);
    fireEvent.click(screen.getByRole('button', { name: /^History/ }));
    fireEvent.keyDown(window, { key: 'k', metaKey: true });

    fireEvent.click(screen.getByText('search-navigate'));

    expect(chat.setCurrentSession).toHaveBeenCalledWith('s2');
    expect(screen.queryByText('SEARCH_STUB')).toBeNull();
    expect(screen.getByText('CHAT_STUB')).toBeTruthy();
  });

  it('closes search without selecting anything', () => {
    chat.currentSessionId = 's1';
    render(<TextPanel />);
    fireEvent.keyDown(window, { key: 'k', metaKey: true });

    fireEvent.click(screen.getByText('search-close'));

    expect(screen.queryByText('SEARCH_STUB')).toBeNull();
    expect(chat.setCurrentSession).not.toHaveBeenCalled();
  });

  it('returns to chat from the history and templates tabs', () => {
    render(<TextPanel />);

    fireEvent.click(screen.getByRole('button', { name: /^History/ }));
    fireEvent.click(screen.getByText('history-open-chat'));
    expect(screen.getByText('CHAT_STUB')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^Templates/ }));
    fireEvent.click(screen.getByText('templates-open-chat'));
    expect(screen.getByText('CHAT_STUB')).toBeTruthy();
  });

  it('has no accessibility violations', async () => {
    render(<TextPanel />);

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
