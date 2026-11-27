import { Router, type RequestHandler, type Response } from 'express';
import { isAbsolute, join, relative, extname, sep } from 'path';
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
 * The largest file an upload may carry.
 *
 * 512 MB: enough for a model or a short render, far below "fill the disk with one request".
 * It is declared on the parser rather than checked afterwards, because `multer` streams to a
 * scratch file *before* the handler runs — a post-hoc check would already have taken the disk
 * space it was meant to prevent (S-5).
 */
export const MAX_UPLOAD_BYTES = 512 * 1024 * 1024;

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

/**
 * Map a multer failure to the status a client can act on.
 *
 * Exported and pure so the two refusals are testable: a 413 needs a body larger than the cap,
 * which a suite cannot carry, so covering it through the route would mean either a 512 MB
 * fixture or no coverage at all.
 */
export function uploadRefusal(error: unknown): { status: number; message: string } {
  if ((error as { code?: string }).code === 'LIMIT_FILE_SIZE') {
    return {
      status: 413,
      message: `File is larger than the ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MB upload limit`,
    };
  }
  return { status: 400, message: error instanceof Error ? error.message : 'Upload failed' };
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

  /**
   * Resolve a request's `sourceId` + `path` to a file inside that source.
   *
   * `path` is **relative to the source root** — never absolute. That is the whole point of
   * this signature: `read` and `delete` used to take an absolute path and act on it
   * verbatim, so a caller could name any file the server user could reach
   * (`encryption.key`, `.env`, the SQLite store). S-1 and S-2 in
   * `docs/refactor/16-security-audit.md` are that finding; the fix is that a caller names
   * *which* source and *where inside it*, and the one shared guard decides.
   *
   * Writes the refusal itself and returns `undefined`, so each caller reads as a straight
   * line and the status ladder (400 / 403 / 404 / 409) exists once.
   */
  function resolveFileTarget(
    res: Response,
    rawSourceId: unknown,
    rawPath: unknown,
  ): { target: string; isDirectory: boolean } | undefined {
    // A repeated query parameter arrives as an array; treat anything that is not one
    // string as absent rather than coercing it (`join(root, ['a','b'])` would silently
    // become `a,b`).
    const sourceId = typeof rawSourceId === 'string' ? rawSourceId.trim() : '';
    const subPath = typeof rawPath === 'string' ? rawPath : '';

    if (!sourceId) {
      fail(res, 'sourceId query parameter required', 400);
      return undefined;
    }
    if (!subPath) {
      fail(res, 'path query parameter required', 400);
      return undefined;
    }
    // This route's contract is `sourceId` + a path **inside** it. An absolute path is
    // refused rather than quietly re-rooted (`join(root, '/etc/passwd')` would become
    // `<root>/etc/passwd` on POSIX, which answers a different question than the caller
    // asked — and on Windows the drive letter makes the intent even less predictable).
    if (isAbsolute(subPath)) {
      fail(res, 'Path must be relative to the source, not absolute', 403);
      return undefined;
    }
    if (!storageSource(sourceId)) {
      fail(res, `Unknown source: ${sourceId}`, 400);
      return undefined;
    }

    const resolved = resolveInsideSource(sourceId, subPath);
    if (!resolved) {
      fail(res, 'Path traversal denied', 403);
      return undefined;
    }
    if (!existsSync(resolved.target)) {
      fail(res, 'File not found', 404);
      return undefined;
    }

    return { target: resolved.target, isDirectory: statSync(resolved.target).isDirectory() };
  }

  /** Get a text/JSON file's content. `path` is relative to `sourceId`. */
  router.get('/read', (req, res) => {
    try {
      const target = resolveFileTarget(res, req.query.sourceId, req.query.path);
      if (!target) return;

      // A folder has no text to answer with; the panel previews one by listing it.
      if (target.isDirectory) {
        return fail(res, 'That path is a directory, not a file', 409);
      }

      const content = readFileSync(target.target, 'utf-8');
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

  /** Delete a file. `path` is relative to `sourceId`. */
  router.delete('/delete', (req, res) => {
    try {
      const target = resolveFileTarget(res, req.query.sourceId, req.query.path);
      if (!target) return;

      // One file at a time: deleting a tree is a different action (and a different
      // confirmation) than the panel offers, so it is refused rather than guessed at.
      if (target.isDirectory) {
        return fail(res, 'Directories cannot be deleted from this panel', 409);
      }

      unlinkSync(target.target);
      respond(res, true);
    } catch (error) {
      fail(res, error instanceof Error ? error.message : 'Unknown error', 500);
    }
  });

  /**
   * Uploads: one file, bounded, and the scratch copy always removed.
   *
   * Two findings live here (S-5 in `docs/refactor/16-security-audit.md`): there was **no
   * size limit** at all, and the multer temp file leaked whenever the handler returned early
   * (an unknown source, a refused path) — multer has already written the bytes by the time
   * the handler runs, so every exit has to clean up.
   */
  const upload = multer({
    dest: join(homedir(), '.lofiaistudio', 'uploads'),
    limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
  });

  /** `upload.single`, with multer's limit errors mapped through `uploadRefusal`. */
  const uploadOne: RequestHandler = (req, res, next) => {
    upload.single('file')(req, res, (error?: unknown) => {
      if (!error) {
        next();
        return;
      }
      const { status, message } = uploadRefusal(error);
      fail(res, message, status);
    });
  };

  router.post('/upload/:sourceId', uploadOne, (req, res) => {
    const uploaded = req.file;
    try {
      const sourceId = req.params.sourceId ?? '';
      const subPath = (req.query.path as string) || '';

      if (!storageSource(sourceId)) {
        return fail(res, `Unknown source: ${sourceId}`, 400);
      }

      if (!uploaded) {
        return fail(res, 'No file provided', 400);
      }

      const resolved = resolveInsideSource(sourceId, subPath);
      if (!resolved) {
        return fail(res, 'Path traversal denied', 403);
      }

      if (!existsSync(resolved.target)) {
        mkdirSync(resolved.target, { recursive: true });
      }

      const destPath = join(resolved.target, uploaded.originalname);
      writeFileSync(destPath, readFileSync(uploaded.path));

      // The caller often needs to render the file it just uploaded (an agent avatar, for one).
      // `mediaUrl` is built by the same helper the directory listing uses, so the two cannot
      // disagree about the mount or the encoding.
      const relativePath = [subPath, uploaded.originalname].filter(Boolean).join('/').split(sep).join('/');
      respond(res, {
        path: destPath,
        name: uploaded.originalname,
        relativePath,
        mediaUrl: mediaUrlFor(sourceId, relativePath),
      });
    } catch (error) {
      fail(res, error instanceof Error ? error.message : 'Unknown error', 500);
    } finally {
      // Every path above, including the refusals, leaves multer's scratch file behind.
      if (uploaded && existsSync(uploaded.path)) unlinkSync(uploaded.path);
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
