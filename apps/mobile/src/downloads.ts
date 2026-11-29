import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

/**
 * The native half of the download seam.
 *
 * A WebView cannot save a cross-origin file with an `<a download>` click: the Android
 * WebView ignores it, and the Studio is a different origin from `https://localhost`. So a
 * URL is fetched through the same transport interceptor the rest of the shell uses (which
 * adds the paired token), written to the app's cache, and handed to the system share sheet.
 * The sheet is the platform's "save or open with" — no storage permission is involved, and
 * the user chooses whether it goes to Files, Drive or another app.
 *
 * The web package owns the seam (`lib/services/downloadFile.ts`); this adapter is
 * registered by the shell entry, keeping `@capacitor/*` out of the browser bundle.
 */
export interface NativeDownloadRequest {
  filename: string;
  url?: string;
  blob?: Blob;
}

export type NativeDownloadHandler = (request: NativeDownloadRequest) => Promise<void>;

/**
 * A filename that is safe as one path segment.
 *
 * Callers usually pass a generated name (`image-abc123.png`), but a name derived from a
 * user-controlled prompt could contain a slash, a traversal segment or a Windows-reserved
 * character; those must not become a cache path.
 */
export function downloadFilename(filename: string): string {
  const base = filename.replace(/^.*[\\/]/, '');
  const safe = base
    .replace(/[:*?"<>|]/g, '-')
    .replace(/^\.+/, '')
    .trim();
  return safe || 'download';
}

async function fetchBlob(url: string | undefined): Promise<Blob> {
  if (!url) throw new Error('Nothing to download.');
  const response = await fetch(url);
  if (!response.ok) throw new Error(`The Studio answered ${response.status}.`);
  return response.blob();
}

/**
 * The Filesystem bridge carries a string, not a Blob: without an `encoding`, the native
 * plugin decodes the string as base64. Chunk the conversion so a large video does not blow
 * the argument limit of `String.fromCharCode`.
 */
export async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

async function writeBlob(path: string, blob: Blob): Promise<void> {
  await Filesystem.writeFile({
    path,
    data: await blobToBase64(blob),
    directory: Directory.Cache,
    recursive: true,
  });
}

export function createNativeDownloader(): NativeDownloadHandler {
  return async (request) => {
    const filename = downloadFilename(request.filename || request.url?.split('/').pop() || '');
    const path = `downloads/${filename}`;

    if (request.blob) {
      await writeBlob(path, request.blob);
    } else if (request.url && /^https?:\/\//i.test(request.url)) {
      // A real URL is streamed by the native HTTP client, so a large video never has to
      // become a JavaScript Blob (or a base64 string) in the WebView's heap. `/api/files`
      // is token-exempt for media, which is why this needs no auth header.
      await Filesystem.downloadFile({
        url: request.url,
        path,
        directory: Directory.Cache,
        recursive: true,
      });
    } else {
      // blob: and data: URLs only exist inside the WebView, so they have to be read there.
      await writeBlob(path, await fetchBlob(request.url));
    }

    const { uri } = await Filesystem.getUri({ directory: Directory.Cache, path });
    await Share.share({
      title: filename,
      files: [uri],
      dialogTitle: `Save ${filename}`,
    });
  };
}
