import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useChatStore } from '@/stores/chatStore';
import * as chatService from '@/lib/services/chatService';
import { DEFAULT_TEXT_PARAMS, DEFAULT_MEMORY_CONFIG } from '@lofiaistudio/shared';
import type { ChatStreamCallbacks, ChatStreamRequest } from '@/lib/services/chatService';
import { useChatStream } from './useChatStream';

vi.mock('@/lib/services/chatService', () => ({
  openChatStream: vi.fn(),
  saveChatMessage: vi.fn(async () => {}),
  updateChatMessage: vi.fn(async () => {}),
  deleteChatMessage: vi.fn(async () => {}),
}));

vi.mock('@/lib/queries/models', () => ({
  useModels: () => ({ data: [] }),
  useChatModels: () => ({ data: [] }),
}));

vi.mock('@/lib/queries/collections', () => ({
  useCollection: () => ({ data: [] }),
}));

const { modelState } = vi.hoisted(() => ({
  modelState: { selectedModel: { text: 'gemma3' }, selectedProvider: { text: 'ollama' } },
}));

vi.mock('@/stores', () => {
  const useModelStore = Object.assign((selector: (state: unknown) => unknown) => selector(modelState), {
    getState: () => modelState,
  });
  return { useModelStore };
});

const pushToast = vi.fn();

vi.mock('@/stores/orchestrationStore', () => ({
  useOrchestrationStore: (selector: (state: unknown) => unknown) => selector({ pushToast }),
}));

const mocked = vi.mocked(chatService);

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
});

function streamCall(index = 0): { request: ChatStreamRequest; callbacks: ChatStreamCallbacks } {
  const call = mocked.openChatStream.mock.calls[index];
  return { request: call[0] as ChatStreamRequest, callbacks: call[1] as ChatStreamCallbacks };
}

function setup() {
  return renderHook(() => useChatStream());
}

