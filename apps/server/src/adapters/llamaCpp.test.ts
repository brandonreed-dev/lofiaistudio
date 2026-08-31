import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { LlamaCppAdapter } from './llamaCpp.js';

describe('LlamaCppAdapter', () => {
  let dir: string;

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'llamacpp-adapter-test-'));
    // A tiny minimal GGUF header so the scanner recognizes the file.
    const header = Buffer.alloc(32);
    header.write('GGUF', 0, 'ascii');
    header.writeUInt32LE(3, 4);
    writeFileSync(join(dir, 'Qwen2.5-0.5B-Instruct-Q4_K_M.gguf'), header);
  });

  afterAll(() => {
    try {
      const { rmSync } = require('fs');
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
    expect(model.metadata?.fileSize).toBe(32);
  });

  it('reports an empty model list when the directory is empty', async () => {
    const adapter = new LlamaCppAdapter(join(dir, 'nope'));
    const models = await adapter.getModels();
    expect(models).toEqual([]);
  });

  it('connect() reflects model availability and getStatus matches', async () => {
    const adapter = new LlamaCppAdapter(dir);
    const connected = await adapter.connect();
    expect(connected).toBe(true);
    const status = await adapter.getStatus();
    expect(status.type).toBe('llama-cpp');
    expect(status.models).toHaveLength(1);
  });
});