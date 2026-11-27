import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { LlamaCppAdapter, parseGgufFacts } from './llamaCpp.js';

/**
 * Writes a minimal but **real** GGUF header: magic, version 3, no tensors, and the given metadata keys.
 *
 * The scan reads `general.architecture` and looks for `<arch>.context_length` / `.block_count` — that pair
 * is what separates a language model from a file that merely borrowed the GGUF container (`ggufRoles.ts`),
 * so a fixture without them is correctly not a chat model.
 */
function ggufHeader(entries: Array<[string, string | number]>): Buffer {
  const head = Buffer.alloc(24);
  head.write('GGUF', 0, 'ascii');
  head.writeUInt32LE(3, 4); // version
  head.writeBigUInt64LE(0n, 8); // tensor count
  head.writeBigUInt64LE(BigInt(entries.length), 16); // kv count
  const parts: Buffer[] = [head];
  for (const [key, value] of entries) {
    const k = Buffer.from(key, 'utf8');
    const keyLen = Buffer.alloc(8);
    keyLen.writeBigUInt64LE(BigInt(k.length));
    parts.push(keyLen, k);
    if (typeof value === 'string') {
      const v = Buffer.from(value, 'utf8');
      const type = Buffer.alloc(4);
      type.writeUInt32LE(8); // string
      const len = Buffer.alloc(8);
      len.writeBigUInt64LE(BigInt(v.length));
      parts.push(type, len, v);
    } else {
      const type = Buffer.alloc(4);
      type.writeUInt32LE(4); // uint32
      const num = Buffer.alloc(4);
      num.writeUInt32LE(value);
      parts.push(type, num);
    }
  }
  return Buffer.concat(parts);
}

/** A chat model's header: an architecture plus the two keys every decoder describes. */
function chatHeader(arch = 'llama', contextLength = 4096): Buffer {
  return ggufHeader([
    ['general.architecture', arch],
    [`${arch}.context_length`, contextLength],
    [`${arch}.block_count`, 24],
  ]);
}

