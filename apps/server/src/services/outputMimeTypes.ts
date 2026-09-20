import { extname } from 'path';

/**
 * Single source of truth for which file extensions are 3D assets, and what
 * MIME type they must be served with.
 *
 * Two consumers depend on this table:
 *  - the static output mounts (`/files/...`), because Express 4's bundled
 *    `mime` database predates `.glb`/`.gltf` and would otherwise send
 *    `application/octet-stream`, which `@google/model-viewer` refuses to render
 *  - the 3D output archiver, which needs to know a downloaded asset really is
 *    a mesh before filing it under `outputs/3d/`
 */

/** Extensions treated as 3D assets, lower-case and dot-prefixed. */
export const MODEL_3D_EXTENSIONS = new Set([
  '.glb',
  '.gltf',
  '.obj',
  '.ply',
  '.stl',
  '.fbx',
  '.usdz',
  '.splat',
]);

/**
 * Explicit content types for the extensions the browser needs to recognise.
 * Deliberately partial: formats absent here are still valid 3D assets, they
 * just don't have a registered MIME type worth asserting.
 */
export const MODEL_MIME_TYPES: Record<string, string> = {
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.obj': 'model/obj',
  '.ply': 'model/ply',
  '.stl': 'model/stl',
  '.usdz': 'model/vnd.usdz+zip',
};

/**
 * True when `filename` has a 3D-asset extension.
 *
 * Accepts both a filename (`mesh.GLB`) and a bare extension (`.glb`).
 * `extname('.glb')` is `''` — Node treats a leading-dot name as extension-less
 * — so a bare extension has to be recognised explicitly rather than routed
 * through `extname`.
 */
export function isModel3DExtension(filename: string): boolean {
  const lower = filename.toLowerCase();
  if (MODEL_3D_EXTENSIONS.has(lower)) return true;
  return MODEL_3D_EXTENSIONS.has(extname(lower));
}

/** The content type to serve `filePath` with, or null to use Express defaults. */
export function modelContentTypeFor(filePath: string): string | null {
  return MODEL_MIME_TYPES[extname(filePath).toLowerCase()] ?? null;
}
