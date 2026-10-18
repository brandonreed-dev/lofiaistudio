import type { Model3DFormat, Model3DGenerationParams } from '@lofiaistudio/shared';

/**
 * Pure option tables and seed maths for the 3D panel's parameters rail and its
 * tiles.
 *
 * The rail's dropdowns, the 🎲 seed button, "Make variation" and the template
 * cards all need the same numbers and none of it touches React, so it lives here
 * (unit-tested) rather than inside the components that wire it to store state —
 * `docs/panel-refactor-pattern.md` rule 5.
 */

export interface NumberOption {
  value: number;
  /** Option text, including the runtime meaning of the value. */
  label: string;
}

/**
 * `VoxelToMesh` octree resolution — Hunyuan3D's mesh density. 256 is
 * `DEFAULT_3D_PARAMS`, so it is the marked default rather than a new one.
 */
export const OCTREE_RESOLUTIONS: readonly NumberOption[] = [
  { value: 128, label: '128 — fast' },
  { value: 256, label: '256 — default' },
  { value: 320, label: '320 — detailed' },
  { value: 512, label: '512 — maximum' },
];

/** `VoxelToMesh.threshold` — the iso-surface cutoff. Higher = tighter surface. */
export const MESH_THRESHOLDS: readonly NumberOption[] = [
  { value: 0.4, label: '0.4 — fuller surface' },
  { value: 0.6, label: '0.6 — default' },
  { value: 0.8, label: '0.8 — tighter surface' },
];

/** Texture bake resolution, in pixels. 4096 is the largest ComfyUI accepts. */
export const TEXTURE_RESOLUTIONS: readonly number[] = [512, 1024, 2048, 4096];

export interface FormatOption {
  value: Model3DFormat;
  label: string;
}

/**
 * The output formats, in the order the rail lists them. `glb` first because it
 * is `DEFAULT_3D_PARAMS.format` and the only one the viewer can render.
 */
export const FORMAT_OPTIONS: readonly FormatOption[] = [
  { value: 'glb', label: 'GLB' },
  { value: 'obj', label: 'OBJ' },
  { value: 'stl', label: 'STL' },
  { value: 'ply', label: 'PLY' },
  { value: 'splat', label: 'Splat' },
];

/** `GLB` — the upper-case badge the viewport, tiles and details all show. */
export function formatLabel(format: string | undefined): string {
  return (format ?? 'glb').toUpperCase();
}

/** A fresh 32-bit seed for the 🎲 button. */
export function randomSeed(): number {
  return Math.floor(Math.random() * 2147483647);
}

/**
 * The seed for "Make variation": the same model one step further along, so the
 * result is a neighbour of the original rather than an unrelated roll. A model
 * with no recorded seed falls back to a random one.
 */
export function variationSeed(seed: number | undefined): number {
  return seed === undefined ? randomSeed() : seed + 1;
}

/** The stored parameters as the templates card's one-line summary. */
export function describeParams(params: Model3DGenerationParams): string {
  const parts: string[] = [];
  if (params.steps) parts.push(`${params.steps} steps`);
  if (params.cfgScale) parts.push(`CFG ${params.cfgScale}`);
  if (params.textureResolution) parts.push(`texture ${params.textureResolution}px`);
  if (params.octreeResolution) parts.push(`octree ${params.octreeResolution}`);
  if (params.meshThreshold !== undefined) parts.push(`threshold ${params.meshThreshold}`);
  return parts.join(' · ') || 'Default settings';
}

/** The tile caption: the real format, plus whatever the run actually recorded. */
export function describeModel(model: { params: Model3DGenerationParams; seed?: number }): string {
  const parts = [formatLabel(model.params.format)];
  if (model.params.steps) parts.push(`${model.params.steps} steps`);
  if (model.seed !== undefined) parts.push(`seed ${model.seed}`);
  return parts.join(' · ');
}
