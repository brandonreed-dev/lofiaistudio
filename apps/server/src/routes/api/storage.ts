import { Router } from 'express';
import { join, relative, extname, resolve, sep } from 'path';
import { readdirSync, statSync, readFileSync, existsSync, unlinkSync, mkdirSync, writeFileSync } from 'fs';
import { homedir } from 'os';
import type { FileCategory, StorageFileInfo, StorageSourceStats } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import multer from 'multer';
import { getFileCategory } from '../../services/outputMimeTypes.js';
import { measureDirectory } from '../../services/directoryWalk.js';
import { mediaUrlFor, resolveInsideSource, storageSource, storageSources } from '../../services/storageSources.js';
import { createApiRouteHelpers } from './context.js';

export type { StorageFileInfo };

/**
 * Storage routes: browse, read, upload and delete across the Studio's output sources.
 *
 * The source table lives in `services/storageSources.ts`, because the vector indexer walks
 * the same directories and the two must agree exactly: every entry here carries a `mediaUrl`
 * built from those roots, and the static `/api/files/:sourceId` mount is registered under the
 * same existence check. `resolveInsideSource` is the one path-traversal guard, shared with the
 * indexer, so it cannot be present in one walk and missing in the other.
 */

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
    respond(res, storageSources());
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
    const stats: StorageSourceStats[] = storageSources().map((source) => {
      const totals = source.exists
        ? measureDirectory(source.path)
        : { files: 0, directories: 0, bytes: 0, truncated: false };
      return { id: source.id, label: source.label, path: source.path, exists: source.exists, ...totals };
    });
    respond(res, stats);
  });

  /** List files in a directory for a given source. */
  router.get('/list/:sourceId', (req, res) => {
    try {
      const sourceId = req.params.sourceId;
      const subPath = (req.query.path as string) || '';
      const source = storageSource(sourceId);

      if (!source) {
        return fail(res, `Unknown source: ${sourceId}`, 400);
      }

      if (!source.exists) {
        return respond(res, { source: sourceId, path: '', files: [], error: 'Directory not found' });
      }

      // The shared guard, so a path that escapes the source root is refused here exactly as
      // it is by the indexer's walk.
      const resolved = resolveInsideSource(sourceId, subPath);
      if (!resolved) {
        return fail(res, 'Path traversal denied', 403);
      }

      const files = scanDirectory(resolved.target, resolved.root, sourceId);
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

      if (!storageSource(sourceId)) {
        return fail(res, `Unknown source: ${sourceId}`, 400);
      }

      if (!req.file) {
        return fail(res, 'No file provided', 400);
      }

      const resolved = resolveInsideSource(sourceId, subPath);
      if (!resolved) {
        return fail(res, 'Path traversal denied', 403);
      }

      if (!existsSync(resolved.target)) {
        mkdirSync(resolved.target, { recursive: true });
      }

      const destPath = join(resolved.target, req.file.originalname);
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

      if (!storageSource(sourceId)) {
        return fail(res, `Unknown source: ${sourceId}`, 400);
      }

      if (!folderName) {
        return fail(res, 'Folder name required', 400);
      }

      const resolved = resolveInsideSource(sourceId, join(subPath, folderName));
      if (!resolved) {
        return fail(res, 'Path traversal denied', 403);
      }

      mkdirSync(resolved.target, { recursive: true });
      respond(res, { path: resolved.target, name: folderName });
    } catch (error) {
      fail(res, error instanceof Error ? error.message : 'Unknown error', 500);
    }
  });

  return router;
}
