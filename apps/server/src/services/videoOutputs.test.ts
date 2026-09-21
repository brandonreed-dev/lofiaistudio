import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { persistVideoOutputs, STUDIO_OUTPUT_URL_PREFIX } from './videoOutputs.js';

/**
 * The archiver writes into `LOFIAISTUDIO_CONFIG_DIR/outputs/videos/...`, so
 * each test points that env var at a throwaway directory.
 */
describe('persistVideoOutputs', () => {
  let root: string;
  const originalConfigDir = process.env.LOFIAISTUDIO_CONFIG_DIR;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'lofiaistudio-videos-'));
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
    await expect(persistVideoOutputs([], { fetchImpl })).resolves.toEqual([]);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('downloads each asset into a per-generation folder and returns Studio URLs', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(new Uint8Array([1, 2, 3, 4]), { status: 200 }),
    );

    const urls = await persistVideoOutputs(
      ['http://localhost:8188/view?filename=LoFi_AI_Studio_00007_.mp4&subfolder=&type=output'],
      { fetchImpl: fetchImpl as unknown as typeof fetch, seed: 42, now: new Date(2026, 0, 2, 3, 4, 5) },
    );

    expect(urls).toEqual([
      `${STUDIO_OUTPUT_URL_PREFIX}/videos/20260102-030405-42/LoFi_AI_Studio_00007_.mp4`,
    ]);
    const written = join(root, 'outputs', 'videos', '20260102-030405-42', 'LoFi_AI_Studio_00007_.mp4');
    expect(existsSync(written)).toBe(true);
    expect([...readFileSync(written)]).toEqual([1, 2, 3, 4]);
  });

  it('coerces an unknown extension to .mp4 so the Storage panel categorises it', async () => {
    const fetchImpl = vi.fn(async () => new Response(new Uint8Array([0]), { status: 200 }));

    const [url] = await persistVideoOutputs(
      ['http://localhost:8188/view?filename=render%20output.bin&type=output'],
      { fetchImpl: fetchImpl as unknown as typeof fetch },
    );

    expect(url.endsWith('render%20output.mp4')).toBe(true);
    const folders = readdirSync(join(root, 'outputs', 'videos'));
    expect(readdirSync(join(root, 'outputs', 'videos', folders[0]))).toEqual(['render output.mp4']);
  });

  it('archives animated GIF results produced by VHS-style nodes', async () => {
    const fetchImpl = vi.fn(async () => new Response(new Uint8Array([9]), { status: 200 }));

    const [url] = await persistVideoOutputs(['http://localhost:8188/view?filename=clip.gif&type=output'], {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(url.endsWith('clip.gif')).toBe(true);
  });

  it('keeps the original URL when an asset cannot be downloaded', async () => {
    const original = 'http://localhost:8188/view?filename=broken.mp4&type=output';
    const fetchImpl = vi.fn(async () => new Response('nope', { status: 404, statusText: 'Not Found' }));

    const urls = await persistVideoOutputs([original], {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(urls).toEqual([original]);
    expect(existsSync(join(root, 'outputs', 'videos'))).toBe(false);
  });
});
