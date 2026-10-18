import type { VideoGenerationParams } from '@lofiaistudio/shared';

/**
 * Pure frame-size, clip-length and seed maths for the video panel's composer and
 * parameter rail.
 *
 * The size chips, the ⇄ swap button, the 🎲 seed, the duration readout and the
 * lightbox's "Make variation" all need the same arithmetic and none of it touches
 * React, so it lives here (unit-tested) rather than inside the components that
 * wire it to store state — `docs/panel-refactor-pattern.md` rule 5.
 */

export interface SizePreset {
  /** Stable id, used as the chip's value and as its key. */
  id: string;
  label: string;
  width: number;
  height: number;
}

/**
 * The composer's frame-size chips. `768×512` is `DEFAULT_VIDEO_PARAMS`, so the
 * first chip is the panel's historical default rather than a new one.
 */
export const SIZE_PRESETS: readonly SizePreset[] = [
  { id: '768x512', label: '768×512', width: 768, height: 512 },
  { id: '512x768', label: '512×768', width: 512, height: 768 },
  { id: '1024x576', label: '1024×576', width: 1024, height: 576 },
  { id: '512x512', label: '512×512', width: 512, height: 512 },
];

/**
 * Unsloth's video route accepts 256–1920 in multiples of 16 (the server clamps
 * too). Keeping the number inputs inside the same window means they never show a
 * value the runtime would refuse.
 */
export const MIN_VIDEO_SIZE = 256;
export const MAX_VIDEO_SIZE = 1920;
export const VIDEO_SIZE_STEP = 16;

/** Snaps a frame dimension to the 16-px grid and clamps it to the runtime window. */
export function clampVideoSize(value: number): number {
  if (!Number.isFinite(value)) return MIN_VIDEO_SIZE;
  const stepped = Math.round(value / VIDEO_SIZE_STEP) * VIDEO_SIZE_STEP;
  return Math.min(MAX_VIDEO_SIZE, Math.max(MIN_VIDEO_SIZE, stepped));
}

/** The ⇄ button: the current frame size with the axes exchanged. */
export function swapSize(params: Pick<VideoGenerationParams, 'width' | 'height'>): {
  width: number;
  height: number;
} {
  return { width: clampVideoSize(params.height ?? 512), height: clampVideoSize(params.width ?? 768) };
}

/** The preset a frame size matches, or `undefined` when it is a custom size. */
export function activeSizePreset(params: Pick<VideoGenerationParams, 'width' | 'height'>): string | undefined {
  return SIZE_PRESETS.find((preset) => preset.width === params.width && preset.height === params.height)?.id;
}

/** A fresh 32-bit seed for the 🎲 button. */
export function randomSeed(): number {
  return Math.floor(Math.random() * 2147483647);
}

/**
 * The seed for "Make variation": the same clip one step further along, so the
 * result is a neighbour of the original rather than an unrelated roll. A clip
 * with no recorded seed falls back to a random one.
 */
export function variationSeed(seed: number | undefined): number {
  return seed === undefined ? randomSeed() : seed + 1;
}

/**
 * The clip's length in seconds: `frames / fps`, which is exactly how the runtime
 * derives it. A missing or zero fps yields 0 rather than `Infinity`, so a result
 * stored before the fps control existed cannot produce a nonsense readout.
 */
export function clipDuration(frames: number | undefined, fps: number | undefined): number {
  if (!frames || !fps) return 0;
  return frames / fps;
}

/** `3.2s`, or `—` when there is no length to show. */
export function formatClipDuration(seconds: number): string {
  return seconds > 0 ? `${seconds.toFixed(1)}s` : '—';
}

/** `768 × 512`, or `default size` when the params carry no frame size. */
export function formatVideoSize(params: Pick<VideoGenerationParams, 'width' | 'height'>): string {
  return params.width && params.height ? `${params.width} × ${params.height}` : 'default size';
}

/**
 * The clip's length as `frames`/`fps` labels the rail's duration box uses, e.g.
 * `3.2 s · 64 frames @ 20 fps`.
 */
export function describeClip(frames: number, fps: number): string {
  return `${clipDuration(frames, fps).toFixed(1)} s · ${frames} frames @ ${fps} fps`;
}
