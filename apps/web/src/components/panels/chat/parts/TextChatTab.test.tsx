import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { TextChatTab } from './TextChatTab';
import { useChatStore } from '@/stores/chatStore';
import * as chatService from '@/lib/services/chatService';
import { DEFAULT_TEXT_PARAMS, DEFAULT_MEMORY_CONFIG } from '@lofiaistudio/shared';
import { axeViolations, describeViolations } from '@/test/axe';
import type { ChatStreamCallbacks, ChatStreamRequest } from '@/lib/services/chatService';
import type { Agent } from '@lofiaistudio/shared';

vi.mock('@/lib/services/chatService', () => ({
  openChatStream: vi.fn(),
  saveChatMessage: vi.fn(async () => {}),
  fetchChatSessionIds: vi.fn(async () => []),
  fetchSessionMessages: vi.fn(async () => []),
  createChatSession: vi.fn(async () => {}),
  updateChatMessage: vi.fn(async () => {}),
  deleteChatMessage: vi.fn(async () => {}),
  searchChatMessages: vi.fn(async () => []),
}));

vi.mock('@/lib/queries/models', () => ({
  useModels: () => ({ data: [] }),
}));

vi.mock('@/stores', () => ({
  useModelStore: (selector: (state: unknown) => unknown) =>
    selector({
      selectedModel: { text: 'gemma3' },
      // Provider-first selection: chat sends this alongside the model id so the
      // server can't resolve the model on the wrong runtime.
      selectedProvider: { text: 'ollama' },
      // Load-progress indicator in the chat area reads the text model list.
    }),
}));

const pushToast = vi.fn();

const collectionsActions = vi.hoisted(() => ({
  createEntity: vi.fn(async (c: string, p: unknown) => ({ id: 'e1', ...(p as object) })),
  updateEntity: vi.fn(async (c: string, id: string, p: unknown) => ({ id, ...(p as object) })),
  deleteEntity: vi.fn(async () => undefined),
  runWorkflow: vi.fn(async () => ({})),
  runTask: vi.fn(async () => ({})),
  refreshCollections: vi.fn(),
}));

vi.mock('@/lib/queries/collections', () => ({
  useCollection: () => ({ data: [] }),
  useWorkflowRuns: () => ({ data: [] }),
  useUsers: () => ({ data: [] }),
  ...collectionsActions,
}));

vi.mock('@/stores/orchestrationStore', () => ({
  useOrchestrationStore: (selector: (state: unknown) => unknown) => selector({ agents: [] as Agent[], pushToast }),
}));

const mocked = vi.mocked(chatService);

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
});

function streamCall(index = 0): { request: ChatStreamRequest; callbacks: ChatStreamCallbacks } {
  const call = mocked.openChatStream.mock.calls[index];
  return { request: call[0] as ChatStreamRequest, callbacks: call[1] as ChatStreamCallbacks };
}

function submit(text: string) {
  const textarea = screen.getByPlaceholderText('Type a message... (@ to mention an agent)');
  fireEvent.change(textarea, { target: { value: text } });
  fireEvent.keyDown(textarea, { key: 'Enter', shiftKey: false });
}

