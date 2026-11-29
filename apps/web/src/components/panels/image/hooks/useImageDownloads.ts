import type { GeneratedImage } from '@/stores/imageStore';
import { getStudioOrigin } from '@/lib/studioOrigin';
import { studioMediaUrl } from '@/lib/studioUrl';

/**
 * Downloads an image URL as a file (fetch → blob → object URL, since image
 * results may be blob:/data: URLs or served paths).
 */
export async function downloadImage(url: string, filename: string): Promise<void> {
  try {
    const response = await fetch(studioMediaUrl(getStudioOrigin(), url));
    const blob = await response.blob();
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(blobUrl);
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
  const blob = new Blob([JSON.stringify(metadata, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `image-metadata-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}
