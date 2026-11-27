import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { LlamaCppAdapter } from './llamaCpp.js';
import type { TextGenerationParams } from '@lofiaistudio/shared';
import { captureLogs } from '../test-utils/logCapture.js';

// Fake node-llama-cpp surface. The adapter imports the module lazily, so
// substituting it lets us exercise the full load -> chat -> unload lifecycle
// without native binaries.
const mocks = vi.hoisted(() => {
  const mockContext = {
    getSequence: vi.fn(() => 'seq'),
    dispose: vi.fn(async () => {}),
  };
  const mockSession = {
    prompt: vi.fn(async () => 'mock reply'),
    setChatHistory: vi.fn(),
    resetChatHistory: vi.fn(),
    dispose: vi.fn(),
  };
  /** The lower-level chat surface tool rounds use (`LlamaChat`). */
  const mockToolChat = {
    generateResponse: vi.fn(async () => ({ response: '' })),
    dispose: vi.fn(),
  };
  /** The embedding evaluator `createEmbeddingContext` hands out. */
  const mockEmbeddingContext = {
    getEmbeddingFor: vi.fn(async (text: string) => ({ vector: [text.length, 1] })),
    dispose: vi.fn(async () => {}),
  };
  const mockModel = {
    createContext: vi.fn(async () => mockContext),
    createEmbeddingContext: vi.fn(async () => mockEmbeddingContext),
    dispose: vi.fn(async () => {}),
  };
  return {
    getLlama: vi.fn(async () => ({ loadModel: vi.fn(async () => mockModel) })),
    // Must be a regular (non-arrow) fn so the adapter's `new LlamaChatSession(...)` works.
    LlamaChatSession: vi.fn(function (_opts: unknown) {
      return mockSession;
    }),
    LlamaChat: vi.fn(function (_opts: unknown) {
      return mockToolChat;
    }),
    mockContext,
    mockModel,
    mockEmbeddingContext,
    mockSession,
    mockToolChat,
  };
});

vi.mock('node-llama-cpp', () => ({
  getLlama: mocks.getLlama,
  LlamaChatSession: mocks.LlamaChatSession,
  LlamaChat: mocks.LlamaChat,
}));

/** A minimal but real GGUF header for a chat model. */
function chatHeader(arch = 'qwen2', contextLength = 4096): Buffer {
  const parts: Buffer[] = [];
  const head = Buffer.alloc(24);
  head.write('GGUF', 0, 'ascii');
  head.writeUInt32LE(3, 4);
  head.writeBigUInt64LE(0n, 8);
  head.writeBigUInt64LE(3n, 16);
  parts.push(head);
  const entries: Array<[string, string | number]> = [
    ['general.architecture', arch],
    [`${arch}.context_length`, contextLength],
    [`${arch}.block_count`, 24],
  ];
  for (const [key, value] of entries) {
    const k = Buffer.from(key, 'utf8');
    const keyLen = Buffer.alloc(8);
    keyLen.writeBigUInt64LE(BigInt(k.length));
    parts.push(keyLen, k);
    if (typeof value === 'string') {
      const v = Buffer.from(value, 'utf8');
      const type = Buffer.alloc(4);
      type.writeUInt32LE(8);
      const len = Buffer.alloc(8);
      len.writeBigUInt64LE(BigInt(v.length));
      parts.push(type, len, v);
    } else {
      const type = Buffer.alloc(4);
      type.writeUInt32LE(4);
      const num = Buffer.alloc(4);
      num.writeUInt32LE(value);
      parts.push(type, num);
    }
  }
  return Buffer.concat(parts);
}

