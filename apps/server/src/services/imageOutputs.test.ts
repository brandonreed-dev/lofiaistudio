import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { persistImageOutputs, STUDIO_OUTPUT_URL_PREFIX } from './imageOutputs.js';

/**
 * The archiver writes into `LOFIAISTUDIO_CONFIG_DIR/outputs/images/...`, so
 * each test points that env var at a throwaway directory.
 */
describe('persistImageOutputs', () => {
  let root: string;
  const originalConfigDir = process.env.LOFIAISTUDIO_CONFIG_DIR;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'lofiaistudio-images-'));
    process.env.LOFIAISTUDIO_CONFIG_DIR = root;
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    if (originalConfigDir === undefined) delete process.env.LOFIAISTUDIO_CONFIG_DIR;
    else process.env.LOFIAISTUDIO_CONFIG_DIR = originalConfigDir;
    rmSync(root, { recursive: true, force: true });
    vi.unstubAllGlobals();
  });

  it('returns an empty list when there are no assets', async () => {
    const fetchImpl = vi.fn();
    await expect(persistImageOutputs([], { fetchImpl })).resolves.toEqual([]);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('downloads each asset into a per-generation folder and returns Studio URLs', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(new Uint8Array([1, 2, 3, 4]), { status: 200 }),
    );

    const urls = await persistImageOutputs(
      ['http://localhost:8188/view?filename=LoFi_AI_Studio_00007_.png&subfolder=&type=output'],
      { fetchImpl: fetchImpl as unknown as typeof fetch, seed: 42, now: new Date(2026, 0, 2, 3, 4, 5) },
    );

    expect(urls).toEqual([
      `${STUDIO_OUTPUT_URL_PREFIX}/images/20260102-030405-42/LoFi_AI_Studio_00007_.png`,
    ]);
    const written = join(root, 'outputs', 'images', '20260102-030405-42', 'LoFi_AI_Studio_00007_.png');
    expect(existsSync(written)).toBe(true);
    expect([...readFileSync(written)]).toEqual([1, 2, 3, 4]);
  });

  it('coerces an unknown extension to .png so the Storage panel categorises it', async () => {
    const fetchImpl = vi.fn(async () => new Response(new Uint8Array([0]), { status: 200 }));

    const [url] = await persistImageOutputs(
      ['http://localhost:8188/view?filename=image%20output.bin&type=output'],
      { fetchImpl: fetchImpl as unknown as typeof fetch },
    );

    expect(url.endsWith('image%20output.png')).toBe(true);
    const folders = readdirSync(join(root, 'outputs', 'images'));
    expect(readdirSync(join(root, 'outputs', 'images', folders[0]))).toEqual(['image output.png']);
  });

  it('keeps the original URL when an asset cannot be downloaded', async () => {
    const original = 'http://localhost:8188/view?filename=broken.png&type=output';
    const fetchImpl = vi.fn(async () => new Response('nope', { status: 404, statusText: 'Not Found' }));

    const urls = await persistImageOutputs([original], {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(urls).toEqual([original]);
    expect(existsSync(join(root, 'outputs', 'images'))).toBe(false);
  });
});
