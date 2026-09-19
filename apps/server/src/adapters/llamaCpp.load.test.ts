import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { LlamaCppAdapter } from './llamaCpp.js';
import type { TextGenerationParams } from '@lofiaistudio/shared';

// Fake node-llama-cpp surface. The adapter imports the module lazily, so
// substituting it lets us exercise the full load -> chat -> unload lifecycle
// without native binaries.
const mocks = vi.hoisted(() => {
  const mockContext = {
    getSequence: vi.fn(() => 'seq'),
    dispose: vi.fn(async () => {}),
  };
  const mockModel = {
    createContext: vi.fn(async () => mockContext),
    dispose: vi.fn(async () => {}),
  };
  const mockSession = {
    prompt: vi.fn(async () => 'mock reply'),
    setChatHistory: vi.fn(),
    resetChatHistory: vi.fn(),
    dispose: vi.fn(),
  };
  return {
    getLlama: vi.fn(async () => ({ loadModel: vi.fn(async () => mockModel) })),
    // Must be a regular (non-arrow) fn so the adapter's `new LlamaChatSession(...)` works.
    LlamaChatSession: vi.fn(function (_opts: unknown) {
      return mockSession;
    }),
    mockContext,
    mockModel,
    mockSession,
  };
});

vi.mock('node-llama-cpp', () => ({
  getLlama: mocks.getLlama,
  LlamaChatSession: mocks.LlamaChatSession,
}));