describe('LlamaCppAdapter', () => {
  let dir: string;

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'llamacpp-adapter-test-'));
    writeFileSync(join(dir, 'Qwen2.5-0.5B-Instruct-Q4_K_M.gguf'), chatHeader());
  });

  afterAll(() => {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // Best-effort cleanup.
    }
  });

  it('scans the models directory and builds TextModel entries', async () => {
    const adapter = new LlamaCppAdapter(dir);
    const models = await adapter.getModels();
    expect(models).toHaveLength(1);
    const model = models[0];
    expect(model).toMatchObject({
      id: 'Qwen2.5-0.5B-Instruct-Q4_K_M.gguf',
      name: 'Qwen2.5-0.5B-Instruct-Q4_K_M',
      modality: 'text',
      runtime: 'llama-cpp',
      status: 'unloaded',
      supportsStreaming: true,
      source: 'huggingface',
    });
    expect(model.metadata?.quantization).toBe('Q4_K_M');
    expect(model.metadata?.fileSize).toBe(chatHeader().length);
  });

  it('reports an empty model list when the directory is empty', async () => {
    const adapter = new LlamaCppAdapter(join(dir, 'nope'));
    const models = await adapter.getModels();
    expect(models).toEqual([]);
  });

  it('reads the declared context length from the GGUF header', () => {
    expect(parseGgufFacts(chatHeader('llama', 8192)).contextLength).toBe(8192);
    expect(parseGgufFacts(chatHeader())).toMatchObject({ architecture: 'llama', hasLanguageModelKeys: true });
  });

  it('connect() reflects model availability and getStatus matches', async () => {
    const adapter = new LlamaCppAdapter(dir);
    const connected = await adapter.connect();
    expect(connected).toBe(true);
    const status = await adapter.getStatus();
    expect(status.type).toBe('llama-cpp');
    expect(status.models).toHaveLength(1);
  });

  describe('with a folder full of non-models', () => {
    /**
     * The state of one real install, reproduced: chat models, an embedder, a projector, two draft heads
     * and two diffusion models that were saved into `models/text` by another tool.
     *
     * This is the fixture that made `ggufRoles.ts` necessary — every one of these was previously listed as
     * a chat model or dropped without a word.
     */
    function messyRoot(): string {
      const root = mkdtempSync(join(tmpdir(), 'llamacpp-roles-test-'));
      const model = (arch: string) =>
        ggufHeader([
          ['general.architecture', arch],
          [`${arch}.context_length`, 8192],
          [`${arch}.block_count`, 28],
        ]);
      // Two chat models, one of which a projector and a draft head belong to.
      writeFileSync(join(root, 'gemma-4-E4B-it-qat-UD-Q4_K_XL.gguf'), model('gemma4'));
      writeFileSync(join(root, 'Qwen3.5-4b.gguf'), model('qwen35'));
      // An embedder and an LFM3 model (the latter is chat: whether the *engine* can load it is a separate
      // question, answered at load time).
      writeFileSync(join(root, 'embeddinggemma-2-Q8_0.gguf'), model('gemma-embedding2'));
      writeFileSync(join(root, 'LFM3-1.7B-Q8_0.gguf'), model('lfm3'));
      // Attachments: one projector for an installed model, one for a model that is not here, two MTP heads.
      writeFileSync(join(root, 'mmproj-gemma-4-E4B-it-BF16.gguf'), ggufHeader([['general.architecture', 'clip']]));
      writeFileSync(join(root, 'mmproj-Qwythos-9B-v2-BF16.gguf'), ggufHeader([['general.architecture', 'clip']]));
      writeFileSync(join(root, 'mtp-gemma-4-E4B-it-Q4_0.gguf'), model('gemma4-assistant'));
      writeFileSync(join(root, 'mtp-gemma-4-E4B-it-Q4_0-2.gguf'), model('gemma4-assistant'));
      // Files that only borrowed the container: a video model and an image model with no metadata at all.
      writeFileSync(join(root, 'Wan2.2-TI2V-5B-Q4_K_M.gguf'), ggufHeader([['general.architecture', 'wan']]));
      writeFileSync(
        join(root, 'qwen-image-2.1-Q4_K_M.gguf'),
        Buffer.from('GGUF\x03\x00\x00\x00' + '\0'.repeat(16), 'binary'),
      );
      return root;
    }

    it('lists the chat models and the embedder, and nothing else', async () => {
      const adapter = new LlamaCppAdapter(messyRoot());

      const ids = (await adapter.getModels()).map((model) => model.id);

      expect(ids.sort()).toEqual([
        'LFM3-1.7B-Q8_0.gguf',
        'Qwen3.5-4b.gguf',
        'embeddinggemma-2-Q8_0.gguf',
        'gemma-4-E4B-it-qat-UD-Q4_K_XL.gguf',
      ]);
    });

    it('marks the embedder so chat cannot offer it and the vector index can', async () => {
      const models = await new LlamaCppAdapter(messyRoot()).getModels();

      const embedder = models.find((model) => model.id === 'embeddinggemma-2-Q8_0.gguf');
      expect(embedder).toMatchObject({ type: 'embedding', modality: 'text' });
      expect(embedder?.supportsStreaming).toBeUndefined();
      expect(embedder?.metadata?.architecture).toBe('gemma-embedding2');

      const chat = models.find((model) => model.id === 'Qwen3.5-4b.gguf');
      expect(chat).toMatchObject({ type: 'chat', supportsStreaming: true });
      expect(chat?.metadata?.architecture).toBe('qwen35');
    });

    it('reports every non-model with the reason, and pairs the attachments it can', async () => {
      const status = await new LlamaCppAdapter(messyRoot()).getStatus();

      const excluded = status.excluded ?? [];
      expect(excluded.map((entry) => [entry.file, entry.role]).sort()).toEqual([
        ['Wan2.2-TI2V-5B-Q4_K_M.gguf', 'unknown'],
        ['mmproj-Qwythos-9B-v2-BF16.gguf', 'projector'],
        ['mmproj-gemma-4-E4B-it-BF16.gguf', 'projector'],
        ['mtp-gemma-4-E4B-it-Q4_0-2.gguf', 'draft'],
        ['mtp-gemma-4-E4B-it-Q4_0.gguf', 'draft'],
        ['qwen-image-2.1-Q4_K_M.gguf', 'unknown'],
      ]);

      // The projector and both draft heads belong to an installed model; the Qwythos one does not.
      const owned = excluded.find((entry) => entry.file === 'mmproj-gemma-4-E4B-it-BF16.gguf');
      expect(owned?.parentId).toBe('gemma-4-E4B-it-qat-UD-Q4_K_XL.gguf');
      expect(excluded.find((entry) => entry.file === 'mmproj-Qwythos-9B-v2-BF16.gguf')?.parentId).toBeUndefined();
      expect(excluded.find((entry) => entry.file === 'mtp-gemma-4-E4B-it-Q4_0.gguf')?.parentId).toBe(
        'gemma-4-E4B-it-qat-UD-Q4_K_XL.gguf',
      );

      // A diffusion model says so, in its own words, rather than \"failed to load\".
      expect(excluded.find((entry) => entry.file === 'Wan2.2-TI2V-5B-Q4_K_M.gguf')?.reason).toContain('wan');
    });

    it('hangs the projector and the draft head on the model they belong to', async () => {
      const models = await new LlamaCppAdapter(messyRoot()).getModels();

      const gemma = models.find((model) => model.id === 'gemma-4-E4B-it-qat-UD-Q4_K_XL.gguf');
      // Two draft heads exist; one is reported. What matters is that the model knows it has attachments
      // (the panel prints them, and a server command can include --mmproj).
      expect(gemma?.metadata?.mmprojFile).toBe('mmproj-gemma-4-E4B-it-BF16.gguf');
      expect(gemma?.metadata?.draftFile).toBe('mtp-gemma-4-E4B-it-Q4_0.gguf');

      const qwen = models.find((model) => model.id === 'Qwen3.5-4b.gguf');
      expect(qwen?.metadata?.mmprojFile).toBeUndefined();
      expect(qwen?.metadata?.draftFile).toBeUndefined();
    });
  });

  describe('with a bundled root', () => {
    /** A second root holding the same GGUF header under a different name. */
    function bundledRoot(): string {
      const bundled = mkdtempSync(join(tmpdir(), 'llamacpp-bundled-test-'));
      writeFileSync(join(bundled, 'Bundled-Default-Q4_K_M.gguf'), chatHeader());
      return bundled;
    }

    it('lists a model that lives only in the bundle', async () => {
      const adapter = new LlamaCppAdapter(dir, [bundledRoot()]);

      const ids = (await adapter.getModels()).map((model) => model.id);

      expect(ids).toContain('Qwen2.5-0.5B-Instruct-Q4_K_M.gguf');
      expect(ids).toContain('Bundled-Default-Q4_K_M.gguf');
    });

    it('marks a model that came from the bundle, and not the downloaded copy', async () => {
      // `bundled` is what lets the panel say where the weights came from and withhold Delete: the file
      // is real, but it is not the user's to remove.
      const bundled = bundledRoot();
      const adapter = new LlamaCppAdapter(dir, [bundled]);

      const models = await adapter.getModels();
      const downloaded = models.find((model) => model.id === 'Qwen2.5-0.5B-Instruct-Q4_K_M.gguf');
      const shipped = models.find((model) => model.id === 'Bundled-Default-Q4_K_M.gguf');

      expect(downloaded?.bundled).toBeUndefined();
      expect(shipped?.bundled).toBe(true);
    });

    it('lets the downloaded copy win when both roots hold the same file name', async () => {
      // The primary root is scanned first, and a name is listed once: a copy somebody downloaded
      // must shadow the shipped one, or a stale default would override their choice for ever.
      const bundled = bundledRoot();
      // Deliberately a *shorter* header than the primary copy, so "the bigger one won" is observable.
      writeFileSync(
        join(bundled, 'Qwen2.5-0.5B-Instruct-Q4_K_M.gguf'),
        ggufHeader([['general.architecture', 'llama']]),
      );
      const adapter = new LlamaCppAdapter(dir, [bundled]);

      const models = await adapter.getModels();
      const ids = models.map((model) => model.id);

      expect(ids.filter((id) => id === 'Qwen2.5-0.5B-Instruct-Q4_K_M.gguf')).toHaveLength(1);
      // …and the one listed is the primary copy, which is the larger of the two headers.
      const match = models.find((model) => model.id === 'Qwen2.5-0.5B-Instruct-Q4_K_M.gguf');
      expect(match?.metadata?.fileSize).toBe(chatHeader().length);
    });
  });

  describe('session sequencing and reasoning retention', () => {
    /** Private fields the adapter owns; the native engine is mocked out below. */
    type FakeToolChat = {
      generateResponse: ReturnType<typeof vi.fn>;
      dispose: ReturnType<typeof vi.fn>;
    };
    interface LlamaCppInternals {
      _module: {
        LlamaChatSession: new (options: Record<string, unknown>) => Record<string, unknown>;
        LlamaChat: new (options: { contextSequence: unknown }) => FakeToolChat;
      } | null;
      _activeModelId: string | null;
      _session: {
        dispose: ReturnType<typeof vi.fn>;
        prompt: ReturnType<typeof vi.fn>;
        setChatHistory: ReturnType<typeof vi.fn>;
        resetChatHistory: ReturnType<typeof vi.fn>;
      } | null;
      _context: { getSequence: ReturnType<typeof vi.fn>; dispose: ReturnType<typeof vi.fn> } | null;
    }

    const peek = (adapter: LlamaCppAdapter) => adapter as unknown as LlamaCppInternals;

    it('frees the chat session sequence for a tool round and rebuilds the session after', async () => {
      const adapter = new LlamaCppAdapter(dir);
      const sequence = { seq: 1 };
      const context = { getSequence: vi.fn(() => sequence), dispose: vi.fn(async () => {}) };
      const baseSession = { dispose: vi.fn(), prompt: vi.fn(), setChatHistory: vi.fn(), resetChatHistory: vi.fn() };
      const toolChat = {
        generateResponse: vi.fn(async () => ({ response: 'plain answer' })),
        dispose: vi.fn(),
      };
      // The adapter news one LlamaChat per round and rebuilds the plain-chat LlamaChatSession after.
      const createdToolChats: Array<Record<string, unknown>> = [];
      class FakeLlamaChat {
        constructor(options: Record<string, unknown>) {
          createdToolChats.push(options);
          return toolChat;
        }
      }
      class FakeLlamaChatSession {
        constructor(_options: Record<string, unknown>) {
          return baseSession;
        }
      }
      const adapterState = peek(adapter);
      adapterState._module = { LlamaChatSession: FakeLlamaChatSession, LlamaChat: FakeLlamaChat };
      adapterState._activeModelId = 'model.gguf';
      adapterState._context = context;
      adapterState._session = baseSession;

      const result = await adapter.chatCompleteRound('model.gguf', [{ role: 'user', content: 'Find the notes.' }], {}, [
        { type: 'function', function: { name: 'search', description: 'Search', parameters: { type: 'object' } } },
      ]);

      expect(result).toEqual({ message: { role: 'assistant', content: 'plain answer' }, streamed: false });
      // The base session released its sequence before the tool chat could take one — without
      // this the context has no sequence left and the round dies with "No sequences left".
      expect(baseSession.dispose).toHaveBeenCalledWith({ disposeSequence: true });
      expect(context.getSequence).toHaveBeenCalledTimes(2); // the tool chat, then the rebuild
      expect(createdToolChats[0]).toMatchObject({ contextSequence: sequence });
      expect(toolChat.generateResponse).toHaveBeenCalledTimes(1);
      const history = toolChat.generateResponse.mock.calls[0]?.[0] as Array<Record<string, unknown>>;
      expect(history.at(-1)).toEqual({ type: 'user', text: 'Find the notes.' });
      expect(toolChat.dispose).toHaveBeenCalledWith({ disposeSequence: true });
      // The plain-chat session is back in place for the next request.
      expect(peek(adapter)._session).toBe(baseSession);
    });

    it('streams the tool round reasoning live and keeps it in the reply', async () => {
      const adapter = new LlamaCppAdapter(dir);
      const sequence = { seq: 1 };
      const context = { getSequence: vi.fn(() => sequence), dispose: vi.fn(async () => {}) };
      const baseSession = { dispose: vi.fn(), prompt: vi.fn(), setChatHistory: vi.fn(), resetChatHistory: vi.fn() };
      const toolChat = {
        generateResponse: vi.fn(async (_history: unknown, options?: Record<string, unknown>) => {
          const onChunk = options?.['onResponseChunk'] as ((chunk: Record<string, unknown>) => void) | undefined;
          onChunk?.({ type: 'segment', segmentType: 'thought', text: 'weigh the options', segmentStartTime: 1 });
          onChunk?.({ type: 'segment', segmentType: 'thought', text: '', segmentEndTime: 1 });
          onChunk?.({ text: 'Go with A.' });
          return { response: 'Go with A.' };
        }),
        dispose: vi.fn(),
      };
      class FakeLlamaChat {
        constructor(_options: Record<string, unknown>) {
          return toolChat;
        }
      }
      class FakeLlamaChatSession {
        constructor(_options: Record<string, unknown>) {
          return baseSession;
        }
      }
      const adapterState = peek(adapter);
      adapterState._module = { LlamaChatSession: FakeLlamaChatSession, LlamaChat: FakeLlamaChat };
      adapterState._activeModelId = 'model.gguf';
      adapterState._context = context;
      adapterState._session = baseSession;

      const tokens: string[] = [];
      const result = await adapter.chatCompleteRound(
        'model.gguf',
        [{ role: 'user', content: 'Pick one' }],
        {},
        [{ type: 'function', function: { name: 'search', description: 'Search' } }],
        undefined,
        (token) => tokens.push(token),
      );

      // The reasoning streams while the round generates *and* rides inside the stored reply, so the
      // client's Thinking dropdown appears during the stream and survives completion.
      expect(result.message.content).toBe('<think>\nweigh the options\n</think>\nGo with A.');
      expect(result.streamed).toBe(true);
      expect(tokens.join('')).toBe('<think>\nweigh the options\n</think>Go with A.');
    });

    it('keeps the streamed chain of thought in the stored reply', async () => {
      const adapter = new LlamaCppAdapter(dir);
      const session = {
        prompt: vi.fn(async (_prompt: string, options?: Record<string, unknown>) => {
          const onChunk = options?.['onResponseChunk'] as ((chunk: Record<string, unknown>) => void) | undefined;
          onChunk?.({ type: 'segment', segmentType: 'thought', text: 'hmm', segmentStartTime: 1 });
          onChunk?.({ type: 'segment', segmentType: 'thought', text: '', segmentEndTime: 1 });
          onChunk?.({ text: 'reply text' });
          return '';
        }),
        setChatHistory: vi.fn(),
        resetChatHistory: vi.fn(),
      };
      const adapterState = peek(adapter);
      adapterState._activeModelId = 'model.gguf';
      adapterState._session = session;

      const tokens: string[] = [];
      const reply = await adapter.chat(
        'model.gguf',
        [{ id: 'u', role: 'user', content: 'hi', timestamp: new Date() }],
        {},
        (token) => tokens.push(token),
      );

      // The reasoning is part of the stored content, so the Thinking block stays available after
      // streaming ends instead of disappearing with the last token.
      expect(reply).toBe('<think>\nhmm\n</think>\nreply text');
      expect(tokens.join('')).toContain('<think>');
    });

    it('returns the plain reply when the model did not reason', async () => {
      const adapter = new LlamaCppAdapter(dir);
      const session = {
        prompt: vi.fn(async () => 'plain reply'),
        setChatHistory: vi.fn(),
        resetChatHistory: vi.fn(),
      };
      const adapterState = peek(adapter);
      adapterState._activeModelId = 'model.gguf';
      adapterState._session = session;

      await expect(
        adapter.chat('model.gguf', [{ id: 'u', role: 'user', content: 'hi', timestamp: new Date() }], {}),
      ).resolves.toBe('plain reply');
    });
  });
});
