import { extname } from 'path';
import type { FileCategory } from '@lofiaistudio/shared';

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
export const MODEL_3D_EXTENSIONS = new Set(['.glb', '.gltf', '.obj', '.ply', '.stl', '.fbx', '.usdz', '.splat']);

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

/** Extensions previewed as an image, a media player, or a text buffer. */
const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.svg', '.avif']);
const VIDEO_EXTENSIONS = new Set(['.mp4', '.webm', '.avi', '.mov', '.mkv']);
const AUDIO_EXTENSIONS = new Set(['.mp3', '.wav', '.ogg', '.flac', '.aac', '.m4a']);
const JSON_EXTENSIONS = new Set(['.json']);

/**
 * Text extensions: data files plus source code.
 *
 * Source extensions matter because the Code panel uses this same classifier to
 * decide whether a file opens in the editor or gets a preview card — a `.ts` file
 * classified as `other` would be unopenable. The Storage panel reads `.ts` as text
 * too, which is simply correct: it previews the file's contents either way.
 */
const TEXT_EXTENSIONS = new Set([
  '.txt',
  '.md',
  '.markdown',
  '.csv',
  '.tsv',
  '.log',
  '.yaml',
  '.yml',
  '.toml',
  '.ini',
  '.env',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.py',
  '.rb',
  '.rs',
  '.go',
  '.java',
  '.c',
  '.h',
  '.cpp',
  '.cs',
  '.php',
  '.css',
  '.scss',
  '.less',
  '.html',
  '.htm',
  '.xml',
  '.sql',
  '.sh',
  '.bash',
  '.ps1',
  '.bat',
  '.gitignore',
]);

/**
 * Classifies an extension into the category both the Storage and Code panels
 * branch on.
 *
 * Takes an extension (`extname(name)`, e.g. `.glb`) rather than a filename, but a
 * bare extension is the same thing, and 3D membership is delegated to
 * {@link isModel3DExtension} so the Storage panel, the static MIME types and the
 * 3D output archiver cannot drift apart.
 */
export function getFileCategory(extension: string): FileCategory {
  const lower = extension.toLowerCase();
  if (IMAGE_EXTENSIONS.has(lower)) return 'image';
  if (VIDEO_EXTENSIONS.has(lower)) return 'video';
  if (AUDIO_EXTENSIONS.has(lower)) return 'audio';
  if (isModel3DExtension(lower)) return 'model3d';
  if (JSON_EXTENSIONS.has(lower)) return 'json';
  if (TEXT_EXTENSIONS.has(lower)) return 'text';
  return 'other';
}
