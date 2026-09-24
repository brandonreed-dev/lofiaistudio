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

  it('chat with no prior context resets history instead of setChatHistory([])', async () => {
    const adapter = new LlamaCppAdapter(dir);

    // A fresh chat has a single trailing user message → empty context turns.
    // `setChatHistory([])` poisons some chat wrappers (every prompt then
    // returns ""), so the adapter must use resetChatHistory() here.
    await adapter.chat(FILE, [{ id: 'u1', role: 'user' as const, content: 'hi' }], {});

    expect(mocks.mockSession.setChatHistory).not.toHaveBeenCalled();
    expect(mocks.mockSession.resetChatHistory).toHaveBeenCalledTimes(1);
    await adapter.unloadModel();
  });

  it('falls back to CPU-only inference when the GPU load runs out of memory', async () => {
    mocks.mockModel.createContext.mockRejectedValueOnce(
      new Error('unable to allocate Vulkan0 buffer')
    );
    const adapter = new LlamaCppAdapter(dir);

    const ok = await adapter.loadModel(FILE);

    expect(ok).toBe(true);
    // First attempt on GPU, then a CPU-only retry.
    expect(mocks.getLlama).toHaveBeenCalledTimes(2);
    expect(mocks.getLlama.mock.calls[0][0]).toMatchObject({ gpu: 'auto' });
    expect(mocks.getLlama.mock.calls[1][0]).toMatchObject({ gpu: false });
    await adapter.unloadModel();
  });

  it('does not fall back to CPU for non-memory load errors', async () => {
    mocks.mockModel.createContext.mockRejectedValueOnce(new Error('Failed to create context'));
    const adapter = new LlamaCppAdapter(dir);

    await expect(adapter.loadModel(FILE)).rejects.toThrow(/Failed to load '.*' on llama.cpp/);
    expect(mocks.getLlama).toHaveBeenCalledTimes(1);
  });

  describe('model discovery filtering (mmproj / MTP draft heads)', () => {
    let filterDir: string;

    /** Minimal parseable GGUF header carrying `general.architecture`. */
    const ggufWithArchitecture = (architecture: string): Buffer => {
      const u32 = (v: number) => {
        const b = Buffer.alloc(4);
        b.writeUInt32LE(v);
        return b;
      };
      const u64 = (v: number) => {
        const b = Buffer.alloc(8);
        b.writeBigUInt64LE(BigInt(v));
        return b;
      };
      const key = Buffer.from('general.architecture', 'utf8');
      const value = Buffer.from(architecture, 'utf8');
      return Buffer.concat([
        Buffer.from('GGUF', 'ascii'),
        u32(3), // version
        u64(0), // tensor count
        u64(1), // kv count
        u64(key.length), key,
        u32(8), // value type: STRING
        u64(value.length), value,
      ]);
    };

    beforeAll(() => {
      filterDir = mkdtempSync(join(tmpdir(), 'llamacpp-filter-test-'));
      // Normal model: truncated header (unreadable) but a clean name.
      writeFileSync(join(filterDir, 'Qwen2.5-0.5B-Instruct-Q4_K_M.gguf'), 'GGUF');
      // Projector: excluded by name (header unreadable).
      writeFileSync(join(filterDir, 'mmproj-test-9B-BF16.gguf'), 'GGUF');
      // MTP draft head: excluded via the parsed GGUF header arch.
      writeFileSync(join(filterDir, 'gemma-4-12B-it-MTP.gguf'), ggufWithArchitecture('gemma4_assistant'));
      // Same arch with the upstream dash spelling.
      writeFileSync(join(filterDir, 'mtp-head-dash.gguf'), ggufWithArchitecture('gemma4-assistant'));
      // Multimodal projector arch, as some converters write it.
      writeFileSync(join(filterDir, 'projector.gguf'), ggufWithArchitecture('clip'));
      // Garbage content with a suspicious name: still excluded (name fallback).
      writeFileSync(join(filterDir, 'assistant-head-broken.gguf'), 'not a gguf');
    });

    afterAll(() => {
      try {
        const { rmSync } = require('fs');
        rmSync(filterDir, { recursive: true, force: true });
      } catch {
        // Best-effort cleanup.
      }
    });

    it('lists only standalone chat models', async () => {
      const adapter = new LlamaCppAdapter(filterDir);
      const ids = (await adapter.getModels()).map((m) => m.id);

      expect(ids).toEqual(['Qwen2.5-0.5B-Instruct-Q4_K_M.gguf']);
      await adapter.disconnect();
    });
  });
});
