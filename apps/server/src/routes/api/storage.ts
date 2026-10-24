import { Router } from 'express';
import { join, relative, extname, resolve, sep } from 'path';
import { readdirSync, statSync, readFileSync, existsSync, unlinkSync, mkdirSync, writeFileSync } from 'fs';
import { homedir } from 'os';
import type { FileCategory, StorageFileInfo, StorageSourceStats } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import multer from 'multer';
import { resolveComfyUIOutputDir } from '../../services/comfyuiPaths.js';
import { resolveUnslothStudioRoot } from '../../services/unslothPaths.js';
import { getFileCategory } from '../../services/outputMimeTypes.js';
import { outputsDir } from '../../services/paths.js';
import { measureDirectory } from '../../services/directoryWalk.js';
import { createApiRouteHelpers } from './context.js';

export type { StorageFileInfo };

/**
 * Storage routes: browse, read, upload and delete across the Studio's output
 * sources.
 *
 * A source root is resolved through the **same** helper the static
 * `/api/files/:sourceId` mount uses (`paths.outputsDir()` for Studio outputs, the
 * ComfyUI/Unsloth resolvers for theirs). That agreement is load-bearing, because
 * every entry carries a `mediaUrl` built from it — a different root would mean a
 * preview that 404s. The `lofiaistudio` source used to read
 * `LOFIAISTUDIO_CONFIG_DIR` directly, which ignored `LOFIAISTUDIO_DATA_DIR` and
 * broke exactly that.
 */

/**
 * One browsable source: id to root directory.
 *
 * A function, not a constant, because `paths.ts` resolves lazily on purpose (so a
 * caller that sets an env var after import still resolves correctly) and because
 * the tests point the config dir at a temp folder before importing this module.
 */
function sourceDirs(): Record<string, string> {
  return {
    lofiaistudio: outputsDir(),
    // Resolved through the shared ComfyUI helper so the Storage panel, the
    // workflow library and the static `/files/comfyui` mount never disagree
    // about where ComfyUI lives.
    comfyui: resolveComfyUIOutputDir(),
    // Unsloth Desktop persists generated media under `<studio root>/images`,
    // `/videos` and `/audio`; the studio root is browsable as one source.
    unsloth: resolveUnslothStudioRoot(),
  };
}

/** Human-readable labels for the Storage panel's source picker. */
const SOURCE_LABELS: Record<string, string> = {
  lofiaistudio: 'LoFi AI Studio Outputs',
  comfyui: 'ComfyUI Outputs',
  unsloth: 'Unsloth Outputs',
};

/**
 * The URL a file under `sourceId` is served at.
 *
 * Each path segment is encoded, so a filename with a `#`, a space or a non-ASCII
 * character resolves to the same file the static mount looks up.
 */
function mediaUrlFor(sourceId: string, relativePath: string): string | undefined {
  const segments = relativePath.split('/').filter(Boolean).map(encodeURIComponent);
  if (segments.length === 0) return undefined;
  return `/api/files/${sourceId}/${segments.join('/')}`;
}

function scanDirectory(dirPath: string, basePath: string, sourceId: string): StorageFileInfo[] {
  try {
    if (!existsSync(dirPath)) return [];
    const entries = readdirSync(dirPath);
    const results: StorageFileInfo[] = [];

    for (const entry of entries) {
      const fullPath = join(dirPath, entry);
      try {
        const stat = statSync(fullPath);
        const ext = extname(entry);
        const relativePath = relative(basePath, fullPath).split(sep).join('/');
        const isDirectory = stat.isDirectory();
        results.push({
          name: entry,
          path: fullPath,
          relativePath,
          size: stat.size,
          modifiedAt: stat.mtime.toISOString(),
          type: isDirectory ? 'directory' : 'file',
          extension: ext,
          mimeCategory: (isDirectory ? 'other' : getFileCategory(ext)) as FileCategory,
          // Only for files, and only when the source root exists — the caller has
          // already checked that, so the static mount is registered. `defined`
          // keeps the key out entirely rather than setting it to `undefined`
          // (`exactOptionalPropertyTypes`).
          ...defined('mediaUrl', isDirectory ? undefined : mediaUrlFor(sourceId, relativePath)),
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

  /** List available sources. */
  router.get('/sources', (_req, res) => {
    const sources = Object.entries(sourceDirs()).map(([id, path]) => ({
      id,
      label: SOURCE_LABELS[id] ?? id,
      path,
      exists: existsSync(path),
    }));
    respond(res, sources);
  });

  /**
   * Per-source totals: files, sub-directories and bytes.
   *
   * The walk is bounded (`measureDirectory`), and `truncated` says so, because a
   * source that has collected tens of thousands of renders must not turn one
   * request into a stall. A source whose directory is missing reports zeros rather
   * than being omitted, so the panel can say which runtime has written nothing yet.
   */
  router.get('/stats', (_req, res) => {
    const stats: StorageSourceStats[] = Object.entries(sourceDirs()).map(([id, path]) => {
      const exists = existsSync(path);
      const totals = exists ? measureDirectory(path) : { files: 0, directories: 0, bytes: 0, truncated: false };
      return { id, label: SOURCE_LABELS[id] ?? id, path, exists, ...totals };
    });
    respond(res, stats);
  });

  /** List files in a directory for a given source. */
  router.get('/list/:sourceId', (req, res) => {
    try {
      const sourceId = req.params.sourceId;
      const subPath = (req.query.path as string) || '';
      const sourceRoot = sourceDirs()[sourceId];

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

      const files = scanDirectory(targetDir, sourceRoot, sourceId);
      respond(res, {
        source: sourceId,
        path: subPath,
        files,
      });
    } catch (error) {
      fail(res, error instanceof Error ? error.message : 'Unknown error', 500);
    }
  });

  /** Get file content (for text/json files). */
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

  /** Delete a file. */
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

  /** Upload a file. */
  const upload = multer({ dest: join(homedir(), '.lofiaistudio', 'uploads') });
  router.post('/upload/:sourceId', upload.single('file'), (req, res) => {
    try {
      const sourceId = req.params.sourceId ?? '';
      const subPath = (req.query.path as string) || '';
      const sourceRoot = sourceDirs()[sourceId];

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

  /** Create a folder. */
  router.post('/mkdir/:sourceId', (req, res) => {
    try {
      const sourceId = req.params.sourceId;
      const subPath = (req.query.path as string) || '';
      const folderName = req.body.name as string;
      const sourceRoot = sourceDirs()[sourceId];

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