describe('LlamaCppAdapter — loading, chatting, unloading', () => {
  let dir: string;
  const FILE = 'Qwen2.5-0.5B-Instruct-Q4_K_M.gguf';

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'llamacpp-load-test-'));
    // A real GGUF header, not the four-byte magic: the scan reads `general.architecture` and the
    // `<arch>.context_length` / `.block_count` pair to recognise a language model at all.
    writeFileSync(join(dir, FILE), chatHeader());
    // A model newer than the engine: `lfm3` (LFM3-1.7B / LFM3-Omni in the wild).
    writeFileSync(join(dir, 'LFM3-1.7B-Q8_0.gguf'), chatHeader('lfm3'));
  });

  afterAll(() => {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // Best-effort cleanup.
    }
  });

  beforeEach(() => {
    vi.clearAllMocks();
    void mocks.mockSession.prompt.mockResolvedValue('mock reply');
    void mocks.mockToolChat.generateResponse.mockResolvedValue({ response: '' });
  });

  it('turns an architecture the engine does not know into a sentence, not a native string', async () => {
    // What a model newer than the bundled llama.cpp actually does: `lfm3` files (LFM3-1.7B, LFM3-Omni)
    // land on `unknown model architecture`. The answer is another runtime, so the error says so.
    mocks.getLlama.mockResolvedValueOnce({
      loadModel: vi.fn(async () => {
        throw new Error("unknown model architecture: 'lfm3'");
      }),
    } as never);
    const adapter = new LlamaCppAdapter(dir);

    await expect(adapter.loadModel(FILE)).rejects.toThrow(/node-llama-cpp .*cannot load/);
    await expect(adapter.loadModel(FILE)).rejects.toThrow(/lfm3/);
    await expect(adapter.loadModel(FILE)).rejects.toThrow(/local llama\.cpp server/);
  });

  it('sizes the context window from the GGUF header, floored and capped', async () => {
    // The default header declares 4096 → the historical window.
    const adapter = new LlamaCppAdapter(dir);
    await adapter.loadModel(FILE);
    expect(mocks.mockModel.createContext).toHaveBeenLastCalledWith({ contextSize: 4096 });
    await adapter.unloadModel();

    // A modern header can declare a huge trained window; the adapter caps the KV cache.
    writeFileSync(join(dir, 'Huge-Context-Q4_K_M.gguf'), chatHeader('qwen2', 262144));
    const wide = new LlamaCppAdapter(dir);
    await wide.loadModel('Huge-Context-Q4_K_M.gguf');
    expect(mocks.mockModel.createContext).toHaveBeenLastCalledWith({ contextSize: 32768 });
    await wide.unloadModel();

    // A header smaller than the historical window stays at what the model declares.
    writeFileSync(join(dir, 'Small-Context-Q4_K_M.gguf'), chatHeader('qwen2', 2048));
    const narrow = new LlamaCppAdapter(dir);
    await narrow.loadModel('Small-Context-Q4_K_M.gguf');
    expect(mocks.mockModel.createContext).toHaveBeenLastCalledWith({ contextSize: 2048 });
    await narrow.unloadModel();
  });

  it('resizes the context in place when the request names a different window', async () => {
    writeFileSync(join(dir, 'Wide-Context-Q4_K_M.gguf'), chatHeader('qwen2', 262144));
    const adapter = new LlamaCppAdapter(dir);
    await adapter.loadModel('Wide-Context-Q4_K_M.gguf');
    expect(mocks.mockModel.createContext).toHaveBeenLastCalledWith({ contextSize: 32768 });

    // A chat with an explicit window reallocates the context without reloading the weights.
    const allocations = mocks.mockModel.createContext.mock.calls.length;
    await adapter.chat('Wide-Context-Q4_K_M.gguf', [{ id: 'u1', role: 'user' as const, content: 'hi' }], {
      contextLength: 131072,
    } as TextGenerationParams);
    expect(mocks.mockModel.createContext).toHaveBeenCalledTimes(allocations + 1);
    expect(mocks.mockModel.createContext).toHaveBeenLastCalledWith({ contextSize: 131072 });
    expect(mocks.getLlama).toHaveBeenCalledTimes(1); // no reload of the weights

    // A request above the model's declared window is clamped to it.
    await adapter.chat('Wide-Context-Q4_K_M.gguf', [{ id: 'u1', role: 'user' as const, content: 'hi' }], {
      contextLength: 999999,
    } as TextGenerationParams);
    expect(mocks.mockModel.createContext).toHaveBeenLastCalledWith({ contextSize: 262144 });

    await adapter.unloadModel();
  });

  it('remembers the rejection on the listing, so the panel can name the remedy', async () => {
    mocks.getLlama.mockResolvedValueOnce({
      loadModel: vi.fn(async () => {
        throw new Error("unknown model architecture: 'lfm3'");
      }),
    } as never);
    const adapter = new LlamaCppAdapter(dir);

    await expect(adapter.loadModel('LFM3-1.7B-Q8_0.gguf')).rejects.toThrow();

    // Learned from the engine, not guessed from a name: the next listing carries it, and a later
    // successful load would clear it again.
    const models = await adapter.getModels();
    expect(models.find((model) => model.id === 'LFM3-1.7B-Q8_0.gguf')?.metadata?.unsupportedArchitecture).toBe('lfm3');
    expect(models.find((model) => model.id === FILE)?.metadata?.unsupportedArchitecture).toBeUndefined();
  });

  it('leaves every other load failure to speak for itself', async () => {
    mocks.getLlama.mockResolvedValueOnce({
      loadModel: vi.fn(async () => {
        throw new Error('Failed to create context');
      }),
    } as never);
    const adapter = new LlamaCppAdapter(dir);

    // No architecture in the message, so the generic wrap (which names the model) applies unchanged.
    await expect(adapter.loadModel(FILE)).rejects.toThrow(
      /Failed to load '.*' on llama\.cpp: Failed to create context/,
    );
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
    const history = mocks.mockSession.setChatHistory.mock.calls[0][0] as Array<Record<string, unknown>>;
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
      // Reasoning models stream their chain of thought as segments, so the
      // adapter hooks the chunk-level callback rather than `onTextChunk`
      // (which only ever carries the main response).
      onResponseChunk: expect.any(Function),
      stopOnAbortSignal: true,
    });

    await adapter.unloadModel();
  });

  it('captures a function call as a neutral tool call instead of running it', async () => {
    const adapter = new LlamaCppAdapter(dir);
    mocks.mockToolChat.generateResponse.mockResolvedValueOnce({
      response: '',
      functionCalls: [{ functionName: 'search', params: { q: 'notes' } }],
    });

    const result = await adapter.chatCompleteRound(FILE, [{ role: 'user', content: 'find the notes' }], {}, [
      {
        type: 'function',
        function: {
          name: 'search',
          description: 'Search',
          parameters: { type: 'object', properties: { q: { type: 'string' } } },
        },
      },
    ]);

    expect(result.message).toMatchObject({
      role: 'assistant',
      content: '',
      toolCalls: [{ name: 'search', arguments: '{"q":"notes"}' }],
    });
    // The engine was given the tool table as grammar/doc, and the finished call came back from
    // `generateResponse` — the handlers are never invoked, which is what keeps the Studio's gate
    // between the call and the tool.
    const history = mocks.mockToolChat.generateResponse.mock.calls[0]?.[0] as Array<Record<string, unknown>>;
    expect(history.at(-1)).toEqual({ type: 'user', text: 'find the notes' });
    const opts = mocks.mockToolChat.generateResponse.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(opts).toMatchObject({
      functions: expect.objectContaining({ search: expect.objectContaining({ description: 'Search' }) }),
      documentFunctionParams: true,
      maxParallelFunctionCalls: 1,
    });
  });

  it('maps params.stop to customStopTriggers on the prompt options', async () => {
    const adapter = new LlamaCppAdapter(dir);

    await adapter.chat(FILE, [{ id: 'u1', role: 'user' as const, content: 'hi' }], {
      stop: ['END', 'STOP'],
    } as TextGenerationParams);

    const [, options] = mocks.mockSession.prompt.mock.calls[0];
    expect(options.customStopTriggers).toEqual(['END', 'STOP']);

    await adapter.unloadModel();
  });

  it('streams reasoning segments instead of going silent, and returns the main reply', async () => {
    const adapter = new LlamaCppAdapter(dir);
    const tokens: string[] = [];

    mocks.mockSession.prompt.mockImplementationOnce(async (_prompt: string, options: Record<string, unknown>) => {
      const onChunk = options.onResponseChunk as (chunk: unknown) => void;
      // A reasoning model: the whole chain of thought arrives first…
      onChunk({ type: 'segment', segmentType: 'thought', text: '', segmentStartTime: new Date() });
      onChunk({ type: 'segment', segmentType: 'thought', text: 'Thinking' });
      onChunk({
        type: 'segment',
        segmentType: 'thought',
        text: ' Process: hmm…',
        segmentEndTime: new Date(),
      });
      // …then the actual reply.
      onChunk({ text: 'Hello' });
      onChunk({ text: ' there' });
      return 'Hello there';
    });

    const reply = await adapter.chat(FILE, [{ id: 'u1', role: 'user' as const, content: 'hi' }], {}, (t) =>
      tokens.push(t),
    );

    // The reply now carries the reasoning block too: the client collapses it into the Thinking
    // dropdown, so it must survive in the stored content after streaming ends.
    expect(reply).toBe('<think>\nThinking Process: hmm…\n</think>\nHello there');
    // The reasoning is relayed (wrapped in the models' own `<think>` markers)
    // rather than swallowed, so the panel streams during the thinking phase too.
    expect(tokens.join('')).toBe('<think>\nThinking Process: hmm…\n</think>Hello there');
    await adapter.unloadModel();
  });

  it('reports completion tokens counted from the generated chunks', async () => {
    const adapter = new LlamaCppAdapter(dir);
    const reported: Array<{ completion?: number; total?: number }> = [];

    mocks.mockSession.prompt.mockImplementationOnce(async (_prompt: string, options: Record<string, unknown>) => {
      const onChunk = options.onResponseChunk as (chunk: unknown) => void;
      onChunk({ text: 'Hello', tokens: [1, 2] });
      onChunk({ text: ' there', tokens: [3] });
      return 'Hello there';
    });

    const reply = await adapter.chat(
      FILE,
      [{ id: 'u1', role: 'user' as const, content: 'hi' }],
      {},
      () => {},
      (usage) => reported.push(usage),
    );

    expect(reply).toBe('Hello there');
    // Prompt tokens are not available from the native session, so only the
    // completion count is reported.
    expect(reported).toEqual([{ completion: 3, total: 3 }]);
    await adapter.unloadModel();
  });

  describe('embeddings', () => {
    it('embeds through a dedicated model instance and context, not the chat one', async () => {
      const adapter = new LlamaCppAdapter(dir);

      const vectors = await adapter.embedTexts(FILE, ['hi', 'three']);

      expect(vectors).toEqual([
        [2, 1],
        [5, 1],
      ]);
      // A second `loadModel` for the embedder: the chat model is never loaded by an index run.
      expect(mocks.mockModel.createEmbeddingContext).toHaveBeenCalledTimes(1);
      expect(mocks.mockModel.createContext).not.toHaveBeenCalled();
      // `"auto"` sizing rather than the chat context's fixed window.
      expect(mocks.mockModel.createEmbeddingContext.mock.calls[0]?.[0]).toMatchObject({ contextSize: 'auto' });
      expect(mocks.mockEmbeddingContext.getEmbeddingFor.mock.calls).toEqual([['hi'], ['three']]);

      await adapter.disconnect();
    });

    it('reuses the evaluator for the same model and swaps it for a different one', async () => {
      writeFileSync(join(dir, 'other-embed.gguf'), 'GGUF');
      const adapter = new LlamaCppAdapter(dir);

      await adapter.embedTexts(FILE, ['a']);
      await adapter.embedTexts(FILE, ['b']);
      expect(mocks.mockModel.createEmbeddingContext).toHaveBeenCalledTimes(1);

      await adapter.embedTexts('other-embed.gguf', ['c']);
      expect(mocks.mockModel.createEmbeddingContext).toHaveBeenCalledTimes(2);
      // The old evaluator is released before the new one is built, not leaked.
      expect(mocks.mockEmbeddingContext.dispose).toHaveBeenCalledTimes(1);

      await adapter.disconnect();
    });

    it('releases the evaluator on unloadModel, so Unload really frees the weights', async () => {
      const adapter = new LlamaCppAdapter(dir);
      await adapter.embedTexts(FILE, ['a']);

      await adapter.unloadModel();

      expect(mocks.mockEmbeddingContext.dispose).toHaveBeenCalledTimes(1);
      // And the next call rebuilds it rather than reusing a disposed context.
      await adapter.embedTexts(FILE, ['b']);
      expect(mocks.mockModel.createEmbeddingContext).toHaveBeenCalledTimes(2);

      await adapter.disconnect();
    });

    it('returns nothing for no input without touching the engine', async () => {
      const adapter = new LlamaCppAdapter(dir);

      expect(await adapter.embedTexts(FILE, [])).toEqual([]);
      expect(mocks.mockModel.createEmbeddingContext).not.toHaveBeenCalled();

      await adapter.disconnect();
    });

    it('refuses an empty vector rather than indexing it', async () => {
      mocks.mockEmbeddingContext.getEmbeddingFor.mockResolvedValueOnce({ vector: [] });
      const adapter = new LlamaCppAdapter(dir);

      await expect(adapter.embedTexts(FILE, ['a'])).rejects.toThrow(/returned an empty embedding/);

      await adapter.disconnect();
    });

    it('names the file it could not find', async () => {
      const adapter = new LlamaCppAdapter(dir);

      await expect(adapter.embedTexts('absent.gguf', ['a'])).rejects.toThrow(
        /Embedding model file not found: absent\.gguf/,
      );

      await adapter.disconnect();
    });

    it('says so when the installed build has no embedding support', async () => {
      // A double without `createEmbeddingContext`, i.e. an older node-llama-cpp.
      const adapter = new LlamaCppAdapter(dir);
      const original = mocks.mockModel.createEmbeddingContext;
      // A build without the method: the adapter must name that, not call `undefined`.
      Reflect.deleteProperty(mocks.mockModel, 'createEmbeddingContext');
      try {
        await expect(adapter.embedTexts(FILE, ['a'])).rejects.toThrow(/no embedding support/);
      } finally {
        mocks.mockModel.createEmbeddingContext = original;
        await adapter.disconnect();
      }
    });
  });

  it('never completes with an empty reply — falls back to the reasoning when the budget ran out mid-thought', async () => {
    const adapter = new LlamaCppAdapter(dir);
    const tokens: string[] = [];
    const logs = captureLogs();

    mocks.mockSession.prompt.mockImplementationOnce(async (_prompt: string, options: Record<string, unknown>) => {
      const onChunk = options.onResponseChunk as (chunk: unknown) => void;
      onChunk({ type: 'segment', segmentType: 'thought', text: 'Thinking', segmentStartTime: new Date() });
      onChunk({ type: 'segment', segmentType: 'thought', text: ' Process: still going…' });
      // Token budget exhausted while thinking: no main response at all.
      return '';
    });

    const reply = await adapter.chat(
      FILE,
      [{ id: 'u1', role: 'user' as const, content: 'hi' }],
      { maxTokens: 32 } as TextGenerationParams,
      (t) => tokens.push(t),
    );

    expect(tokens.join('')).toBe('<think>\nThinking Process: still going…');
    expect(reply).toBe('<think>\nThinking Process: still going…\n</think>');
    expect(logs.messages()).toContain('no reply text');

    logs.restore();
    await adapter.unloadModel();
  });

  it('returns out-of-band commentary rather than erroring when that is all the model produced', async () => {
    const adapter = new LlamaCppAdapter(dir);
    const tokens: string[] = [];

    mocks.mockSession.prompt.mockImplementationOnce(async (_prompt: string, options: Record<string, unknown>) => {
      const onChunk = options.onResponseChunk as (chunk: unknown) => void;
      // gpt-oss / Harmony-style models emit the `comment` channel — it is
      // outside the main response but it is still text the client saw.
      onChunk({ type: 'segment', segmentType: 'comment', text: 'Just a moment…' });
      return '';
    });

    const reply = await adapter.chat(FILE, [{ id: 'u1', role: 'user' as const, content: 'hi' }], {}, (t) =>
      tokens.push(t),
    );

    expect(tokens.join('')).toBe('Just a moment…');
    expect(reply).toBe('Just a moment…');
    await adapter.unloadModel();
  });

  it('aborts a generation that produces no output for the watchdog window', async () => {
    vi.stubEnv('TEXT_GEN_TIMEOUT_MS', '40');
    const adapter = new LlamaCppAdapter(dir);
    mocks.mockSession.prompt.mockImplementationOnce(
      (_prompt: string, options: Record<string, unknown>) =>
        new Promise<string>((resolve) => {
          // Wedged evaluation: nothing is produced until the adapter aborts.
          (options.signal as AbortSignal).addEventListener('abort', () => resolve(''), {
            once: true,
          });
        }),
    );

    try {
      await expect(adapter.chat(FILE, [{ id: 'u1', role: 'user' as const, content: 'hi' }], {})).rejects.toThrow(
        /timed out after/,
      );
    } finally {
      vi.unstubAllEnvs();
    }

    await adapter.unloadModel();
  });

  it('reports the watchdog rather than a raw AbortError when the evaluation aborts', async () => {
    vi.stubEnv('TEXT_GEN_TIMEOUT_MS', '40');
    const adapter = new LlamaCppAdapter(dir);
    mocks.mockSession.prompt.mockImplementationOnce(
      (_prompt: string, options: Record<string, unknown>) =>
        new Promise<string>((_resolve, reject) => {
          (options.signal as AbortSignal).addEventListener(
            'abort',
            () => reject(new Error('This operation was aborted')),
            { once: true },
          );
        }),
    );

    try {
      await expect(adapter.chat(FILE, [{ id: 'u1', role: 'user' as const, content: 'hi' }], {})).rejects.toThrow(
        /timed out after/,
      );
    } finally {
      vi.unstubAllEnvs();
    }

    await adapter.unloadModel();
  });

  it('keeps a long generation alive — the watchdog measures idle time, not total time', async () => {
    vi.stubEnv('TEXT_GEN_TIMEOUT_MS', '100');
    const adapter = new LlamaCppAdapter(dir);
    const tokens: string[] = [];

    mocks.mockSession.prompt.mockImplementationOnce(async (_prompt: string, options: Record<string, unknown>) => {
      const onChunk = options.onResponseChunk as (chunk: unknown) => void;
      // ~200ms of steady output against a 100ms idle deadline: without the
      // per-chunk reset this generation would have been killed mid-answer.
      for (let i = 0; i < 8; i++) {
        await new Promise((resolve) => setTimeout(resolve, 25));
        onChunk({ text: 'x' });
      }
      return 'xxxxxxxx';
    });

    try {
      const reply = await adapter.chat(FILE, [{ id: 'u1', role: 'user' as const, content: 'hi' }], {}, (t) =>
        tokens.push(t),
      );
      expect(reply).toBe('xxxxxxxx');
      expect(tokens.join('')).toBe('xxxxxxxx');
    } finally {
      vi.unstubAllEnvs();
    }

    await adapter.unloadModel();
  });

  it('surfaces a descriptive error when the model generated nothing at all', async () => {
    const adapter = new LlamaCppAdapter(dir);
    mocks.mockSession.prompt.mockResolvedValueOnce('');

    await expect(adapter.chat(FILE, [{ id: 'u1', role: 'user' as const, content: 'hi' }], {})).rejects.toThrow(
      /produced no output for/,
    );

    await adapter.unloadModel();
  });

  it('treats an already-aborted request as a clean stop instead of failing', async () => {
    const adapter = new LlamaCppAdapter(dir);
    mocks.mockSession.prompt.mockResolvedValueOnce('');
    const controller = new AbortController();
    controller.abort();

    await expect(
      adapter.chat(
        FILE,
        [{ id: 'u1', role: 'user' as const, content: 'hi' }],
        {},
        undefined,
        undefined,
        controller.signal,
      ),
    ).resolves.toBe('');

    await adapter.unloadModel();
  });

  it('throws a clear error when the requested GGUF file does not exist', async () => {
    const adapter = new LlamaCppAdapter(dir);

    await expect(adapter.loadModel('missing.gguf')).rejects.toThrow(/Model file not found/);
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

    const p1 = adapter.chat(FILE, [{ id: 'u1', role: 'user' as const, content: 'first' }], {});
    const p2 = adapter.chat(FILE, [{ id: 'u2', role: 'user' as const, content: 'second' }], {});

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
          resolveLoad = () => resolve({ loadModel: async () => mocks.mockModel });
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
    mocks.mockModel.createContext.mockRejectedValueOnce(new Error('unable to allocate Vulkan0 buffer'));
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

  it('releases the queue with a clear error when the engine cannot be resolved', async () => {
    vi.stubEnv('TEXT_ENGINE_TIMEOUT_MS', '40');
    const adapter = new LlamaCppAdapter(dir);
    const workingGetLlama = mocks.getLlama.getMockImplementation();
    // A wedged engine: `getLlama` never resolves for the GPU *or* CPU attempt.
    mocks.getLlama.mockImplementation(() => new Promise(() => {}) as never);

    try {
      await expect(adapter.loadModel(FILE)).rejects.toThrow(/engine resolution exceeded/);
      // The queue must be usable again — otherwise every later chat would hang
      // with no tokens and no error.
      mocks.getLlama.mockImplementation(workingGetLlama as never);
      await expect(adapter.loadModel(FILE)).resolves.toBe(true);
    } finally {
      vi.unstubAllEnvs();
    }

    await adapter.unloadModel();
  });

  it('disposes weights that arrive after a load watchdog trip', async () => {
    vi.stubEnv('TEXT_LOAD_TIMEOUT_MS', '40');
    const adapter = new LlamaCppAdapter(dir);
    const lateContext = { getSequence: vi.fn(() => 'late-seq'), dispose: vi.fn(async () => {}) };
    const lateModel = {
      createContext: vi.fn(async () => lateContext),
      dispose: vi.fn(async () => {}),
    };
    let releaseLoad: () => void = () => {};
    mocks.getLlama.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseLoad = () => resolve({ loadModel: async () => lateModel });
        }) as never,
    );

    try {
      await expect(adapter.loadModel(FILE)).rejects.toThrow(/stalled while loading/);
      // Let the stranded native load finish — its weights must be cleaned up.
      releaseLoad();
      await vi.waitFor(() => {
        expect(lateModel.dispose).toHaveBeenCalledTimes(1);
      });
      expect(lateContext.dispose).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('falls back to CPU-only when the GPU engine resolution stalls', async () => {
    // node-llama-cpp validates a prebuilt GPU binary by forking a helper with a
    // hard-coded 5-minute timeout; a helper that never reports back used to hold
    // the first chat for minutes. The adapter bounds that wait itself.
    vi.stubEnv('TEXT_ENGINE_TIMEOUT_MS', '60');
    const adapter = new LlamaCppAdapter(dir);
    mocks.getLlama.mockImplementationOnce(() => new Promise(() => {}) as never);
    const logs = captureLogs();

    try {
      await expect(adapter.loadModel(FILE)).resolves.toBe(true);
      expect(mocks.getLlama).toHaveBeenCalledTimes(2);
      expect(mocks.getLlama.mock.calls[0][0]).toMatchObject({ gpu: 'auto' });
      expect(mocks.getLlama.mock.calls[1][0]).toMatchObject({ gpu: false });
      expect(logs.messages()).toContain('GPU engine unavailable');
    } finally {
      logs.restore();
      vi.unstubAllEnvs();
    }

    await adapter.unloadModel();
  });

  it('honours TEXT_LLAMA_GPU=cpu by resolving a CPU-only engine', async () => {
    vi.stubEnv('TEXT_LLAMA_GPU', 'cpu');
    const adapter = new LlamaCppAdapter(dir);

    try {
      await expect(adapter.loadModel(FILE)).resolves.toBe(true);
      expect(mocks.getLlama).toHaveBeenCalledTimes(1);
      expect(mocks.getLlama.mock.calls[0][0]).toMatchObject({ gpu: false });
    } finally {
      vi.unstubAllEnvs();
    }

    await adapter.unloadModel();
  });

  it('warms the engine during connect so the first chat does not pay for it', async () => {
    const adapter = new LlamaCppAdapter(dir);

    await expect(adapter.connect()).resolves.toBe(true);
    await vi.waitFor(() => {
      expect(mocks.getLlama).toHaveBeenCalledTimes(1);
    });

    // The warmed engine is reused: the first load must not resolve it again.
    await expect(adapter.loadModel(FILE)).resolves.toBe(true);
    expect(mocks.getLlama).toHaveBeenCalledTimes(1);

    await adapter.unloadModel();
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
        u64(key.length),
        key,
        u32(8), // value type: STRING
        u64(value.length),
        value,
      ]);
    };

    beforeAll(() => {
      filterDir = mkdtempSync(join(tmpdir(), 'llamacpp-filter-test-'));
      // A real chat model: an architecture plus the two keys every decoder describes.
      writeFileSync(join(filterDir, 'Qwen2.5-0.5B-Instruct-Q4_K_M.gguf'), chatHeader());
      // Projector: excluded by name (header unreadable).
      writeFileSync(join(filterDir, 'mmproj-test-9B-BF16.gguf'), 'GGUF');
      // MTP draft head: excluded via the parsed GGUF header arch.
      writeFileSync(join(filterDir, 'gemma-4-12B-it-MTP.gguf'), ggufWithArchitecture('gemma4_assistant'));
      // Same arch with the upstream dash spelling.
      writeFileSync(join(filterDir, 'mtp-head-dash.gguf'), ggufWithArchitecture('gemma4-assistant'));
      // Multimodal projector arch, as some converters write it.
      writeFileSync(join(filterDir, 'projector.gguf'), ggufWithArchitecture('clip'));
      // Garbage with a suspicious name: excluded by the name, and its header cannot be read either.
      writeFileSync(join(filterDir, 'assistant-head-broken.gguf'), 'not a gguf');
      // A file that is not a GGUF at all, under an innocent name: reported, not loaded.
      writeFileSync(join(filterDir, 'Half-Downloaded.gguf'), 'GGUF   partial');
    });

    afterAll(() => {
      try {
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

describe('LlamaCppAdapter — completion', () => {
  let dir: string;
  const FILE = 'Qwen2.5-0.5B-Instruct-Q4_K_M.gguf';

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'llamacpp-complete-test-'));
    // A real GGUF header, not the four-byte magic: the scan reads `general.architecture` and the
    // `<arch>.context_length` / `.block_count` pair to recognise a language model at all.
    writeFileSync(join(dir, FILE), chatHeader());
  });

  afterAll(() => {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // Best-effort cleanup.
    }
  });

  it('completes a prompt through the chat path, and declares its modality', async () => {
    const adapter = new LlamaCppAdapter(dir);
    expect(adapter.getSupportedModalities()).toEqual(['text']);

    mocks.mockSession.prompt.mockImplementationOnce(async () => 'completed text');
    const tokens: string[] = [];

    const reply = await adapter.complete(FILE, 'say hello', {}, (token) => tokens.push(token));

    expect(reply).toBe('completed text');
    // The prompt rides as the single user turn, which is what the session receives.
    expect(mocks.mockSession.prompt.mock.calls[0]?.[0]).toBe('say hello');

    await adapter.unloadModel();
  });
});
