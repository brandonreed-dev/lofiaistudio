/**
 * Attachment download for the Inbox.
 *
 * The bytes are not cached with the message (that would bloat the local
 * database), so the file is streamed from the mailbox through the server when
 * the user asks for it — `/api/inbox/messages/:id/attachments/:index` re-fetches
 * the message over IMAP, parses it and returns the one attachment.
 */

import { defined } from '@lofiaistudio/shared';
import { getAuthToken } from './authToken';
import { getStudioOrigin } from './studioOrigin';
import { studioApiUrl } from './studioUrl';
import { saveBlob as saveBlobThroughSeam } from './services/downloadFile';

/** URL of one attachment of a stored message. */
export function attachmentUrl(messageId: string, index: number): string {
  return `/api/inbox/messages/${encodeURIComponent(messageId)}/attachments/${index}`;
}

/** Hand a blob to the one download seam (native share in the shell). */
export function saveBlob(filename: string, blob: Blob): void {
  void saveBlobThroughSeam(filename, blob).catch((error) => {
    console.error('Failed to save attachment:', error);
  });
}

export interface AttachmentDownloadResult {
  ok: boolean;
  /** Why it failed, in the server's words (message gone, attachment missing). */
  error?: string;
}

/**
 * Fetch one attachment and save it.
 *
 * Never throws: the caller shows the message, which is far more useful than an
 * unhandled rejection.
 */
export async function downloadAttachment(
  messageId: string,
  index: number,
  filename: string,
): Promise<AttachmentDownloadResult> {
  try {
    const token = getAuthToken();
    const response = await fetch(studioApiUrl(getStudioOrigin(), attachmentUrl(messageId, index)), {
      ...defined('headers', token ? { Authorization: `Bearer ${token}` } : undefined),
    });

    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as { error?: string } | null;
      return { ok: false, error: payload?.error ?? `Download failed with ${response.status}` };
    }

    saveBlob(filename, await response.blob());
    return { ok: true };
  } catch (error) {
    return { ok: false, error: (error as Error).message || 'Download failed' };
  }
}