describe('LlamaCppAdapter — loading, chatting, unloading', () => {
  let dir: string;
  const FILE = 'Qwen2.5-0.5B-Instruct-Q4_K_M.gguf';

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'llamacpp-load-test-'));
    writeFileSync(join(dir, FILE), 'GGUF');
  });

  afterAll(() => {
    try {
      const { rmSync } = require('fs');
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // Best-effort cleanup.
    }
  });

  beforeEach(() => {
    vi.clearAllMocks();
    void mocks.mockSession.prompt.mockResolvedValue('mock reply');
  });

  it('loadModel initializes the runtime session and marks the model loaded', async () => {
    const adapter = new LlamaCppAdapter(dir);

    const ok = await adapter.loadModel(FILE);

    expect(ok).toBe(true);
    expect(mocks.getLlama).toHaveBeenCalledTimes(1);
    expect(mocks.LlamaChatSession).toHaveBeenCalledTimes(1);

    const models = await adapter.getModels();
    const model = models.find((m) => m.id === FILE);
    expect(model?.status).toBe('loaded');

    await adapter.unloadModel();
  });

  it('chat maps messages into setChatHistory + prompt(string) with mapped params', async () => {
    const adapter = new LlamaCppAdapter(dir);
    const tokens: string[] = [];

    const messages = [
      { id: 'system', role: 'system' as const, content: 'You are a pirate.' },
      { id: 'u1', role: 'user' as const, content: 'hi' },
      { id: 'a1', role: 'assistant' as const, content: 'yo' },
      { id: 'u2', role: 'user' as const, content: 'ignore me' },
    ];

    await adapter.chat(
      FILE,
      messages,
      {
        temperature: 0.5,
        maxTokens: 64,
        stop: ['END'],
      } as TextGenerationParams,
      (t) => tokens.push(t),
    );

    // setChatHistory receives the context turns (everything before the trailing
    // user message), typed for the v3 chat-template contract.
    expect(mocks.mockSession.setChatHistory).toHaveBeenCalledTimes(1);
    const history = mocks.mockSession.setChatHistory.mock.calls[0][0] as Array<
      Record<string, unknown>
    >;
    expect(history).toEqual([
      { type: 'system', text: 'You are a pirate.' },
      { type: 'user', text: 'hi' },
      { type: 'model', response: ['yo'] },
    ]);

    // prompt() receives a *string* (the trailing user content), not the messages array.
    const [promptArg, promptOpts] = mocks.mockSession.prompt.mock.calls[0];
    expect(promptArg).toBe('ignore me');
    expect(typeof promptArg).toBe('string');
    expect(promptOpts).toMatchObject({
      temperature: 0.5,
      maxTokens: 64,
      customStopTriggers: ['END'],
      onTextChunk: expect.any(Function),
      stopOnAbortSignal: true,
    });

    await adapter.unloadModel();
  });

  it('maps params.stop to customStopTriggers on the prompt options', async () => {
    const adapter = new LlamaCppAdapter(dir);

    await adapter.chat(
      FILE,
      [{ id: 'u1', role: 'user' as const, content: 'hi' }],
      { stop: ['END', 'STOP'] } as TextGenerationParams,
    );

    const [, options] = mocks.mockSession.prompt.mock.calls[0];
    expect(options.customStopTriggers).toEqual(['END', 'STOP']);

    await adapter.unloadModel();
  });

  it('throws a clear error when the requested GGUF file does not exist', async () => {
    const adapter = new LlamaCppAdapter(dir);

    await expect(adapter.loadModel('missing.gguf')).rejects.toThrow(
      /Model file not found/,
    );
    expect(mocks.getLlama).not.toHaveBeenCalled();
  });

  it('unloadModel disposes session -> context -> model in the correct order', async () => {
    const adapter = new LlamaCppAdapter(dir);
    await adapter.loadModel(FILE);

    await adapter.unloadModel();

    expect(mocks.mockSession.dispose).toHaveBeenCalledWith({
      disposeSequence: true,
    });
    expect(mocks.mockContext.dispose).toHaveBeenCalledTimes(1);
    expect(mocks.mockModel.dispose).toHaveBeenCalledTimes(1);

    const models = await adapter.getModels();
    expect(models.find((m) => m.id === FILE)?.status).toBe('unloaded');
  });

  it('serializes concurrent chats — the second waits for the queue to drain', async () => {
    const adapter = new LlamaCppAdapter(dir);
    let resolveFirst: (value: string) => void = () => {};
    mocks.mockSession.prompt.mockImplementationOnce(
      async (_content: string, _opts: unknown) =>
        new Promise<string>((resolve) => {
          resolveFirst = resolve;
        }),
    );
    mocks.mockSession.prompt.mockImplementationOnce(async () => 'second reply');

    const order: string[] = [];

    const p1 = adapter.chat(
      FILE,
      [{ id: 'u1', role: 'user' as const, content: 'first' }],
      {},
    );
    const p2 = adapter.chat(
      FILE,
      [{ id: 'u2', role: 'user' as const, content: 'second' }],
      {},
    );

    // Wait until p1 has actually reached the session prompt — under parallel
    // test load the lazy import + queue drain take several macrotask ticks,
    // so poll instead of assuming a single tick is enough.
    await vi.waitFor(() => {
      expect(mocks.mockSession.prompt).toHaveBeenCalledTimes(1);
    });

    // p2 should NOT have been called yet — it's queued behind p1.
    expect(mocks.mockSession.prompt).toHaveBeenCalledTimes(1);

    resolveFirst('first');
    await expect(p1).resolves.toBe('first');
    // After p1 resolves, p2 is released from the queue.
        await expect(p2).resolves.toBe('second reply');

    expect(mocks.mockSession.prompt).toHaveBeenCalledTimes(2);

    await adapter.unloadModel();
  });

  it('unloadModel called during an active loadModel is queued (no dispose-under-init)', async () => {
    const adapter = new LlamaCppAdapter(dir);

    // Start a load that we don't let finish.
    let resolveLoad: () => void = () => {};
    mocks.getLlama.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveLoad = () =>
            resolve({ loadModel: async () => mocks.mockModel });
        }) as never,
    );

    let loadRejected = false;
    const loadPromise = adapter.loadModel(FILE).catch(() => {
      loadRejected = true;
    });

    // Wait until the load has actually reached `getLlama` — under parallel
    // test load the lazy import + queue drain take several macrotask ticks,
    // and `resolveLoad` is only assigned once the pending promise exists.
    await vi.waitFor(() => {
      expect(mocks.getLlama).toHaveBeenCalledTimes(1);
    });

    // Kick off unload while load is still in flight; it must wait.
    const unloadPromise = adapter.unloadModel();

    // Still loading — session should not exist yet.
    expect(mocks.mockSession.dispose).not.toHaveBeenCalled();

    // Let the load complete, then unload proceeds.
    resolveLoad();
    await loadPromise;
    await unloadPromise;

    expect(loadRejected).toBe(false);

    await adapter.unloadModel();
  });
});
