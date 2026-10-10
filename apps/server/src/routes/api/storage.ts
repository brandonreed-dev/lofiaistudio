import { Router } from 'express';
import { join, relative, extname, resolve, basename } from 'path';
import { readdirSync, statSync, readFileSync, existsSync, unlinkSync, mkdirSync, writeFileSync } from 'fs';
import { homedir } from 'os';
import type { ApiResponse } from '@lofiaistudio/shared';
import multer from 'multer';
import { resolveComfyUIOutputDir } from '../../services/comfyuiPaths.js';
import { resolveUnslothStudioRoot } from '../../services/unslothPaths.js';
import { isModel3DExtension } from '../../services/outputMimeTypes.js';
import { createApiRouteHelpers } from './context.js';

export interface StorageFileInfo {
  name: string;
  path: string;
  relativePath: string;
  size: number;
  modifiedAt: string;
  type: 'file' | 'directory';
  extension: string;
  mimeCategory: 'image' | 'video' | 'audio' | 'model3d' | 'json' | 'text' | 'other';
}

// Known output directories to scan — Windows paths are tried first for this user's setup
const home = homedir();

const SOURCE_DIRS: Record<string, string> = {
  lofiaistudio: join(process.env.LOFIAISTUDIO_CONFIG_DIR ?? join(home, '.lofiaistudio'), 'outputs'),
  // Resolved through the shared ComfyUI helper so the Storage panel, the
  // workflow library, and the static `/files/comfyui` mount never disagree
  // about where ComfyUI lives.
  comfyui: resolveComfyUIOutputDir(),
  // Unsloth Desktop persists generated media under `<studio root>/images`,
  // `/videos` and `/audio`; the studio root is browsable as one source.
  unsloth: resolveUnslothStudioRoot(),
};

/** Human-readable labels for the Storage panel's source picker. */
const SOURCE_LABELS: Record<string, string> = {
  lofiaistudio: 'LoFi AI Studio Outputs',
  comfyui: 'ComfyUI Outputs',
  unsloth: 'Unsloth Outputs',
};

/** Classifies a file extension into the categories the Storage panel filters by. */
export function getMimeCategory(ext: string): StorageFileInfo['mimeCategory'] {
  const imageExts = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.svg'];
  const videoExts = ['.mp4', '.webm', '.avi', '.mov', '.mkv'];
  const audioExts = ['.mp3', '.wav', '.ogg', '.flac', '.aac', '.m4a'];
  const jsonExts = ['.json'];
  const textExts = ['.txt', '.md', '.csv', '.log', '.yaml', '.yml', '.toml', '.ini'];

  const lower = ext.toLowerCase();
  if (imageExts.includes(lower)) return 'image';
  if (videoExts.includes(lower)) return 'video';
  if (audioExts.includes(lower)) return 'audio';
  // 3D assets — glb/gltf preview in the panel, the rest offer download.
  // Extension membership comes from the shared table so the Storage panel,
  // the static MIME types, and the 3D output archiver never drift apart.
  if (isModel3DExtension(lower)) return 'model3d';
  if (jsonExts.includes(lower)) return 'json';
  if (textExts.includes(lower)) return 'text';
  return 'other';
}

function scanDirectory(dirPath: string, basePath: string): StorageFileInfo[] {
  try {
    if (!existsSync(dirPath)) return [];
    const entries = readdirSync(dirPath);
    const results: StorageFileInfo[] = [];

    for (const entry of entries) {
      const fullPath = join(dirPath, entry);
      try {
        const stat = statSync(fullPath);
        const ext = extname(entry);
        results.push({
          name: entry,
          path: fullPath,
          relativePath: relative(basePath, fullPath).replace(/\\/g, '/'),
          size: stat.size,
          modifiedAt: stat.mtime.toISOString(),
          type: stat.isDirectory() ? 'directory' : 'file',
          extension: ext,
          mimeCategory: stat.isDirectory() ? 'other' : getMimeCategory(ext),
        });
      } catch {
        // Skip entries we can't stat
      }
    }

    // Sort: directories first, then by name
    results.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'directory' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    return results;
  } catch {
    return [];
  }
}