describe('TextChatTab submit flow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useChatStore.setState({
      sessions: { s1: [] },
      currentSessionId: 's1',
      input: '',
      replyToId: null,
      contextDocs: [],
      systemPrompt: '',
      isGenerating: false,
      streamingContent: '',
      parameters: { ...DEFAULT_TEXT_PARAMS },
      memory: { ...DEFAULT_MEMORY_CONFIG, enabled: false, mode: 'window', windowSize: 50 },
    });
  });

  it('streams a reply end-to-end and persists user + finished assistant messages', async () => {
    render(<TextChatTab />);
    submit('Hello');

    const { request, callbacks } = streamCall();
    expect(mocked.openChatStream).toHaveBeenCalledTimes(1);
    expect(request.modelId).toBe('gemma3');
    // The chosen provider rides along so the server routes to the right runtime.
    expect(request.provider).toBe('ollama');
    expect(request.requestId).toBeTruthy();
    expect(request.messages.at(-1)).toEqual({ role: 'user', content: 'Hello' });
    expect(request.systemPrompt).toBeUndefined();

    let state = useChatStore.getState();
    expect(state.isGenerating).toBe(true);
    // Two messages: the persisted user message + the unpersisted empty
    // assistant placeholder that the stream fills in.
    expect(state.sessions.s1).toHaveLength(2);
    expect(state.sessions.s1[0]).toMatchObject({ role: 'user', content: 'Hello' });
    expect(state.sessions.s1[1]).toMatchObject({ id: request.requestId, role: 'assistant', content: '' });
    // The user message is persisted immediately; the placeholder is NOT
    // (it would otherwise be saved with '' content).
    expect(mocked.saveChatMessage).toHaveBeenCalledTimes(1);
    expect(mocked.saveChatMessage).toHaveBeenCalledWith('s1', expect.objectContaining({ content: 'Hello' }));

    act(() => {
      callbacks.onToken('He');
    });
    expect(useChatStore.getState().streamingContent).toBe('He');

    act(() => {
      callbacks.onToken('llo');
    });
    expect(useChatStore.getState().streamingContent).toBe('Hello');

    await act(async () => {
      callbacks.onComplete('Hello!');
    });

    state = useChatStore.getState();
    expect(state.isGenerating).toBe(false);
    expect(state.streamingContent).toBe('');
    expect(state.sessions.s1).toHaveLength(2);
    expect(state.sessions.s1[1]).toMatchObject({ id: request.requestId, role: 'assistant', content: 'Hello!' });
    // The finished assistant reply is persisted with its real content.
    expect(mocked.saveChatMessage).toHaveBeenCalledTimes(2);
    expect(mocked.saveChatMessage).toHaveBeenLastCalledWith(
      's1',
      expect.objectContaining({ id: request.requestId, content: 'Hello!' }),
    );
  });

  it('shows the streaming placeholder text while tokens arrive', () => {
    render(<TextChatTab />);
    submit('Hi');

    const { callbacks } = streamCall();
    act(() => {
      callbacks.onToken('par');
    });
    act(() => {
      callbacks.onToken('tial');
    });

    // The last assistant bubble renders the in-flight stream content.
    const bubble = screen.getByText(/partial/);
    expect(bubble).toBeTruthy();
  });

  it('removes the placeholder and toasts on a stream error', async () => {
    render(<TextChatTab />);
    submit('Hello');

    const { callbacks, request } = streamCall();
    await act(async () => {
      callbacks.onError('model exploded');
    });

    const state = useChatStore.getState();
    expect(state.isGenerating).toBe(false);
    // The empty assistant placeholder is gone; the user message stays.
    expect(state.sessions.s1.map((m) => m.id)).not.toContain(request.requestId);
    expect(state.sessions.s1).toHaveLength(1);
    // The server's error text is surfaced verbatim (not a generic message).
    expect(pushToast).toHaveBeenCalledWith('model exploded');
    // The placeholder was never persisted.
    expect(mocked.saveChatMessage).toHaveBeenCalledTimes(1);
  });

  it('disposes the in-flight stream when submitting again (stop)', () => {
    const dispose = vi.fn();
    mocked.openChatStream.mockReturnValueOnce(dispose);
    render(<TextChatTab />);
    submit('Hello');

    expect(useChatStore.getState().isGenerating).toBe(true);
    submit('ignored');
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(useChatStore.getState().isGenerating).toBe(false);
    // No second stream was opened.
    expect(mocked.openChatStream).toHaveBeenCalledTimes(1);
  });

  it('sends the memory config only as state — never as a fake system prompt or params.memory', () => {
    useChatStore.setState({
      memory: { ...DEFAULT_MEMORY_CONFIG, enabled: true, mode: 'window', windowSize: 50, summaryFrequency: 30 },
    });
    render(<TextChatTab />);
    submit('remember this');

    const { request } = streamCall();
    // Regression: the junk `[Memory: ...]` string used to be sent as the
    // literal system prompt — it must be absent entirely.
    expect(request.systemPrompt).toBeUndefined();
    // Regression: params.memory used to be sent but the server never read it.
    expect((request.params as Record<string, unknown>).memory).toBeUndefined();
  });

  it('prepends the system prompt when one is set', () => {
    useChatStore.setState({ systemPrompt: 'You are a pirate.' });
    render(<TextChatTab />);
    submit('hello');

    expect(streamCall().request.systemPrompt).toBe('You are a pirate.');
  });

  it('does not submit an empty message', () => {
    render(<TextChatTab />);
    submit('   ');
    expect(mocked.openChatStream).not.toHaveBeenCalled();
    expect(useChatStore.getState().sessions.s1).toHaveLength(0);
  });

  it('has no accessibility violations', async () => {
    render(<TextChatTab />);

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
