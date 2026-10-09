import { afterEach, describe, expect, it, vi } from 'vitest';
import { attachmentUrl, downloadAttachment } from './emailAttachments';
import { apiFail, http, HttpResponse, server, installMsw } from '@/test/msw';

/**
 * Attachment downloads stream the bytes from the mailbox through the server, so the URL
 * and the error handling are what the UI depends on.
 *
 * The wire is stubbed with MSW: the previous version handed duck-typed objects to a
 * stubbed `fetch`, which never exercised the client's real `Response` handling — the
 * `blob()` call below in particular.
 */
const ATTACHMENT_PATH = '/api/inbox/messages/:messageId/attachments/:index';

installMsw();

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

  /**
   * jsdom implements neither object-URL method. Only those two are installed — replacing
   * the whole `URL` global would break MSW's own request parsing, which needs the real
   * constructor.
   */
  function stubObjectUrls() {
    const url = URL as unknown as Record<string, unknown>;
    const original = { createObjectURL: url.createObjectURL, revokeObjectURL: url.revokeObjectURL };
    const createObjectURL = vi.fn(() => 'blob:fake');
    url.createObjectURL = createObjectURL;
    url.revokeObjectURL = vi.fn();
    return {
      createObjectURL,
      restore: () => {
        url.createObjectURL = original.createObjectURL;
        url.revokeObjectURL = original.revokeObjectURL;
      },
    };
  }

  it('saves the response body under the given filename', async () => {
    const blob = new Blob(['hello attachment'], { type: 'text/plain' });
    server.use(http.get(ATTACHMENT_PATH, () => new HttpResponse(blob)));
    const urls = stubObjectUrls();
    const click = spyOnDownload();

    try {
      const result = await downloadAttachment('msg-1', 0, 'notes.txt');

      expect(result).toEqual({ ok: true });
      expect(click).toHaveBeenCalledTimes(1);
      expect(urls.createObjectURL).toHaveBeenCalledWith(blob);
    } finally {
      urls.restore();
    }
  });

  it('reports the server explanation instead of throwing', async () => {
    server.use(http.get(ATTACHMENT_PATH, () => apiFail('That message is no longer on the server.', 404)));
    const click = spyOnDownload();

    const result = await downloadAttachment('msg-1', 0, 'notes.txt');

    expect(result).toEqual({ ok: false, error: 'That message is no longer on the server.' });
    expect(click).not.toHaveBeenCalled();
  });

  it('falls back to the HTTP status when the body has no explanation', async () => {
    // A gateway error page rather than the API's JSON envelope.
    server.use(http.get(ATTACHMENT_PATH, () => new HttpResponse('<html>boom</html>', { status: 500 })));
    spyOnDownload();

    const result = await downloadAttachment('msg-1', 1, 'x.bin');

    expect(result.ok).toBe(false);
    expect(result.error).toContain('500');
  });
});
