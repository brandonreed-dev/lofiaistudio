/**
 * The one place a download leaves the app.
 *
 * The browser and the packaged shell need different endings: the browser clicks an anchor,
 * while the Android/iOS WebView cannot save a cross-origin file that way. Rather than let
 * every panel grow a second implementation, callers describe **what** to save (a URL or a
 * Blob, plus a filename) and a registered handler owns **how**. The native entry registers
 * the Filesystem/Share handler; the web/PWA never registers one and keeps the anchor path.
 */

/** One download request. Exactly one of `url` or `blob` is supplied. */
export interface DownloadRequest {
  filename: string;
  url?: string;
  blob?: Blob;
}

/** The platform's way of finishing a download. */
export type DownloadHandler = (request: DownloadRequest) => Promise<void>;

let downloadHandler: DownloadHandler | null = null;

/** Register the native downloader. Called by the shell entry before it renders. */
export function registerDownloadHandler(handler: DownloadHandler | null): void {
  downloadHandler = handler;
}

/** Tests only: return to the browser anchor path. */
export function resetDownloadHandlerForTests(): void {
  downloadHandler = null;
}

function clickAnchor(href: string, filename: string): void {
  const anchor = document.createElement('a');
  anchor.href = href;
  anchor.download = filename;
  // Safari ignores a detached anchor, so it has to be in the document before the click.
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

/** Save an in-memory Blob. The native handler receives it directly, without a second fetch. */
export async function saveBlob(filename: string, blob: Blob): Promise<void> {
  if (downloadHandler) {
    await downloadHandler({ filename, blob });
    return;
  }

  const url = URL.createObjectURL(blob);
  try {
    clickAnchor(url, filename);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Save a URL.
 *
 * The browser lets the anchor fetch it; the native handler fetches through the same
 * transport interceptor the rest of the shell uses, then writes and shares the result.
 */
export async function downloadUrl(url: string, filename: string): Promise<void> {
  if (downloadHandler) {
    await downloadHandler({ filename, url });
    return;
  }

  clickAnchor(url, filename);
}

/**
 * Save generated text (CSV, JSON, transcripts).
 *
 * Kept synchronous because its callers are event handlers; a native failure is logged
 * rather than becoming an unhandled rejection in the middle of an export.
 */
export function downloadBlob(content: string, mimeType: string, filename: string): void {
  void saveBlob(filename, new Blob([content], { type: mimeType })).catch((error) => {
    console.error('Download failed:', error);
  });
}
