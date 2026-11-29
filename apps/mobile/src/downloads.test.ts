import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { blobToBase64, createNativeDownloader, downloadFilename } from './downloads';

vi.mock('@capacitor/filesystem', () => ({
  Directory: { Cache: 'CACHE' },
  Filesystem: { downloadFile: vi.fn(), writeFile: vi.fn(), getUri: vi.fn() },
}));

vi.mock('@capacitor/share', () => ({
  Share: { share: vi.fn() },
}));

const downloadFile = vi.mocked(Filesystem.downloadFile);
const writeFile = vi.mocked(Filesystem.writeFile);
const getUri = vi.mocked(Filesystem.getUri);
const share = vi.mocked(Share.share);
const fetchMock = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  downloadFile.mockResolvedValue({ path: 'downloads/clip.mp4' });
  writeFile.mockResolvedValue({ uri: 'file:///cache/downloads/clip.mp4' });
  getUri.mockResolvedValue({ uri: 'file:///cache/downloads/clip.mp4' });
  share.mockResolvedValue({});
  vi.stubGlobal('fetch', fetchMock);
});

describe('downloadFilename', () => {
  it('keeps an ordinary filename', () => {
    expect(downloadFilename('image-abc123.png')).toBe('image-abc123.png');
  });

  it('takes only the last path segment', () => {
    expect(downloadFilename('../generated/clip.mp4')).toBe('clip.mp4');
  });

  it('replaces reserved characters and refuses a traversal-only name', () => {
    expect(downloadFilename('clip?.mp4')).toBe('clip-.mp4');
    expect(downloadFilename('..')).toBe('download');
    expect(downloadFilename('')).toBe('download');
  });
});

describe('blobToBase64', () => {
  it('encodes the bytes the native Filesystem plugin expects', async () => {
    await expect(blobToBase64(new Blob(['hello']))).resolves.toBe('aGVsbG8=');
  });
});

describe('createNativeDownloader', () => {
  it('streams an http URL through the native downloader and opens the share sheet', async () => {
    await createNativeDownloader()({ filename: 'clip.mp4', url: 'http://studio:3001/api/files/clip.mp4' });

    expect(downloadFile).toHaveBeenCalledWith({
      url: 'http://studio:3001/api/files/clip.mp4',
      path: 'downloads/clip.mp4',
      directory: 'CACHE',
      recursive: true,
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(writeFile).not.toHaveBeenCalled();
    expect(getUri).toHaveBeenCalledWith({ directory: 'CACHE', path: 'downloads/clip.mp4' });
    expect(share).toHaveBeenCalledWith({
      title: 'clip.mp4',
      files: ['file:///cache/downloads/clip.mp4'],
      dialogTitle: 'Save clip.mp4',
    });
  });

  it('reads a blob URL in the WebView and writes the bytes as base64', async () => {
    const blob = new Blob(['video bytes'], { type: 'video/mp4' });
    fetchMock.mockResolvedValue(new Response(blob, { status: 200 }));

    await createNativeDownloader()({ filename: 'clip.mp4', url: 'blob:video-1' });

    expect(downloadFile).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledWith('blob:video-1');
    expect(writeFile).toHaveBeenCalledWith({
      path: 'downloads/clip.mp4',
      data: Buffer.from('video bytes').toString('base64'),
      directory: 'CACHE',
      recursive: true,
    });
  });

  it('writes a Blob directly instead of fetching it again', async () => {
    const blob = new Blob(['pixels'], { type: 'image/png' });

    await createNativeDownloader()({ filename: 'image.png', blob });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(downloadFile).not.toHaveBeenCalled();
    expect(writeFile).toHaveBeenCalledWith({
      path: 'downloads/image.png',
      data: Buffer.from('pixels').toString('base64'),
      directory: 'CACHE',
      recursive: true,
    });
  });

  it('derives a missing filename from the URL', async () => {
    await createNativeDownloader()({ filename: '', url: 'http://studio:3001/api/files/clip.mp4' });

    expect(downloadFile).toHaveBeenCalledWith(expect.objectContaining({ path: 'downloads/clip.mp4' }));
  });

  it('reports a failed native download instead of sharing a missing file', async () => {
    downloadFile.mockRejectedValue(new Error('The Studio answered 404.'));

    await expect(
      createNativeDownloader()({ filename: 'clip.mp4', url: 'http://studio:3001/api/files/clip.mp4' }),
    ).rejects.toThrow('404');
    expect(getUri).not.toHaveBeenCalled();
    expect(share).not.toHaveBeenCalled();
  });

  it('reports a failed blob read instead of writing an error page', async () => {
    fetchMock.mockResolvedValue(new Response('missing', { status: 404 }));

    await expect(createNativeDownloader()({ filename: 'clip.mp4', url: 'blob:gone' })).rejects.toThrow('404');
    expect(writeFile).not.toHaveBeenCalled();
  });

  it('refuses a request with no bytes and no URL', async () => {
    await expect(createNativeDownloader()({ filename: '' })).rejects.toThrow('Nothing to download.');
  });
});
