import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  downloadBlob,
  downloadUrl,
  registerDownloadHandler,
  resetDownloadHandlerForTests,
  saveBlob,
} from './downloadFile';

/**
 * The one download seam.
 *
 * Two paths are pinned: the browser lifecycle (a Blob of the right type, an object URL
 * that is revoked, and an anchor that is attached before it clicks) and the native
 * hand-off (the handler gets the request, and no browser anchor is touched).
 */
let revoked: string[];
let clicked: Array<{ href: string; download: string; attached: boolean }>;

beforeEach(() => {
  revoked = [];
  clicked = [];
  URL.createObjectURL = vi.fn(() => 'blob:download-1') as never;
  URL.revokeObjectURL = vi.fn((url: string) => void revoked.push(url)) as never;
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    clicked.push({
      href: this.href,
      download: this.download,
      attached: this.isConnected,
    });
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  resetDownloadHandlerForTests();
});

describe('downloadBlob', () => {
  it('clicks an attached anchor and revokes the URL afterwards', () => {
    downloadBlob('a,b\n1,2', 'text/csv', 'usage.csv');

    expect(clicked).toEqual([{ href: 'blob:download-1', download: 'usage.csv', attached: true }]);
    expect(revoked).toEqual(['blob:download-1']);
  });

  it('leaves no anchor behind in the document', () => {
    downloadBlob('{}', 'application/json', 'meta.json');

    expect(document.querySelectorAll('a')).toHaveLength(0);
  });
});

describe('saveBlob', () => {
  it('hands an in-memory Blob to the registered native handler', async () => {
    const handler = vi.fn(async () => undefined);
    registerDownloadHandler(handler);
    const blob = new Blob(['pixels'], { type: 'image/png' });

    await saveBlob('image.png', blob);

    expect(handler).toHaveBeenCalledWith({ filename: 'image.png', blob });
    expect(clicked).toEqual([]);
  });
});

describe('downloadUrl', () => {
  it('lets the browser fetch the URL with an attached anchor', async () => {
    await downloadUrl('http://192.168.1.20:3001/api/files/clip.mp4', 'clip.mp4');

    expect(clicked).toEqual([
      {
        href: 'http://192.168.1.20:3001/api/files/clip.mp4',
        download: 'clip.mp4',
        attached: true,
      },
    ]);
  });

  it('hands a URL to the registered native handler without touching the DOM', async () => {
    const handler = vi.fn(async () => undefined);
    registerDownloadHandler(handler);

    await downloadUrl('/api/files/clip.mp4', 'clip.mp4');

    expect(handler).toHaveBeenCalledWith({ filename: 'clip.mp4', url: '/api/files/clip.mp4' });
    expect(clicked).toEqual([]);
  });
});

describe('handler failures', () => {
  it('rejects so a caller with a toast can report the reason', async () => {
    registerDownloadHandler(async () => {
      throw new Error('share sheet unavailable');
    });

    await expect(saveBlob('image.png', new Blob(['x']))).rejects.toThrow('share sheet unavailable');
  });

  it('logs a text export failure instead of leaking an unhandled rejection', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    registerDownloadHandler(async () => {
      throw new Error('disk full');
    });

    downloadBlob('{}', 'application/json', 'meta.json');
    await Promise.resolve();
    await Promise.resolve();

    expect(consoleError).toHaveBeenCalled();
  });
});
