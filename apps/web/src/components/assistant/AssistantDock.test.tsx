import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { ChatStreamCallbacks, ChatStreamRequest } from '@/lib/services/chatService';
import { useChatStore } from '@/stores/chatStore';
import { useAssistantStore } from '@/stores/assistantStore';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { AssistantDock } from './AssistantDock';
import { axeViolations, describeViolations } from '@/test/axe';

installMemoryStorage();

/**
 * The assistant dock, driven through its real stores and a stubbed wire.
 *
 * What the suite pins is the part that would regress silently: the conversation is a real session, the
 * stream carries the app-wide model *and* provider *and* the session id, the agent's own prompt is what
 * is sent, the panel's draft is untouched, and the Recent tab resumes a real conversation.
 */

const h = vi.hoisted(() => ({
  agents: [] as Array<Record<string, unknown>>,
  model: { selectedModel: { text: 'gemma3' }, selectedProvider: { text: 'ollama' } },
  providers: [] as Array<{ id: string; name: string; kind: string }>,
  counts: {
    unreadMessages: 4,
    socialUnread: 2,
    calendarItemsToday: 1,
    agents: 3,
    workflows: 5,
    skills: 6,
    taskSchedules: 3,
    openTasks: 7,
    pendingApprovals: 0,
    projects: 2,
    runningRuntimes: 3,
    totalRuntimes: 7,
    models: 19,
  },
  openChatStream: vi.fn(),
  createChatSession: vi.fn(async () => {}),
  fetchChatSessions: vi.fn(async () => [] as unknown[]),
  fetchSessionMessages: vi.fn(async () => [] as unknown[]),
  summarize: vi.fn(async (): Promise<string | null> => 'They asked about the weather and settled on umbrellas.'),
  pushToast: vi.fn(),
  channels: [] as Array<Record<string, unknown>>,
  channelMessages: [] as Array<Record<string, unknown>>,
  approvals: [] as Array<Record<string, unknown>>,
  sendChannelMessage: vi.fn(),
  approve: vi.fn(),
  reject: vi.fn(),
}));

vi.mock('@/lib/queries/collections', () => ({
  useCollection: (name: string) => ({ data: name === 'agents' ? h.agents : [] }),
}));

vi.mock('@/lib/queries/models', () => ({
  useModels: () => ({ data: [] }),
  useChatModels: () => ({ data: [] }),
}));

// The shell's counts are mocked rather than re-derived: the dock must render what the sidebar measures,
// and `pageContext.test.ts` owns the mapping from counts to sentence.
vi.mock('@/components/layout/hooks/useShellCounts', () => ({
  useShellCounts: () => h.counts,
}));

vi.mock('@/lib/queries/providers', () => ({
  useProviders: () => ({ data: h.providers }),
}));

// The Channels tab reads the same queries the Chat panel's manager does; the dock renders that data and
// calls the same mutations, so the suite pins the calls rather than a second implementation.
vi.mock('@/lib/queries/channels', () => ({
  useChannels: () => ({ data: h.channels }),
  useChannelMessages: () => ({ data: h.channelMessages }),
  useApprovals: () => ({ data: h.approvals }),
  useSendChannelMessage: () => ({ mutate: h.sendChannelMessage, isPending: false }),
  useResolveApproval: () => ({
    approve: { mutate: h.approve, isPending: false },
    reject: { mutate: h.reject, isPending: false },
  }),
}));

vi.mock('@/lib/services/chatService', () => ({
  openChatStream: h.openChatStream,
  createChatSession: h.createChatSession,
  fetchChatSessions: h.fetchChatSessions,
  fetchSessionMessages: h.fetchSessionMessages,
  summarizeChatSession: h.summarize,
  saveChatMessage: vi.fn(async () => {}),
  updateChatMessage: vi.fn(async () => {}),
  deleteChatMessage: vi.fn(async () => {}),
}));

vi.mock('@/stores', () => {
  const useModelStore = Object.assign((selector: (state: typeof h.model) => unknown) => selector(h.model), {
    getState: () => h.model,
  });
  return { useModelStore };
});

vi.mock('@/stores/orchestrationStore', () => ({
  useOrchestrationStore: (selector: (state: { pushToast: () => void }) => unknown) =>
    selector({ pushToast: h.pushToast }),
}));

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
});

const JAYNE = {
  id: 'agent-jayne',
  name: 'JAYNE',
  role: 'LoFi AI Studio spokesperson',
  avatar: 'J',
  colorA: '#f97316',
  colorB: '#e0449c',
  model: 'gemma3',
  systemPrompt: 'You are JAYNE.',
  greeting: 'Hi, I am JAYNE.',
};

