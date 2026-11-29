import type { GeneratedImage } from '@/stores/imageStore';
import { getStudioOrigin } from '@/lib/studioOrigin';
import { studioMediaUrl } from '@/lib/studioUrl';
import { downloadBlob, saveBlob } from '@/lib/services/downloadFile';

/**
 * Downloads an image URL as a file (fetch → blob → save).
 *
 * The fetch happens here, with the Studio resolved, so the packaged shell can hand the
 * finished Blob to its native saver instead of fetching the file a second time.
 */
export async function downloadImage(url: string, filename: string): Promise<void> {
  try {
    const response = await fetch(studioMediaUrl(getStudioOrigin(), url));
    const blob = await response.blob();
    await saveBlob(filename, blob);
  } catch (error) {
    console.error('Failed to download image:', error);
  }
}

/** Downloads a set of images sequentially; optional toast when done. */
export async function batchDownloadImages(
  images: GeneratedImage[],
  pushToast?: (message: string) => void,
): Promise<void> {
  if (images.length === 0) return;
  for (const img of images) {
    await downloadImage(img.url, `image-${img.id.slice(0, 8)}.png`);
  }
  pushToast?.(`Downloading ${images.length} image${images.length !== 1 ? 's' : ''}`);
}

/** Serializes a set of images to a metadata JSON file download. */
export function exportImageMetadata(
  images: GeneratedImage[],
  getTags: (id: string) => string[],
  isStarred: (id: string) => boolean,
): void {
  if (images.length === 0) return;
  const metadata = images.map((img) => ({
    id: img.id,
    prompt: img.prompt,
    negativePrompt: img.negativePrompt,
    params: img.params,
    modelId: img.modelId,
    seed: img.seed,
    timestamp: img.timestamp,
    tags: getTags(img.id),
    starred: isStarred(img.id),
  }));
  downloadBlob(
    JSON.stringify(metadata, null, 2),
    'application/json',
    `image-metadata-${new Date().toISOString().slice(0, 10)}.json`,
  );
}
