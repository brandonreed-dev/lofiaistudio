import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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
  openChatStream: vi.fn(),
  createChatSession: vi.fn(async () => {}),
  fetchChatSessions: vi.fn(async () => [] as unknown[]),
  fetchSessionMessages: vi.fn(async () => [] as unknown[]),
  pushToast: vi.fn(),
}));

vi.mock('@/lib/queries/collections', () => ({
  useCollection: (name: string) => ({ data: name === 'agents' ? h.agents : [] }),
}));

vi.mock('@/lib/queries/models', () => ({
  useModels: () => ({ data: [] }),
}));

vi.mock('@/lib/services/chatService', () => ({
  openChatStream: h.openChatStream,
  createChatSession: h.createChatSession,
  fetchChatSessions: h.fetchChatSessions,
  fetchSessionMessages: h.fetchSessionMessages,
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

function renderDock() {
  return render(
    <MemoryRouter>
      <AssistantDock />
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
  useAssistantStore.setState({ open: true, sessionId: 's1', agentId: 'agent-jayne', tab: 'chat', dockMode: 'dock' });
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
    expect(request.messages).toEqual([{ role: 'user', content: 'why is ComfyUI offline?' }]);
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
    // The tag reaches the server too, or a reload cannot label the row in History.
    expect(h.createChatSession).toHaveBeenCalledWith(created, { name: 'Assistant', tags: ['assistant'] });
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

  it('has no accessibility violations', async () => {
    renderDock();

    // `document.body`, not the container: the ⋯ menu portals, and a container-scoped scan of a
    // portal reports clean without seeing anything.
    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