function sessionMeta(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    name: 'Assistant',
    modelId: 'gemma3',
    tags: ['assistant'],
    messageCount: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function renderDock(view: 'jobs' | 'storage' = 'jobs') {
  return render(
    <MemoryRouter>
      <AssistantDock view={view} />
    </MemoryRouter>,
  );
}

function streamCall(): { request: ChatStreamRequest; callbacks: ChatStreamCallbacks } {
  const call = h.openChatStream.mock.calls[0];
  return { request: call[0], callbacks: call[1] };
}

beforeEach(() => {
  vi.clearAllMocks();
  h.agents = [JAYNE];
  h.openChatStream.mockReturnValue(() => {});
  useChatStore.setState({
    sessions: { s1: [] },
    sessionMeta: { s1: sessionMeta('s1') },
    currentSessionId: 'panel-session',
    serverLoaded: true,
    input: 'a draft in the Chat panel',
    isGenerating: false,
    streamingContent: '',
  });
  useAssistantStore.setState({
    open: true,
    sessionId: 's1',
    agentId: 'agent-jayne',
    tab: 'chat',
    dockMode: 'dock',
    usePageContext: true,
  });
  h.providers = [];
  h.model = { selectedModel: { text: 'gemma3' }, selectedProvider: { text: 'ollama' } };
  h.channels = [];
  h.channelMessages = [];
  h.approvals = [];
});

describe('AssistantDock', () => {
  it('renders nothing while it is closed', () => {
    useAssistantStore.setState({ open: false });

    renderDock();

    expect(screen.queryByLabelText('Assistant')).toBeNull();
  });

  it('shows the selected agent and its hero while the thread is empty', () => {
    renderDock();

    expect(screen.getByLabelText('Assistant')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'JAYNE' })).toBeTruthy();
    expect(screen.getByText('Hi, I am JAYNE.')).toBeTruthy();
    // The role appears in the header and in the hero; both are the agent's own record.
    expect(screen.getAllByText('LoFi AI Studio spokesperson').length).toBeGreaterThan(0);
  });

  it('streams on the app-wide model, provider, agent and session', () => {
    renderDock();

    fireEvent.change(screen.getByLabelText('Message JAYNE…'), { target: { value: 'why is ComfyUI offline?' } });
    fireEvent.click(screen.getByTitle('Send'));

    const { request } = streamCall();
    expect(request).toMatchObject({
      modelId: 'gemma3',
      provider: 'ollama',
      agentId: 'agent-jayne',
      sessionId: 's1',
      // The agent's own prompt is what "Ask JAYNE" means; the Chat panel's prompt is its own setting.
      systemPrompt: 'You are JAYNE.',
    });
    expect(request.messages).toHaveLength(1);
    expect(request.messages[0]?.content).toContain('why is ComfyUI offline?');
    // Page context is on by default, so the turn says which page it came from.
    expect(request.messages[0]?.content).toContain('"Jobs" page');
  });

  it('does not clear the draft in the Chat panel', () => {
    renderDock();

    fireEvent.change(screen.getByLabelText('Message JAYNE…'), { target: { value: 'hello' } });
    fireEvent.click(screen.getByTitle('Send'));

    // `clearComposer: false` — the dock owns its own draft, and the panel's must survive.
    expect(useChatStore.getState().input).toBe('a draft in the Chat panel');
    expect(screen.getByLabelText('Message JAYNE…')).toHaveProperty('value', '');
  });

  it('refuses to send with no text model and keeps the draft', () => {
    h.model = { selectedModel: { text: null }, selectedProvider: { text: null } };
    try {
      renderDock();

      fireEvent.change(screen.getByLabelText('Message JAYNE…'), { target: { value: 'hello' } });
      fireEvent.click(screen.getByTitle('Send'));

      expect(h.openChatStream).not.toHaveBeenCalled();
      expect(h.pushToast).toHaveBeenCalledWith(expect.stringContaining('Select a text model'));
      expect(screen.getByLabelText('Message JAYNE…')).toHaveProperty('value', 'hello');
    } finally {
      h.model = { selectedModel: { text: 'gemma3' }, selectedProvider: { text: 'ollama' } };
    }
  });

  it('lists real conversations in Recent and resumes one', () => {
    useChatStore.setState({
      sessions: { s1: [], s2: [] },
      sessionMeta: {
        s1: sessionMeta('s1', { updatedAt: '2026-01-01T00:00:00.000Z' }),
        s2: sessionMeta('s2', { name: 'Runtime health', tags: [], updatedAt: '2026-01-05T00:00:00.000Z' }),
      },
    });
    renderDock();

    fireEvent.click(screen.getByRole('button', { name: /Recent/ }));

    // Newest first, and only the assistant thread carries the chip.
    const rows = screen.getAllByRole('listitem');
    expect(rows[0]?.textContent).toContain('Runtime health');
    expect(rows[0]?.textContent).not.toContain('Assistant');
    expect(rows[1]?.textContent).toContain('Assistant');

    fireEvent.click(screen.getByRole('button', { name: /Runtime health/ }));

    expect(useAssistantStore.getState().sessionId).toBe('s2');
    expect(useAssistantStore.getState().tab).toBe('chat');
  });

  it('creates and tags its own session on first open, after hydrating', async () => {
    // The first-open path: nothing hydrated yet and no session remembered.
    useChatStore.setState({ sessions: {}, sessionMeta: {}, serverLoaded: false, currentSessionId: null });
    useAssistantStore.setState({ sessionId: null });

    renderDock();

    await waitFor(() => expect(useAssistantStore.getState().sessionId).toBeTruthy());
    const created = useAssistantStore.getState().sessionId as string;

    // Hydrated first, then created — the order that stops an empty session shadowing history.
    expect(h.fetchChatSessions).toHaveBeenCalled();
    expect(useChatStore.getState().sessionMeta[created]?.tags).toEqual(['assistant']);
    // The tag reaches the server too, or a reload cannot label the row in History — and so does the
    // Studio-wide scope (All projects → Internal), so the dock's thread is attributable like any other.
    expect(h.createChatSession).toHaveBeenCalledWith(created, {
      name: 'Assistant',
      tags: ['assistant'],
      projectId: 'project-internal',
    });
  });

  it('closes from the header button', () => {
    renderDock();

    fireEvent.click(screen.getByLabelText('Close assistant'));

    expect(useAssistantStore.getState().open).toBe(false);
  });

  it('closes from Escape', () => {
    renderDock();

    fireEvent.keyDown(window, { key: 'Escape' });

    expect(useAssistantStore.getState().open).toBe(false);
  });

  it('shows the page, its measured summary and the reads behind it', () => {
    renderDock('jobs');

    // The pill is the mockup's "Context · 📍 Jobs": the label plus a figure the shell already took.
    const pill = screen.getByRole('button', { name: /Jobs/ });
    expect(pill.getAttribute('aria-pressed')).toBe('true');
    expect(pill.textContent).toContain('3 scheduled jobs');

    // `<details>` keeps its content in the DOM whether or not it is open, which is why the disclosure
    // can be asserted without simulating the toggle.
    expect(screen.getByText(/task schedules collection/)).toBeTruthy();
    expect(screen.getByText(/Sent with your next message only/)).toBeTruthy();
  });

  it('sends nothing from the page when the toggle is off', () => {
    renderDock('jobs');

    fireEvent.click(screen.getByRole('button', { name: /Jobs/ }));
    expect(useAssistantStore.getState().usePageContext).toBe(false);

    fireEvent.change(screen.getByLabelText('Message JAYNE…'), { target: { value: 'hello' } });
    fireEvent.click(screen.getByTitle('Send'));

    // Off means the prompt carries no page sentence at all — a behaviour change, not a greyed-out chip.
    expect(streamCall().request.messages[0]?.content).toBe('hello');
  });

  it('says nothing rather than zero on a page the shell does not measure', () => {
    renderDock('storage');

    const pill = screen.getByRole('button', { name: /Storage/ });
    expect(pill.textContent).toBe('Storage');
    expect(screen.getByText(/Nothing measured on this page yet/)).toBeTruthy();
  });

  it('names a cloud provider instead of claiming the request stays local', () => {
    h.providers = [{ id: 'openai', name: 'OpenAI', kind: 'cloud' }];
    h.model = { selectedModel: { text: 'gpt-4o-mini' }, selectedProvider: { text: 'openai' } };

    renderDock();

    expect(screen.getByText(/Sent to OpenAI/)).toBeTruthy();
    expect(screen.queryByText('Local only')).toBeNull();
  });

  it('lists channels, opens a transcript, approves a held draft and replies', () => {
    h.channels = [
      {
        id: 'c1',
        name: '#ops-alerts',
        platform: 'slack',
        behavior: 'approval',
        pendingApprovals: 1,
        relay: { phase: 'polling' },
      },
    ];
    h.channelMessages = [{ id: 'm1', channelId: 'c1', direction: 'in', content: 'anyone looking at this?' }];
    h.approvals = [
      { id: 'a1', channelId: 'c1', inboundText: 'anyone looking at this?', draftReply: 'On it.', status: 'pending' },
    ];

    renderDock();
    fireEvent.click(screen.getByRole('button', { name: /Channels/ }));

    // The row states the platform, the behaviour and the relay's real phase.
    expect(screen.getByText(/#ops-alerts/)).toBeTruthy();
    expect(screen.getByText(/Ask approval · Live/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /#ops-alerts/ }));

    // The transcript and the held draft both quote the inbound message.
    expect(screen.getAllByText(/anyone looking at this\?/).length).toBeGreaterThan(0);
    expect(screen.getByText('On it.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Approve & send/ }));
    expect(h.approve).toHaveBeenCalledWith({ approvalId: 'a1' }, expect.anything());

    fireEvent.change(screen.getByLabelText('Reply in #ops-alerts'), { target: { value: 'Looking now.' } });
    fireEvent.click(screen.getByLabelText('Send reply'));
    expect(h.sendChannelMessage).toHaveBeenCalledWith('Looking now.', expect.anything());
  });

  it('says where channels are managed instead of offering a second manager', () => {
    renderDock();
    fireEvent.click(screen.getByRole('button', { name: /Channels/ }));

    expect(screen.getByText(/No channels yet\./)).toBeTruthy();
    expect(screen.getByText(/Chat → Channels/)).toBeTruthy();
  });

  it('puts a /summarize summary in the composer rather than sending it', async () => {
    renderDock();

    fireEvent.change(screen.getByRole('textbox'), { target: { value: '/' } });
    fireEvent.click(screen.getByText('/summarize'));

    await waitFor(() => {
      expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe(
        'They asked about the weather and settled on umbrellas.',
      );
    });
    // Nothing was sent on the reader's behalf — the text is theirs to edit or send.
    expect(h.openChatStream).not.toHaveBeenCalled();
    expect(h.pushToast).toHaveBeenCalledWith('Summary ready in the composer.');
  });

  it('says so when there is no summary, and leaves the composer alone', async () => {
    h.summarize.mockResolvedValueOnce(null);
    renderDock();

    fireEvent.change(screen.getByRole('textbox'), { target: { value: '/' } });
    fireEvent.click(screen.getByText('/summarize'));

    await waitFor(() => expect(h.pushToast).toHaveBeenCalledWith('The model returned no summary.'));
    // Nothing was invented to fill the gap.
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('/');
  });

  it('says so when the summary request fails', async () => {
    h.summarize.mockRejectedValueOnce(new Error('offline'));
    renderDock();

    fireEvent.change(screen.getByRole('textbox'), { target: { value: '/' } });
    fireEvent.click(screen.getByText('/summarize'));

    await waitFor(() => expect(h.pushToast).toHaveBeenCalledWith('Could not summarise this conversation.'));
  });

  it('saves the settings as a template from the ⋯ menu, and says where to apply it', async () => {
    renderDock();

    fireEvent.pointerDown(screen.getByRole('button', { name: 'More assistant options' }), { button: 0 });
    const item = await screen.findByText('Save settings as a template');
    fireEvent.click(item);

    // `TextTemplate` is a settings snapshot, so the toast names the place it can be applied.
    await waitFor(() => {
      expect(h.pushToast).toHaveBeenCalledWith('Saved as a template — apply it with the composer’s Template button.');
    });
  });

  it('renders the approval card above the composer while a call is held', () => {
    useChatStore.setState({
      pendingApproval: {
        requestId: 'req-1',
        callId: 'c1',
        name: 's_board',
        kind: 'studio',
        reason: '“Board task” — Add a card to the task board.',
      },
    });

    renderDock();

    // The dock is where a chat with an agent happens, so the decision has to be answerable here.
    expect(screen.getByRole('region', { name: 'Approval needed' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Allow once' })).toBeTruthy();
  });

  it('shows the tool trace unless the dock is set to hide it', () => {
    useChatStore.setState({
      sessions: {
        s1: [
          {
            id: 'm1',
            role: 'assistant',
            content: 'Here it is.',
            timestamp: new Date(),
            toolCalls: [{ id: 'c1', name: 's_text_summarise', status: 'completed', durationMs: 5 }],
          },
        ],
      },
      sessionMeta: { s1: sessionMeta('s1') },
    });

    renderDock();
    expect(screen.getByText(/Tools: 1 completed/)).toBeTruthy();

    // The ⋯ menu's toggle. The trace is recorded either way — this only decides whether it renders.
    act(() => useAssistantStore.setState({ showSkills: false }));
    expect(screen.queryByText(/Tools: 1 completed/)).toBeNull();
  });

  it('has no accessibility violations', async () => {
    renderDock();

    // `document.body`, not the container: the ⋯ menu portals, and a container-scoped scan of a
    // portal reports clean without seeing anything.
    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