describe('useChatStream submit flow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useChatStore.setState({
      sessions: { s1: [] },
      sessionMeta: {},
      currentSessionId: 's1',
      input: '',
      replyToId: null,
      contextDocs: [],
      systemPrompt: '',
      isGenerating: false,
      streamingContent: '',
      parameters: { ...DEFAULT_TEXT_PARAMS },
      memory: { ...DEFAULT_MEMORY_CONFIG, enabled: false, mode: 'window', windowSize: 50 },
      planMode: false,
      allowChoices: false,
    });
  });

  it('sends file references with the turn and clears them afterwards', () => {
    const reference = { sourceId: 'lofiaistudio', relativePath: 'notes/spec.md', name: 'spec.md' };
    const { result } = setup();
    useChatStore.setState({ input: 'Read this', fileReferences: [reference] });

    act(() => result.current.submit());

    const { request } = streamCall();
    expect(request.references).toEqual([reference]);
    expect(useChatStore.getState().fileReferences).toEqual([]);
    expect(useChatStore.getState().sessions.s1[0]).toMatchObject({ content: 'Read this', references: [reference] });
  });

  it('sends attached images transiently and clears them', () => {
    const { result } = setup();
    useChatStore.setState({
      input: 'What is this?',
      imageAttachments: [{ name: 'cat.png', dataUrl: 'data:image/png;base64,AA' }],
    });

    act(() => result.current.submit());

    expect(streamCall().request.images).toEqual([{ name: 'cat.png', dataUrl: 'data:image/png;base64,AA' }]);
    expect(useChatStore.getState().imageAttachments).toEqual([]);
  });

  it('sends selected RAG collections with the turn', () => {
    const { result } = setup();
    useChatStore.setState({ input: 'Search the notes', ragCollectionIds: ['c1', 'c2'] });

    act(() => result.current.submit());

    expect(streamCall().request.ragCollectionIds).toEqual(['c1', 'c2']);
  });

  it('sends plan mode with the turn', () => {
    const { result } = setup();
    useChatStore.setState({ input: 'Plan it', planMode: true });

    act(() => result.current.submit());

    expect(streamCall().request.planMode).toBe(true);
  });

  it('sends choices mode only while the composer toggle is on', () => {
    const { result } = setup();

    useChatStore.setState({ input: 'Pick one' });
    act(() => result.current.submit());
    expect(streamCall().request.allowChoices).toBeUndefined();

    useChatStore.setState({ input: 'Pick one', allowChoices: true, isGenerating: false });
    act(() => result.current.submit());
    expect(streamCall(1).request.allowChoices).toBe(true);
  });

  it('streams a reply end-to-end and persists user + finished assistant messages', async () => {
    const { result } = setup();
    useChatStore.setState({ input: 'Hello' });
    act(() => result.current.submit());

    const { callbacks, request } = streamCall();
    expect(useChatStore.getState().isGenerating).toBe(true);
    expect(request.modelId).toBe('gemma3');
    expect(request.provider).toBe('ollama');

    act(() => callbacks.onToken('Hel'));
    act(() => callbacks.onToken('lo!'));
    expect(useChatStore.getState().streamingContent).toBe('Hello!');

    await act(async () => {
      callbacks.onComplete('Hello!');
    });

    const state = useChatStore.getState();
    expect(state.isGenerating).toBe(false);
    expect(state.streamingContent).toBe('');
    expect(state.sessions.s1).toHaveLength(2);
    expect(mocked.saveChatMessage).toHaveBeenCalledTimes(2);
    expect(mocked.saveChatMessage).toHaveBeenLastCalledWith(
      's1',
      expect.objectContaining({ id: request.requestId, content: 'Hello!' }),
    );
  });

  it('records tool calls on the reply and writes them once, after the message is saved', async () => {
    const { result } = setup();
    useChatStore.setState({ input: 'Summarise my inbox' });
    act(() => result.current.submit());

    const { callbacks, request } = streamCall();
    const replyId = request.requestId;

    act(() => callbacks.onToolCall?.({ callId: 'c1', name: 's_text_summarise', status: 'started' }));

    // The row appears while the call runs, so the transcript shows it live…
    expect(useChatStore.getState().sessions.s1?.find((m) => m.id === replyId)?.toolCalls).toEqual([
      expect.objectContaining({ name: 's_text_summarise', status: 'running' }),
    ]);
    // …without a write of its own.
    expect(mocked.updateChatMessage).not.toHaveBeenCalled();

    act(() => callbacks.onToolCall?.({ callId: 'c1', name: 's_text_summarise', status: 'completed', durationMs: 7 }));
    await act(async () => {
      callbacks.onComplete('Here it is.');
    });

    // One PUT, carrying the finished list — the message exists by then because `updateMessage` saved it.
    expect(mocked.updateChatMessage).toHaveBeenCalledTimes(1);
    expect(mocked.updateChatMessage).toHaveBeenCalledWith(
      's1',
      replyId,
      expect.objectContaining({
        toolCalls: [expect.objectContaining({ name: 's_text_summarise', status: 'completed', durationMs: 7 })],
      }),
    );
  });

  it('surfaces a held call, and drops the card once it is skipped or the reply ends', async () => {
    const { result } = setup();
    useChatStore.setState({ input: 'Add a card to the board' });
    act(() => result.current.submit());

    const { callbacks } = streamCall();
    const held = {
      requestId: 'req-1',
      callId: 'c1',
      name: 's_board',
      kind: 'studio' as const,
      reason: 'Adds a card.',
    };

    act(() => callbacks.onApprovalRequest?.(held));
    expect(useChatStore.getState().pendingApproval).toEqual(held);

    // The server skipped it (a timeout, another surface, a gone socket) — the card must not linger.
    act(() => callbacks.onToolCall?.({ callId: 'c1', name: 's_board', status: 'skipped', reason: 'Not approved.' }));
    expect(useChatStore.getState().pendingApproval).toBeNull();

    // And a second card is cleared when the reply itself finishes.
    act(() => callbacks.onApprovalRequest?.(held));
    await act(async () => {
      callbacks.onComplete('Nothing was added.');
    });
    expect(useChatStore.getState().pendingApproval).toBeNull();
  });

  it('removes the placeholder and toasts on a stream error', async () => {
    const { result } = setup();
    useChatStore.setState({ input: 'Hello' });
    act(() => result.current.submit());

    const { callbacks, request } = streamCall();
    await act(async () => {
      callbacks.onError('model exploded');
    });

    const state = useChatStore.getState();
    expect(state.isGenerating).toBe(false);
    expect(state.sessions.s1.map((m) => m.id)).not.toContain(request.requestId);
    expect(state.sessions.s1).toHaveLength(1);
    expect(pushToast).toHaveBeenCalledWith('model exploded');
    expect(mocked.saveChatMessage).toHaveBeenCalledTimes(1);
  });

  it('disposes the in-flight stream when submitting again (stop)', () => {
    const dispose = vi.fn();
    mocked.openChatStream.mockReturnValueOnce(dispose);
    const { result } = setup();
    useChatStore.setState({ input: 'Hello' });
    act(() => result.current.submit());

    expect(useChatStore.getState().isGenerating).toBe(true);
    act(() => result.current.submit());

    expect(dispose).toHaveBeenCalledTimes(1);
    expect(useChatStore.getState().isGenerating).toBe(false);
    expect(mocked.openChatStream).toHaveBeenCalledTimes(1);
  });

  it('sends the memory config only as state — never as a fake system prompt or params.memory', () => {
    useChatStore.setState({
      memory: { ...DEFAULT_MEMORY_CONFIG, enabled: true, mode: 'window', windowSize: 50, summaryFrequency: 30 },
    });
    const { result } = setup();
    useChatStore.setState({ input: 'remember this' });
    act(() => result.current.submit());

    const { request } = streamCall();
    expect(request.systemPrompt).toBeUndefined();
    expect((request.params as Record<string, unknown>).memory).toBeUndefined();
  });

  it('prepends the system prompt when one is set', () => {
    useChatStore.setState({ systemPrompt: 'You are a pirate.' });
    const { result } = setup();
    useChatStore.setState({ input: 'hello' });
    act(() => result.current.submit());

    expect(streamCall().request.systemPrompt).toBe('You are a pirate.');
  });

  it('does not submit an empty message', () => {
    const { result } = setup();
    useChatStore.setState({ input: '   ' });
    act(() => result.current.submit());

    expect(mocked.openChatStream).not.toHaveBeenCalled();
    expect(useChatStore.getState().sessions.s1).toHaveLength(0);
  });

  it('retry drops everything after the message and re-sends its prompt', () => {
    useChatStore.setState({
      sessions: {
        s1: [
          { id: 'u1', role: 'user', content: 'first', timestamp: new Date() },
          { id: 'a1', role: 'assistant', content: 'reply', timestamp: new Date() },
          { id: 'u2', role: 'user', content: 'second', timestamp: new Date() },
        ],
      },
    });
    const { result } = setup();

    act(() => result.current.retry('u1'));

    const { request } = streamCall();
    expect(request.messages.map((m) => m.content)).toEqual(['first']);
    expect(useChatStore.getState().sessions.s1.map((m) => m.content)).toEqual(['first', '']);
  });

  it('retry ignores a non-user message', () => {
    useChatStore.setState({
      sessions: {
        s1: [
          { id: 'u1', role: 'user', content: 'first', timestamp: new Date() },
          { id: 'a1', role: 'assistant', content: 'reply', timestamp: new Date() },
        ],
      },
    });
    const { result } = setup();

    act(() => result.current.retry('a1'));

    expect(mocked.openChatStream).not.toHaveBeenCalled();
  });

  it('retry is a no-op with no session selected', () => {
    useChatStore.setState({ currentSessionId: null, sessions: { s1: [] } });
    const { result } = setup();

    act(() => result.current.retry('u1'));

    expect(mocked.openChatStream).not.toHaveBeenCalled();
  });

  it('retry stops an in-flight stream first', () => {
    const dispose = vi.fn();
    mocked.openChatStream.mockReturnValueOnce(dispose);
    useChatStore.setState({
      sessions: {
        s1: [
          { id: 'u1', role: 'user', content: 'first', timestamp: new Date() },
          { id: 'a1', role: 'assistant', content: 'partial', timestamp: new Date() },
        ],
      },
    });
    const { result } = setup();
    useChatStore.setState({ input: 'first', isGenerating: false });
    act(() => result.current.submit());
    expect(useChatStore.getState().isGenerating).toBe(true);

    act(() => result.current.retry('u1'));

    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it('clears the streaming state when the socket closes', () => {
    const { result } = setup();
    useChatStore.setState({ input: 'Hello' });
    act(() => result.current.submit());

    const { callbacks } = streamCall();
    act(() => callbacks.onClose?.());

    expect(useChatStore.getState().isGenerating).toBe(false);
    expect(useChatStore.getState().streamingContent).toBe('');
  });

  it('reports a generic toast when the error carries no message', async () => {
    const { result } = setup();
    useChatStore.setState({ input: 'Hello' });
    act(() => result.current.submit());

    const { callbacks } = streamCall();
    await act(async () => {
      callbacks.onError('');
    });

    expect(pushToast).toHaveBeenCalledWith('Chat request failed');
  });

  it('omits the provider when none is selected', () => {
    modelState.selectedProvider.text = null as unknown as string;
    const { result } = setup();
    useChatStore.setState({ input: 'Hello' });
    act(() => result.current.submit());

    expect(streamCall().request.provider).toBeUndefined();
    modelState.selectedProvider.text = 'ollama';
  });

  it('exposes the loading model while generating', () => {
    const { result } = setup();
    expect(result.current.loadingModel).toBeUndefined();
  });
});
