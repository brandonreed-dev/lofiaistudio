import { extname } from 'path';

/**
 * Classifies ComfyUI `/history` node outputs into the asset kinds the Studio
 * panels consume (images, videos, 3D models).
 *
 * Why this exists: ComfyUI's core video nodes (`SaveVideo`, `SaveWEBM`) report
 * through `ui.PreviewVideo`, whose serialized dict is
 * `{ images: [{ filename, subfolder, type }], animated: (True,) }` — the
 * `.mp4` arrives under the *image* key. Custom packs (`VHS_VideoCombine`, …)
 * use dedicated `videos`/`gifs` keys and older 3D nodes use `meshes`/`glbs`,
 * while newer core 3D nodes use `3d`. Routed by extension, one classifier
 * covers every layout without guessing from the node id.
 */

/** Extensions ComfyUI video nodes write (lower-case, dot-prefixed). */
export const VIDEO_ASSET_EXTENSIONS = new Set(['.mp4', '.webm', '.mov', '.mkv', '.avi']);

/** The minimum shape ComfyUI gives every saved asset. */
export interface ComfyAsset {
  filename: string;
  subfolder?: string;
  type?: string;
}

/** One `outputs[nodeId]` entry as returned by `GET /history/:promptId`. */
export interface ComfyOutputEntry<TAsset extends ComfyAsset = ComfyAsset> {
  images?: TAsset[];
  gifs?: TAsset[];
  videos?: TAsset[];
  meshes?: TAsset[];
  glbs?: TAsset[];
  /** Newer ComfyUI core 3D nodes report under `3d`. */
  '3d'?: TAsset[];
  /** `(True,)` when the node's UI payload is animated (video/GIF previews). */
  animated?: unknown;
  audio?: unknown;
  text?: string;
}

export interface ClassifiedOutputs<TAsset extends ComfyAsset = ComfyAsset> {
  images: TAsset[];
  videos: TAsset[];
  models: TAsset[];
}

/** True when a ComfyUI asset file is a rendered video rather than a still. */
export function isVideoAsset(asset: ComfyAsset): boolean {
  return VIDEO_ASSET_EXTENSIONS.has(extname(asset.filename ?? '').toLowerCase());
}

/**
 * Splits the outputs of every executed node into images, videos, and 3D models.
 * Order is preserved, so a batch keeps ComfyUI's own sequence.
 */
export function classifyComfyOutputs<TAsset extends ComfyAsset>(
  entries: Iterable<ComfyOutputEntry<TAsset>>,
): ClassifiedOutputs<TAsset> {
  const images: TAsset[] = [];
  const videos: TAsset[] = [];
  const models: TAsset[] = [];

  for (const entry of entries) {
    // `PreviewVideo`/`PreviewImage` payloads land here; only the extension
    // separates a rendered clip from a still.
    for (const asset of entry.images ?? []) {
      if (isVideoAsset(asset)) videos.push(asset);
      else images.push(asset);
    }
    // Custom video node packs use dedicated keys.
    videos.push(...(entry.videos ?? []), ...(entry.gifs ?? []));
    models.push(...(entry.meshes ?? []), ...(entry.glbs ?? []), ...(entry['3d'] ?? []));
  }

  return { images, videos, models };
}
