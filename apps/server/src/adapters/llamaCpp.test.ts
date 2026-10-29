import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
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

  describe('with a bundled root', () => {
    /** A second root holding the same GGUF header under a different name. */
    function bundledRoot(): string {
      const bundled = mkdtempSync(join(tmpdir(), 'llamacpp-bundled-test-'));
      const header = Buffer.alloc(16);
      header.write('GGUF', 0, 'ascii');
      header.writeUInt32LE(3, 4);
      writeFileSync(join(bundled, 'Bundled-Default-Q4_K_M.gguf'), header);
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
      const header = Buffer.alloc(8);
      header.write('GGUF', 0, 'ascii');
      writeFileSync(join(bundled, 'Qwen2.5-0.5B-Instruct-Q4_K_M.gguf'), header);
      const adapter = new LlamaCppAdapter(dir, [bundled]);

      const models = await adapter.getModels();
      const ids = models.map((model) => model.id);

      expect(ids.filter((id) => id === 'Qwen2.5-0.5B-Instruct-Q4_K_M.gguf')).toHaveLength(1);
      // …and the one listed is the primary copy, which is the larger of the two headers.
      const match = models.find((model) => model.id === 'Qwen2.5-0.5B-Instruct-Q4_K_M.gguf');
      expect(match?.metadata?.fileSize).toBe(32);
    });
  });
});
