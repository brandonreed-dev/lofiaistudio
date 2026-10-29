import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { batchDownloadVideos, downloadVideo } from './useVideoDownloads';

/**
 * The video panel's downloads.
 *
 * A video URL may be a blob URL the player is already using, so this one downloads the URL rather
 * than re-fetching it (unlike images, which may be served paths). The rules worth pinning are the
 * filename — prompt slug plus a short id, which is how a person finds the take again — and the count
 * toast, because a batch of twenty that says nothing looks like a broken button.
 */
let clicked: Array<{ href: string; download: string }>;

beforeEach(() => {
  clicked = [];
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    clicked.push({ href: this.href, download: this.download });
  });
});

afterEach(() => vi.restoreAllMocks());

describe('downloadVideo', () => {
  it('downloads the URL under the given name', () => {
    downloadVideo('blob:video-1', 'clip.mp4');

    expect(clicked).toEqual([{ href: 'blob:video-1', download: 'clip.mp4' }]);
  });
});

describe('batchDownloadVideos', () => {
  it('names each file after its prompt and id, skipping a video with no URL', () => {
    batchDownloadVideos([
      { id: 'abcdef12345', prompt: 'A slow pan over a city at night', url: 'blob:1' },
      { id: 'ffffffff999', prompt: 'Falling snow', url: 'blob:2' },
      { id: 'eeeeeeee111', prompt: 'Still rendering', url: '' },
    ]);

    expect(clicked).toEqual([
      { href: 'blob:1', download: 'a-slow-pan-over-a-city-at-night-abcdef12.mp4' },
      { href: 'blob:2', download: 'falling-snow-ffffffff.mp4' },
    ]);
  });

  it('falls back to `video` when a prompt has no usable characters', async () => {
    await batchDownloadVideos([{ id: 'abcdef12345', prompt: '···', url: 'blob:3' }]);

    expect(clicked[0]?.download).toBe('video-abcdef12.mp4');
  });

  it('reports the batch size with the singular spelled right', async () => {
    const pushToast = vi.fn();

    await batchDownloadVideos([{ id: 'a1', prompt: 'x', url: 'blob:1' }], pushToast);
    expect(pushToast).toHaveBeenCalledWith('Downloading 1 video');

    await batchDownloadVideos(
      [
        { id: 'a1', prompt: 'x', url: 'blob:1' },
        { id: 'a2', prompt: 'y', url: 'blob:2' },
      ],
      pushToast,
    );
    expect(pushToast).toHaveBeenLastCalledWith('Downloading 2 videos');
  });

  it('does nothing at all for an empty selection', async () => {
    const pushToast = vi.fn();

    await batchDownloadVideos([], pushToast);

    expect(clicked).toEqual([]);
    expect(pushToast).not.toHaveBeenCalled();
  });
});
