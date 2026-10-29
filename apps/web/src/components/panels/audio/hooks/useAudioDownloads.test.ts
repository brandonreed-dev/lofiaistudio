import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadAudio, downloadText } from './useAudioDownloads';

/**
 * The audio panel's downloads.
 *
 * `downloadText` is the one with a lifecycle: it builds a Blob, clicks an anchor and revokes the
 * object URL, because a transcript export on a long recording would otherwise hold the whole string
 * in memory for the life of the page.
 */
let clicked: Array<{ href: string; download: string }>;
let revoked: string[];

beforeEach(() => {
  clicked = [];
  revoked = [];
  URL.createObjectURL = vi.fn(() => 'blob:text-1') as never;
  URL.revokeObjectURL = vi.fn((url: string) => void revoked.push(url)) as never;
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    clicked.push({ href: this.href, download: this.download });
  });
});

afterEach(() => vi.restoreAllMocks());

describe('downloadAudio', () => {
  it('downloads the URL under the given name', () => {
    downloadAudio('blob:wav-1', 'take.wav');

    expect(clicked).toEqual([{ href: 'blob:wav-1', download: 'take.wav' }]);
  });
});

describe('downloadText', () => {
  it('writes the text as a UTF-8 blob, clicks, then revokes', async () => {
    const createObjectURL = URL.createObjectURL as unknown as ReturnType<typeof vi.fn>;

    downloadText('hello', 'transcript.txt');

    expect(clicked).toEqual([{ href: 'blob:text-1', download: 'transcript.txt' }]);
    expect(revoked).toEqual(['blob:text-1']);
    const blob = createObjectURL.mock.calls[0]![0] as Blob;
    expect(blob.type).toBe('text/plain;charset=utf-8');
    expect(await blob.text()).toBe('hello');
  });

  it('honours a different MIME type', async () => {
    const createObjectURL = URL.createObjectURL as unknown as ReturnType<typeof vi.fn>;

    downloadText('<p>hi</p>', 'notes.html', 'text/html');

    const blob = createObjectURL.mock.calls[0]![0] as Blob;
    expect(blob.type).toBe('text/html;charset=utf-8');
  });
});
