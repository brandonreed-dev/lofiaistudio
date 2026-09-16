import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { LlamaCppAdapter } from './llamaCpp.js';

// Fake node-llama-cpp surface. The adapter imports the module lazily, so
// substituting it lets us exercise the full load → chat → unload lifecycle
// without native binaries.
const mocks = vi.hoisted(() => {
  const mockContext = { getSequence: vi.fn(() => 'seq'), dispose: vi.fn(async () => {}) };
  const mockModel = { createContext: vi.fn(async () => mockContext), dispose: vi.fn(async () => {}) };
  const mockSession = { prompt: vi.fn(async () => 'mock reply') };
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

  it('chat auto-loads the model and streams through the session with mapped messages/params', async () => {
    const adapter = new LlamaCppAdapter(dir);
    const tokens: string[] = [];

    const messages = [
      { id: 'system', role: 'system', content: 'You are a pirate.', timestamp: new Date() },
      { id: 'u1', role: 'user', content: 'hi', timestamp: new Date() },
      { id: 'a1', role: 'assistant', content: 'yo', timestamp: new Date() },
      { id: 'u2', role: 'user', content: 'ignore me', timestamp: new Date() },
    ];

    await adapter.chat(FILE, messages as never, { temperature: 0.5, maxTokens: 64 }, (t) => tokens.push(t));

    const [promptMessages, options] = mocks.mockSession.prompt.mock.calls[0];
    expect(promptMessages).toEqual([
      { role: 'system', content: 'You are a pirate.' },
      { role: 'user', content: 'hi' },
      { role: 'assistant', content: 'yo' },
      { role: 'user', content: 'ignore me' },
    ]);
    expect(options).toMatchObject({
      temperature: 0.5,
      maxTokens: 64,
      onTextChunk: expect.any(Function),
    });
    // onTextChunk is exercised by the engine; the session resolves the reply.
    await adapter.unloadModel();
  });

  it('throws a clear error when the requested GGUF file does not exist', async () => {
    const adapter = new LlamaCppAdapter(dir);

    await expect(adapter.loadModel('missing.gguf')).rejects.toThrow(/Model file not found/);
    expect(mocks.getLlama).not.toHaveBeenCalled();
  });

  it('unloadModel disposes the context and model and reports the model unloaded', async () => {
    const adapter = new LlamaCppAdapter(dir);
    await adapter.loadModel(FILE);

    await adapter.unloadModel();

    expect(mocks.mockContext.dispose).toHaveBeenCalledTimes(1);
    expect(mocks.mockModel.dispose).toHaveBeenCalledTimes(1);

    const models = await adapter.getModels();
    expect(models.find((m) => m.id === FILE)?.status).toBe('unloaded');
  });
});