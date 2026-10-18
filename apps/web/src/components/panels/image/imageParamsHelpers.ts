import type { ImageGenerationParams } from '@lofiaistudio/shared';

/**
 * Pure size and seed maths for the image panel's parameter rail.
 *
 * The aspect chips, the ⇄ swap button, the 🎲 seed and the lightbox's "Make
 * variation" all need the same arithmetic and none of it touches React, so it
 * lives here (unit-tested) rather than inside the components that wire it to
 * store state — `docs/panel-refactor-pattern.md` rule 5.
 */

export interface AspectRatio {
  /** Stable id, used as the chip's value and as its key. */
  id: string;
  label: string;
  w: number;
  h: number;
}

export const ASPECT_RATIOS: readonly AspectRatio[] = [
  { id: '1:1', label: '1:1', w: 1, h: 1 },
  { id: '3:2', label: '3:2', w: 3, h: 2 },
  { id: '2:3', label: '2:3', w: 2, h: 3 },
  { id: '16:9', label: '16:9', w: 16, h: 9 },
  { id: '9:16', label: '9:16', w: 9, h: 16 },
];

/**
 * Unsloth accepts 256–2752 in multiples of 16 and ComfyUI is happy with the same
 * window. The server clamps too — this keeps the number inputs from showing a
 * value the runtime would refuse.
 */
export const MIN_IMAGE_SIZE = 256;
export const MAX_IMAGE_SIZE = 2752;
export const IMAGE_SIZE_STEP = 16;

/** Snaps a size to the 16-px grid and clamps it to the runtime window. */
export function clampSize(value: number): number {
  if (!Number.isFinite(value)) return MIN_IMAGE_SIZE;
  const stepped = Math.round(value / IMAGE_SIZE_STEP) * IMAGE_SIZE_STEP;
  return Math.min(MAX_IMAGE_SIZE, Math.max(MIN_IMAGE_SIZE, stepped));
}

/**
 * Width/height for an aspect chip. The long edge is `base` (768) except for
 * 1:1, which keeps the panel's historical 512×512 so picking the square chip
 * never silently multiplies the render cost.
 */
export function dimensionsForAspect(ratio: AspectRatio, base = 768): { width: number; height: number } {
  if (ratio.w === ratio.h) return { width: 512, height: 512 };
  const landscape = ratio.w > ratio.h;
  const width = landscape ? base : (base * ratio.w) / ratio.h;
  const height = landscape ? (base * ratio.h) / ratio.w : base;
  return { width: clampSize(width), height: clampSize(height) };
}

/** The ⇄ button: the current dimensions with the axes exchanged. */
export function swapSize(params: Pick<ImageGenerationParams, 'width' | 'height'>): {
  width: number;
  height: number;
} {
  return { width: clampSize(params.height ?? 512), height: clampSize(params.width ?? 512) };
}

/** A fresh 32-bit seed for the 🎲 button. */
export function randomSeed(): number {
  return Math.floor(Math.random() * 2147483647);
}

/**
 * The seed for "Make variation": the same image one step further along, so the
 * result is a neighbour of the original rather than an unrelated roll. An image
 * with no recorded seed falls back to a random one.
 */
export function variationSeed(seed: number | undefined): number {
  return seed === undefined ? randomSeed() : seed + 1;
}

/** `512 × 512`, or `default size` when the params carry no dimensions. */
export function formatSize(params: Pick<ImageGenerationParams, 'width' | 'height'>): string {
  return params.width && params.height ? `${params.width} × ${params.height}` : 'default size';
}
