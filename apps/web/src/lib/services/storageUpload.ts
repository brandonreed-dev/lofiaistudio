import { api } from '@/lib/api';

/**
 * Uploads a file into one of the Storage panel's sources
 * (`POST /api/storage/upload/:sourceId`, multipart field `file`).
 *
 * The route creates the target directory when it does not exist and refuses a
 * path that escapes the source root, so `subPath` is a sub-directory name
 * rather than a path the caller has to validate.
 */

export interface UploadedStorageFile {
  /** Absolute path on disk. */
  path: string;
  name: string;
  /** Path inside the source, when the server returned it. */
  relativePath?: string;
  /** `/api/files/:sourceId/...` URL, when the server returned it. */
  mediaUrl?: string;
}

export async function uploadToStorage(options: {
  sourceId: string;
  file: Blob;
  filename: string;
  /** Sub-directory inside the source (defaults to the source root). */
  subPath?: string;
}): Promise<UploadedStorageFile> {
  const { sourceId, file, filename, subPath } = options;
  const form = new FormData();
  form.append('file', file, filename);
  const query = subPath ? `?path=${encodeURIComponent(subPath)}` : '';

  return api<UploadedStorageFile>(`/api/storage/upload/${encodeURIComponent(sourceId)}${query}`, {
    method: 'POST',
    body: form,
  });
}
