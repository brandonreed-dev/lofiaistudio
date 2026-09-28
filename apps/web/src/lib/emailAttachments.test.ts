import { afterEach, describe, expect, it, vi } from 'vitest';
import { attachmentUrl, downloadAttachment } from './emailAttachments';

/**
 * Attachment downloads stream the bytes from the mailbox through the server, so
 * the URL and the error handling are what the UI depends on.
 */
describe('attachmentUrl', () => {
  it('points at the message attachment endpoint', () => {
    expect(attachmentUrl('msg-1', 0)).toBe('/api/inbox/messages/msg-1/attachments/0');
  });

  it('encodes ids that would otherwise break the path', () => {
    expect(attachmentUrl('msg/with space', 2)).toBe('/api/inbox/messages/msg%2Fwith%20space/attachments/2');
  });
});

describe('downloadAttachment', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** jsdom cannot navigate, so the anchor click is stubbed. */
  const spyOnDownload = () => vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

  it('saves the response body under the given filename', async () => {
    const blob = new Blob(['hello attachment'], { type: 'text/plain' });
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, blob: async () => blob }) as unknown as Response));
    vi.stubGlobal('URL', { ...URL, createObjectURL: vi.fn(() => 'blob:fake'), revokeObjectURL: vi.fn() });
    const click = spyOnDownload();

    const result = await downloadAttachment('msg-1', 0, 'notes.txt');

    expect(result).toEqual({ ok: true });
    expect(click).toHaveBeenCalledTimes(1);
    expect(URL.createObjectURL).toHaveBeenCalledWith(blob);
  });

  it('reports the server explanation instead of throwing', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 404,
        json: async () => ({ error: 'That message is no longer on the server.' }),
      }) as unknown as Response)
    );
    const click = spyOnDownload();

    const result = await downloadAttachment('msg-1', 0, 'notes.txt');

    expect(result).toEqual({ ok: false, error: 'That message is no longer on the server.' });
    expect(click).not.toHaveBeenCalled();
  });

  it('falls back to the HTTP status when the body has no explanation', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, status: 500, json: async () => { throw new Error('not json'); } }) as unknown as Response)
    );
    spyOnDownload();

    const result = await downloadAttachment('msg-1', 1, 'x.bin');

    expect(result.ok).toBe(false);
    expect(result.error).toContain('500');
  });
});
