import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import {
  onOutputCreated,
  persistOutputBytes,
  persistOutputs,
  STUDIO_OUTPUT_URL_PREFIX,
  type OutputKind,
} from './outputs.js';

/**
 * The archiver writes into `LOFIAISTUDIO_CONFIG_DIR/outputs/<kind>/...`, so each test
 * points that env var at a throwaway directory.
 *
 * These cases come from four per-kind suites. The kinds now share one implementation, so
 * the shared contract is asserted once per kind in a loop and only the real differences
 * (extensions, the byte path) get their own tests.
 */
let root: string;
const originalConfigDir = process.env.LOFIAISTUDIO_CONFIG_DIR;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'lofiaistudio-outputs-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
});

afterEach(() => {
  if (originalConfigDir === undefined) delete process.env.LOFIAISTUDIO_CONFIG_DIR;
  else process.env.LOFIAISTUDIO_CONFIG_DIR = originalConfigDir;
  rmSync(root, { recursive: true, force: true });
  vi.unstubAllGlobals();
});

const okResponse = (bytes: number[] = [1, 2, 3, 4]) =>
  vi.fn(async () => new Response(new Uint8Array(bytes), { status: 200 }));

const assetUrl = (filename: string) => `http://localhost:8188/view?filename=${filename}&type=output`;

/** The URL-based kinds and the extension each one falls back to. */
const KIND_CASES: Array<{ kind: OutputKind; file: string; fallbackExtension: string }> = [
  { kind: 'images', file: 'LoFi_AI_Studio_00007_.png', fallbackExtension: '.png' },
  { kind: 'videos', file: 'LoFi_AI_Studio_00007_.mp4', fallbackExtension: '.mp4' },
  { kind: '3d', file: 'ComfyUI_00007_.glb', fallbackExtension: '.glb' },
];