export function createStorageRouter(): Router {
  const router = Router();
  const { respond, fail } = createApiRouteHelpers(router);

  // List available sources
  router.get('/sources', (_req, res) => {
    const sources = Object.entries(SOURCE_DIRS).map(([id, path]) => ({
      id,
      label: SOURCE_LABELS[id] ?? id,
      path,
      exists: existsSync(path),
    }));
    respond(res, sources);
  });

  // List files in a directory for a given source
  router.get('/list/:sourceId', (req, res) => {
    try {
      const sourceId = req.params.sourceId;
      const subPath = (req.query.path as string) || '';
      const sourceRoot = SOURCE_DIRS[sourceId];

      if (!sourceRoot) {
        return fail(res, `Unknown source: ${sourceId}`, 400);
      }

      if (!existsSync(sourceRoot)) {
        return respond(res, { source: sourceId, path: '', files: [], error: 'Directory not found' });
      }

      // Resolve the target directory, ensuring we stay within sourceRoot
      const targetDir = resolve(join(sourceRoot, subPath));
      if (!targetDir.startsWith(resolve(sourceRoot))) {
        return fail(res, 'Path traversal denied', 403);
      }

      const files = scanDirectory(targetDir, sourceRoot);
      respond(res, {
        source: sourceId,
        path: subPath,
        files,
      });
    } catch (error) {
      fail(res, error instanceof Error ? error.message : 'Unknown error', 500);
    }
  });

  // Get file content (for text/json files)
  router.get('/read', (req, res) => {
    try {
      const filePath = req.query.path as string;
      if (!filePath) {
        return fail(res, 'path query parameter required', 400);
      }
      if (!existsSync(filePath)) {
        return fail(res, 'File not found', 404);
      }
      const content = readFileSync(filePath, 'utf-8');
      let parsed: unknown = content;
      try {
        parsed = JSON.parse(content);
      } catch {
        /* keep as string */
      }
      respond(res, { content: parsed });
    } catch (error) {
      fail(res, error instanceof Error ? error.message : 'Unknown error', 500);
    }
  });

  // Delete a file
  router.delete('/delete', (req, res) => {
    try {
      const filePath = req.query.path as string;
      if (!filePath) {
        return fail(res, 'path query parameter required', 400);
      }
      if (!existsSync(filePath)) {
        return fail(res, 'File not found', 404);
      }
      unlinkSync(filePath);
      respond(res, true);
    } catch (error) {
      fail(res, error instanceof Error ? error.message : 'Unknown error', 500);
    }
  });

  // Upload a file
  const upload = multer({ dest: join(home, '.lofiaistudio', 'uploads') });
  router.post('/upload/:sourceId', upload.single('file'), (req, res) => {
    try {
      const sourceId = req.params.sourceId ?? '';
      const subPath = (req.query.path as string) || '';
      const sourceRoot = SOURCE_DIRS[sourceId];

      if (!sourceRoot) {
        return fail(res, `Unknown source: ${sourceId}`, 400);
      }

      if (!req.file) {
        return fail(res, 'No file provided', 400);
      }

      const targetDir = resolve(join(sourceRoot, subPath));
      if (!targetDir.startsWith(resolve(sourceRoot))) {
        return fail(res, 'Path traversal denied', 403);
      }

      if (!existsSync(targetDir)) {
        mkdirSync(targetDir, { recursive: true });
      }

      const destPath = join(targetDir, req.file.originalname);
      writeFileSync(destPath, readFileSync(req.file.path));
      unlinkSync(req.file.path); // Clean up temp file

      respond(res, { path: destPath, name: req.file.originalname });
    } catch (error) {
      fail(res, error instanceof Error ? error.message : 'Unknown error', 500);
    }
  });

  // Create a folder
  router.post('/mkdir/:sourceId', (req, res) => {
    try {
      const sourceId = req.params.sourceId;
      const subPath = (req.query.path as string) || '';
      const folderName = req.body.name as string;
      const sourceRoot = SOURCE_DIRS[sourceId];

      if (!sourceRoot) {
        return fail(res, `Unknown source: ${sourceId}`, 400);
      }

      if (!folderName) {
        return fail(res, 'Folder name required', 400);
      }

      const targetDir = resolve(join(sourceRoot, subPath, folderName));
      if (!targetDir.startsWith(resolve(sourceRoot))) {
        return fail(res, 'Path traversal denied', 403);
      }

      mkdirSync(targetDir, { recursive: true });
      respond(res, { path: targetDir, name: folderName });
    } catch (error) {
      fail(res, error instanceof Error ? error.message : 'Unknown error', 500);
    }
  });

  return router;
}
