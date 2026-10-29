import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { batchDownloadImages, downloadImage, exportImageMetadata } from './useImageDownloads';
import type { GeneratedImage } from '@/stores/imageStore';

/**
 * The Image panel's download helpers.
 *
 * Every one of them ends at the same three browser primitives (blob → object URL → anchor click),
 * so the tests pin the *lifecycle*: the object URL is revoked, the filename is the one a person can
 * find again, and an empty selection does nothing instead of downloading an empty file.
 */
function image(overrides: Partial<GeneratedImage> = {}): GeneratedImage {
  return {
    id: 'abcdef123456',
    url: 'blob:generated-1',
    prompt: 'a lighthouse',
    negativePrompt: 'blurry',
    params: { width: 512, height: 512 },
    modelId: 'flux',
    seed: 42,
    timestamp: '2026-10-15T09:00:00.000Z',
    ...overrides,
  } as GeneratedImage;
}

let created: Blob[];
let revoked: string[];
let clicked: Array<{ href: string; download: string }>;

beforeEach(() => {
  created = [];
  revoked = [];
  clicked = [];
  URL.createObjectURL = vi.fn((blob: Blob) => {
    created.push(blob);
    return `blob:url-${created.length}`;
  }) as never;
  URL.revokeObjectURL = vi.fn((url: string) => void revoked.push(url)) as never;
  // The anchor is created, clicked and dropped, so the click is captured by interception.
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    clicked.push({ href: this.href, download: this.download });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('downloadImage', () => {
  it('fetches the url, downloads it under the given name, and revokes the object URL', async () => {
    const blob = new Blob(['png'], { type: 'image/png' });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(blob)),
    );

    await downloadImage('blob:generated-1', 'shot.png');

    expect(clicked).toEqual([{ href: 'blob:url-1', download: 'shot.png' }]);
    expect(revoked).toEqual(['blob:url-1']);
  });

  it('swallows a failed fetch instead of throwing at the click', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('offline');
      }),
    );

    await expect(downloadImage('blob:gone', 'x.png')).resolves.toBeUndefined();
    expect(error).toHaveBeenCalled();
    expect(clicked).toEqual([]);
  });
});

describe('batchDownloadImages', () => {
  it('downloads each image in order, naming it by its id prefix', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(new Blob(['png']))),
    );

    await batchDownloadImages([image(), image({ id: 'ffffffff9999' })]);

    expect(clicked.map((entry) => entry.download)).toEqual(['image-abcdef12.png', 'image-ffffffff.png']);
  });

  it('reports the count once the batch is done, with the singular spelled right', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(new Blob(['png']))),
    );
    const pushToast = vi.fn();

    await batchDownloadImages([image()], pushToast);
    expect(pushToast).toHaveBeenCalledWith('Downloading 1 image');

    await batchDownloadImages([image(), image()], pushToast);
    expect(pushToast).toHaveBeenLastCalledWith('Downloading 2 images');
  });

  it('does nothing at all for an empty selection', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const pushToast = vi.fn();

    await batchDownloadImages([], pushToast);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(pushToast).not.toHaveBeenCalled();
  });
});

describe('exportImageMetadata', () => {
  it('writes one JSON record per image, with its tags and star flag', async () => {
    exportImageMetadata(
      [image()],
      () => ['night', 'sea'],
      () => true,
    );

    const blob = created[0]!;
    expect(blob.type).toBe('application/json');
    const text = await blob.text();
    expect(JSON.parse(text)).toEqual([
      {
        id: 'abcdef123456',
        prompt: 'a lighthouse',
        negativePrompt: 'blurry',
        params: { width: 512, height: 512 },
        modelId: 'flux',
        seed: 42,
        timestamp: '2026-10-15T09:00:00.000Z',
        tags: ['night', 'sea'],
        starred: true,
      },
    ]);
    // The filename is dated, so two exports in a session do not overwrite each other.
    expect(clicked[0]?.download).toMatch(/^image-metadata-\d{4}-\d{2}-\d{2}\.json$/);
    expect(revoked).toEqual(['blob:url-1']);
  });

  it('writes nothing for an empty selection', () => {
    exportImageMetadata(
      [],
      () => [],
      () => false,
    );

    expect(created).toEqual([]);
    expect(clicked).toEqual([]);
  });
});