describe('persistOutputs', () => {
  it('returns an empty list without touching the network when there is nothing to do', async () => {
    const fetchImpl = vi.fn();

    await expect(persistOutputs('images', [], { fetchImpl })).resolves.toEqual([]);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  for (const { kind, file, fallbackExtension } of KIND_CASES) {
    describe(kind, () => {
      it('downloads into a per-generation folder and returns a Studio URL', async () => {
        const urls = await persistOutputs(kind, [assetUrl(file)], {
          fetchImpl: okResponse() as unknown as typeof fetch,
          seed: 42,
          now: new Date(2026, 0, 2, 3, 4, 5),
        });

        expect(urls).toEqual([`${STUDIO_OUTPUT_URL_PREFIX}/${kind}/20260102-030405-42/${file}`]);
        const written = join(root, 'outputs', kind, '20260102-030405-42', file);
        expect(existsSync(written)).toBe(true);
        expect([...readFileSync(written)]).toEqual([1, 2, 3, 4]);
      });

      it('omits the seed segment from the folder name when no seed is supplied', async () => {
        const [url] = await persistOutputs(kind, [assetUrl(file)], {
          fetchImpl: okResponse([1]) as unknown as typeof fetch,
          now: new Date(2026, 5, 7, 8, 9, 10),
        });

        expect(url).toContain(`/${kind}/20260607-080910/${file}`);
      });

      it('keeps the original URL when an asset cannot be downloaded', async () => {
        const original = assetUrl('broken.bin');

        const urls = await persistOutputs(kind, [original], {
          fetchImpl: (async () =>
            new Response('nope', { status: 404, statusText: 'Not Found' })) as unknown as typeof fetch,
        });

        expect(urls).toEqual([original]);
        // Nothing was written, so the per-generation folder is never created.
        expect(existsSync(join(root, 'outputs', kind))).toBe(false);
      });

      it('archives the remaining assets when only some downloads fail', async () => {
        const fetchImpl = vi
          .fn()
          .mockResolvedValueOnce(new Response(new Uint8Array([9]), { status: 200 }))
          .mockRejectedValueOnce(new Error('network down'));

        const urls = await persistOutputs(kind, [assetUrl(file), assetUrl('bad.bin')], {
          fetchImpl: fetchImpl as unknown as typeof fetch,
        });

        expect(urls[0]).toContain(`/${kind}/`);
        expect(urls[1]).toBe(assetUrl('bad.bin'));
      });

      it('coerces an unknown extension so the Storage panel categorises it', async () => {
        const [url] = await persistOutputs(kind, [assetUrl('render%20output.bin')], {
          fetchImpl: okResponse([0]) as unknown as typeof fetch,
        });

        expect(url.endsWith(`render%20output${fallbackExtension}`)).toBe(true);
        const folders = readdirSync(join(root, 'outputs', kind));
        expect(readdirSync(join(root, 'outputs', kind, folders[0]))).toEqual([`render output${fallbackExtension}`]);
      });
    });
  }
});

describe('persistOutputs — filename safety', () => {
  it('sanitises path separators instead of escaping the output dir', async () => {
    // A ComfyUI (or malicious) asset URL whose filename tries to climb out of the
    // per-generation folder. The written file must stay inside `3d/`.
    const [url] = await persistOutputs('3d', [assetUrl(encodeURIComponent('../../evil.glb'))], {
      fetchImpl: okResponse([1]) as unknown as typeof fetch,
      now: new Date(2026, 5, 7, 8, 9, 10),
    });

    expect(url).not.toContain('..');
    expect(url).toContain('/3d/20260607-080910/');
    expect(readdirSync(join(root, 'outputs', '3d', '20260607-080910'))).toEqual(['evil.glb']);
    expect(existsSync(join(root, 'outputs', 'evil.glb'))).toBe(false);
  });

  it('falls back to a kind-specific stem when the URL yields no filename', async () => {
    const [url] = await persistOutputs('images', ['http://localhost:8188/'], {
      fetchImpl: okResponse([1]) as unknown as typeof fetch,
    });

    expect(url.endsWith('image-0.png')).toBe(true);
  });

  it('archives animated GIFs under videos, which the video panel plays', async () => {
    const [url] = await persistOutputs('videos', [assetUrl('clip.gif')], {
      fetchImpl: okResponse([9]) as unknown as typeof fetch,
    });

    expect(url.endsWith('clip.gif')).toBe(true);
  });
});

describe('persistOutputBytes', () => {
  it('writes the clip into a per-generation folder and returns a Studio URL', () => {
    const url = persistOutputBytes('audio', Buffer.from([1, 2, 3, 4]), {
      seed: 42,
      filename: 'unsloth-speech',
      now: new Date(2026, 0, 2, 3, 4, 5),
    });

    expect(url).toBe(`${STUDIO_OUTPUT_URL_PREFIX}/audio/20260102-030405-42/unsloth-speech.wav`);
    const written = join(root, 'outputs', 'audio', '20260102-030405-42', 'unsloth-speech.wav');
    expect(existsSync(written)).toBe(true);
    expect([...readFileSync(written)]).toEqual([1, 2, 3, 4]);
  });

  it('coerces an unknown extension to the kind default', () => {
    const url = persistOutputBytes('audio', new Uint8Array([0]), { extension: '.bin' });

    expect(url.endsWith('.wav')).toBe(true);
    const folders = readdirSync(join(root, 'outputs', 'audio'));
    expect(readdirSync(join(root, 'outputs', 'audio', folders[0]))).toEqual(['audio.wav']);
  });

  it('sanitises unsafe filenames and keeps a real audio extension', () => {
    const url = persistOutputBytes('audio', new Uint8Array([0]), {
      filename: 'a/b\\c:d',
      extension: '.mp3',
    });

    expect(url.endsWith('a_b_c_d.mp3')).toBe(true);
  });

  it('accepts bytes already in memory as a Uint8Array', () => {
    const url = persistOutputBytes('audio', new Uint8Array([7]), { now: new Date(2026, 0, 2, 3, 4, 5) });

    expect(url).toBe(`${STUDIO_OUTPUT_URL_PREFIX}/audio/20260102-030405/audio.wav`);
    expect([...readFileSync(join(root, 'outputs', 'audio', '20260102-030405', 'audio.wav'))]).toEqual([7]);
  });
});

/**
 * The seam the Jobs panel's `output.created` hangs off.
 *
 * The properties that matter: one announcement per *generation* rather than per file (a batch of
 * four images is one thing happening, and four events would fan a listening job out four times), and
 * nothing announced when nothing was written — an asset that failed to download created no output.
 */
describe('onOutputCreated', () => {
  const unsubscribes: Array<() => void> = [];

  afterEach(() => {
    for (const off of unsubscribes.splice(0)) off();
  });

  /** Registers a listener for one test, and unsubscribes it afterwards. */
  function listen() {
    const listener = vi.fn();
    unsubscribes.push(onOutputCreated(listener));
    return listener;
  }

  const failingResponse = () => vi.fn(async () => new Response('nope', { status: 500 }));

  it('announces a generation once, with every file it wrote', async () => {
    const listener = listen();

    const persisted = await persistOutputs('images', [assetUrl('a.png'), assetUrl('b.png')], {
      fetchImpl: okResponse() as never,
      now: new Date(2026, 0, 2, 3, 4, 5),
    });

    expect(listener).toHaveBeenCalledTimes(1);
    const announced = listener.mock.calls[0]![0] as { kind: string; files: string[] };
    expect(announced.kind).toBe('images');
    expect(announced.files).toEqual(persisted);
    expect(announced.files).toHaveLength(2);
  });

  it('announces nothing when an asset could not be archived', async () => {
    const listener = listen();

    const persisted = await persistOutputs('images', [assetUrl('a.png')], { fetchImpl: failingResponse() as never });

    // Best-effort archival keeps the original URL, but nothing was created — so there is no output.
    expect(persisted).toEqual([assetUrl('a.png')]);
    expect(listener).not.toHaveBeenCalled();
  });

  it('announces nothing when there was nothing to do', async () => {
    const listener = listen();

    expect(await persistOutputs('images', [], { fetchImpl: okResponse() as never })).toEqual([]);
    expect(listener).not.toHaveBeenCalled();
  });

  it('announces the bytes path too, which is how the local runtimes write', () => {
    const listener = listen();

    const url = persistOutputBytes('audio', new Uint8Array([7]), { filename: 'speech' });

    expect(listener).toHaveBeenCalledWith({ kind: 'audio', files: [url] });
  });

  it('does not fail a generation that already succeeded because a listener threw', () => {
    unsubscribes.push(
      onOutputCreated(() => {
        throw new Error('listener exploded');
      }),
    );

    // The file is on disk by the time a listener runs; a listener is a convenience, not part of the
    // archive.
    expect(() => persistOutputBytes('audio', new Uint8Array([1]))).not.toThrow();
  });

  it('stops announcing once unsubscribed', async () => {
    const listener = vi.fn();
    onOutputCreated(listener)();

    await persistOutputs('images', [assetUrl('a.png')], { fetchImpl: okResponse() as never });

    expect(listener).not.toHaveBeenCalled();
  });
});
