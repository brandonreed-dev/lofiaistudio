import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { persistModel3DOutputs, STUDIO_OUTPUT_URL_PREFIX } from './model3dOutputs.js';

/**
 * The archiver writes into `LOFIAISTUDIO_CONFIG_DIR/outputs/3d/...`, so each
 * test points that env var at a throwaway directory.
 */
describe('persistModel3DOutputs', () => {
  let root: string;
  const originalConfigDir = process.env.LOFIAISTUDIO_CONFIG_DIR;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'lofiaistudio-3d-'));
    process.env.LOFIAISTUDIO_CONFIG_DIR = root;
    // Several cases deliberately fail a download; the archiver warns about it.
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
    await expect(persistModel3DOutputs([], { fetchImpl })).resolves.toEqual([]);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('downloads each asset into a per-generation folder and returns Studio URLs', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(new Uint8Array([1, 2, 3, 4]), { status: 200 }),
    );

    const urls = await persistModel3DOutputs(
      ['http://localhost:8188/view?filename=ComfyUI_00007_.glb&subfolder=mesh&type=output'],
      { fetchImpl: fetchImpl as unknown as typeof fetch, seed: 42, now: new Date(2026, 0, 2, 3, 4, 5) },
    );

    expect(urls).toEqual([
      `${STUDIO_OUTPUT_URL_PREFIX}/3d/20260102-030405-42/ComfyUI_00007_.glb`,
    ]);
    const written = join(root, 'outputs', '3d', '20260102-030405-42', 'ComfyUI_00007_.glb');
    expect(existsSync(written)).toBe(true);
    expect([...readFileSync(written)]).toEqual([1, 2, 3, 4]);
  });

  it('coerces an unknown extension to .glb so the Storage panel categorises it', async () => {
    const fetchImpl = vi.fn(async () => new Response(new Uint8Array([0]), { status: 200 }));

    const [url] = await persistModel3DOutputs(
      ['http://localhost:8188/view?filename=mesh%20output.bin&type=output'],
      { fetchImpl: fetchImpl as unknown as typeof fetch },
    );

    // The URL keeps the name percent-encoded; the file on disk keeps the space.
    expect(url.endsWith('mesh%20output.glb')).toBe(true);
    const folders = readdirSync(join(root, 'outputs', '3d'));
    expect(readdirSync(join(root, 'outputs', '3d', folders[0]))).toEqual(['mesh output.glb']);
  });

  it('keeps the original URL when an asset cannot be downloaded', async () => {
    const original = 'http://localhost:8188/view?filename=broken.glb&type=output';
    const fetchImpl = vi.fn(async () => new Response('nope', { status: 404, statusText: 'Not Found' }));

    const urls = await persistModel3DOutputs([original], {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(urls).toEqual([original]);
    // Nothing was written, so the per-generation folder is never created.
    expect(existsSync(join(root, 'outputs', '3d'))).toBe(false);
  });

  it('archives the remaining assets when only some downloads fail', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response(new Uint8Array([9]), { status: 200 }))
      .mockRejectedValueOnce(new Error('network down'));

    const urls = await persistModel3DOutputs(
      [
        'http://localhost:8188/view?filename=good.glb&type=output',
        'http://localhost:8188/view?filename=bad.glb&type=output',
      ],
      { fetchImpl: fetchImpl as unknown as typeof fetch },
    );

    expect(urls[0]).toContain('/3d/');
    expect(urls[1]).toBe('http://localhost:8188/view?filename=bad.glb&type=output');
  });

  it('omits the seed segment from the folder name when no seed is supplied', async () => {
    const fetchImpl = vi.fn(async () => new Response(new Uint8Array([1]), { status: 200 }));

    const [url] = await persistModel3DOutputs(
      ['http://localhost:8188/view?filename=a.glb&type=output'],
      { fetchImpl: fetchImpl as unknown as typeof fetch, now: new Date(2026, 5, 7, 8, 9, 10) },
    );

    expect(url).toContain('/3d/20260607-080910/a.glb');
  });

  it('sanitises path separators in the filename instead of escaping the output dir', async () => {
    const fetchImpl = vi.fn(async () => new Response(new Uint8Array([1]), { status: 200 }));

    // A ComfyUI (or malicious) asset URL whose filename tries to climb out of
    // the per-generation folder. The written file must stay inside `3d/`.
    const [url] = await persistModel3DOutputs(
      ['http://localhost:8188/view?filename=' + encodeURIComponent('../../evil.glb')],
      { fetchImpl: fetchImpl as unknown as typeof fetch, now: new Date(2026, 5, 7, 8, 9, 10) },
    );

    expect(url).not.toContain('..');
    expect(url).toContain('/3d/20260607-080910/');
    const folder = join(root, 'outputs', '3d', '20260607-080910');
    expect(readdirSync(folder)).toEqual(['evil.glb']);
    expect(existsSync(join(root, 'outputs', 'evil.glb'))).toBe(false);
  });
});
