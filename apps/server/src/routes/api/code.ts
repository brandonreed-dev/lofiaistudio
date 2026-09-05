import { Router, type Request, type Response } from 'express';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, unlinkSync, statSync, renameSync } from 'fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'path';
import type { ApiResponse } from '@lofiaistudio/shared';
import { CONFIG_DIR } from '../../db/index.js';

/**
 * Code-editor workspace routes.
 *
 * Extracted from the legacy `registerApiRoutes` monolith (v0.2.0 routing
 * refactor): file paths are resolved inside the workspace root to prevent
 * traversal, and only text files under a size cap are served.
 */

const MAX_CODE_FILE_BYTES = 512 * 1024;
const CODE_HIDDEN_DIRS = new Set(['node_modules', '.git', '.next', '.cache', 'dist', 'out', 'build']);

function respond<T>(res: Response, data: T, status = 200) {
  res.status(status).json({ success: true, data } satisfies ApiResponse<T>);
}

function fail(res: Response, message: string, status = 400) {
  res.status(status).json({ success: false, error: message } satisfies ApiResponse<null>);
}

export function createCodeRouter(workspaceRoot?: string): Router {
  const router = Router();

  const codeRoot = () => workspaceRoot || join(CONFIG_DIR, 'outputs');

  const safeCodePath = (rel: string): string | null => {
    const root = codeRoot();
    const abs = resolve(root, rel || '.');
    const relCheck = relative(root, abs);
    if (relCheck.startsWith('..') || isAbsolute(relCheck)) return null;
    return abs;
  };

  router.get('/root', (_req: Request, res: Response) => {
    try {
      respond(res, { root: codeRoot() });
    } catch (error) {
      fail(res, error instanceof Error ? error.message : String(error));
    }
  });

  router.get('/files', (req: Request, res: Response) => {
    try {
      const rel = String(req.query.path ?? '');
      const dir = safeCodePath(rel);
      if (!dir) return fail(res, 'Invalid path');
      if (!existsSync(dir)) return fail(res, 'Directory not found', 404);
      const entries = readdirSync(dir, { withFileTypes: true })
        .filter((e) => !e.name.startsWith('.') && !CODE_HIDDEN_DIRS.has(e.name))
        .map((e) => {
          const full = join(dir, e.name);
          let size: number | undefined;
          let modifiedAt: string | undefined;
          try {
            const st = statSync(full);
            size = e.isFile() ? st.size : undefined;
            modifiedAt = st.mtime.toISOString();
          } catch {
            // ignore stat failures for a single entry
          }
          return {
            name: e.name,
            path: rel ? `${rel}/${e.name}` : e.name,
            type: e.isDirectory() ? 'dir' : 'file',
            size,
            modifiedAt,
          };
        })
        .sort((a, b) => {
          if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
          return a.name.localeCompare(b.name);
        });
      respond(res, entries);
    } catch (error) {
      fail(res, error instanceof Error ? error.message : String(error));
    }
  });

  router.get('/file', (req: Request, res: Response) => {
    try {
      const rel = String(req.query.path ?? '');
      const file = safeCodePath(rel);
      if (!file || !rel) return fail(res, 'Invalid path');
      if (!existsSync(file)) return fail(res, 'File not found', 404);
      const st = statSync(file);
      if (st.isDirectory()) return fail(res, 'Path is a directory');
      if (st.size > MAX_CODE_FILE_BYTES) return fail(res, `File too large (${st.size} bytes)`, 413);
      const buf = readFileSync(file);
      if (buf.indexOf(0) !== -1) return fail(res, 'Binary file not supported', 415);
      respond(res, {
        path: rel,
        name: basename(file),
        content: buf.toString('utf8'),
        size: st.size,
        modifiedAt: st.mtime.toISOString(),
      });
    } catch (error) {
      fail(res, error instanceof Error ? error.message : String(error));
    }
  });

  router.post('/file', (req: Request, res: Response) => {
    try {
      const { path: rel, content } = (req.body ?? {}) as { path?: unknown; content?: unknown };
      if (typeof rel !== 'string' || !rel.trim()) return fail(res, 'Missing path');
      if (typeof content !== 'string') return fail(res, 'Missing content');
      const file = safeCodePath(rel);
      if (!file) return fail(res, 'Invalid path');
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, content, 'utf8');
      respond(res, { ok: true, path: rel });
    } catch (error) {
      fail(res, error instanceof Error ? error.message : String(error));
    }
  });

  router.delete('/file', (req: Request, res: Response) => {
    try {
      const rel = String(req.query.path ?? '');
      const file = safeCodePath(rel);
      if (!file || !rel) return fail(res, 'Invalid path');
      if (!existsSync(file)) return fail(res, 'File not found', 404);
      if (statSync(file).isDirectory()) return fail(res, 'Cannot delete a directory');
      unlinkSync(file);
      respond(res, { ok: true });
    } catch (error) {
      fail(res, error instanceof Error ? error.message : String(error));
    }
  });

  router.post('/rename', (req: Request, res: Response) => {
    try {
      const { oldPath, newPath } = (req.body ?? {}) as { oldPath?: unknown; newPath?: unknown };
      if (typeof oldPath !== 'string' || typeof newPath !== 'string' || !oldPath.trim() || !newPath.trim()) {
        return fail(res, 'Missing oldPath or newPath');
      }
      const oldAbs = safeCodePath(oldPath);
      const newAbs = safeCodePath(newPath);
      if (!oldAbs || !newAbs) return fail(res, 'Invalid path');
      if (!existsSync(oldAbs)) return fail(res, 'Source not found', 404);
      if (existsSync(newAbs)) return fail(res, 'Destination already exists', 409);
      mkdirSync(dirname(newAbs), { recursive: true });
      renameSync(oldAbs, newAbs);
      respond(res, { ok: true, oldPath, newPath });
    } catch (error) {
      fail(res, error instanceof Error ? error.message : String(error));
    }
  });

  return router;
}