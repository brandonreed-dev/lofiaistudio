import { Router, type Request, type Response } from 'express';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
  unlinkSync,
  statSync,
  renameSync,
  type Dirent,
} from 'fs';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'path';
import { defined } from '@lofiaistudio/shared';
import type { CodeFileEntry, CodeTreeEntry, CodeTreeResponse } from '@lofiaistudio/shared';
import { getFileCategory } from '../../services/outputMimeTypes.js';
import { STUDIO_OUTPUT_URL_PREFIX } from '../../services/outputs.js';
import { fail, respond } from './context.js';

/**
 * Code-editor workspace routes.
 *
 * Extracted from the legacy `registerApiRoutes` monolith (v0.2.0 routing
 * refactor): file paths are resolved inside the workspace root to prevent
 * traversal, and only text files under a size cap are served.
 *
 * The workspace is the Studio's outputs directory, which is also the root of the
 * `/api/files/lofiaistudio` static mount. That coincidence is what makes previews
 * real: every entry carries a `mediaUrl` **only when the server can actually serve
 * it**, so the panel renders an image or a media player instead of guessing a URL
 * that would 404. A workspace pointed somewhere else simply omits it.
 */

const MAX_CODE_FILE_BYTES = 512 * 1024;
const CODE_HIDDEN_DIRS = new Set(['node_modules', '.git', '.next', '.cache', 'dist', 'out', 'build']);

/**
 * Caps on `GET /tree`.
 *
 * The panel renders the whole workspace, like the design's explorer does, so one
 * request walks the tree instead of the client expanding folder by folder. The caps
 * keep that bounded on a directory that has collected thousands of renders — and
 * when one is hit the response says so (`truncated`), because a listing that
 * silently stops is indistinguishable from a folder that is genuinely empty.
 *
 * Overridable so the caps can be exercised with a handful of files rather than two
 * thousand.
 */
const DEFAULT_MAX_TREE_DEPTH = 6;
const DEFAULT_MAX_TREE_ENTRIES = 2000;

export interface CodeRouterOptions {
  /** Absolute path the workspace is rooted at. */
  root: string;
  /** Root of the static media mount. Defaults to the workspace root. */
  mediaRoot?: string;
  /** URL prefix `mediaRoot` is served at. Defaults to the Studio outputs mount. */
  mediaPrefix?: string;
  /** Directory nesting `GET /tree` walks before it stops. */
  maxDepth?: number;
  /** Entries `GET /tree` returns before it stops. */
  maxEntries?: number;
}

interface WalkState {
  count: number;
  truncated: boolean;
}

export function createCodeRouter({
  root,
  mediaRoot,
  mediaPrefix,
  maxDepth = DEFAULT_MAX_TREE_DEPTH,
  maxEntries = DEFAULT_MAX_TREE_ENTRIES,
}: CodeRouterOptions): Router {
  const router = Router();

  const codeRoot = () => root;
  const servedRoot = mediaRoot ?? root;
  const servedPrefix = mediaPrefix ?? STUDIO_OUTPUT_URL_PREFIX;

  const safeCodePath = (rel: string): string | null => {
    const abs = resolve(codeRoot(), rel || '.');
    const relCheck = relative(codeRoot(), abs);
    if (relCheck.startsWith('..') || isAbsolute(relCheck)) return null;
    return abs;
  };

  /**
   * The URL this file is served at, or `undefined` when it is not servable.
   *
   * `relative` settles the case question on Windows too, so a mount whose
   * configured spelling differs from the workspace path still matches.
   */
  const mediaUrlFor = (abs: string): string | undefined => {
    const rel = relative(servedRoot, abs);
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) return undefined;
    return `${servedPrefix}/${rel.split(sep).map(encodeURIComponent).join('/')}`;
  };

  /** The metadata every listing shares; the tree adds `children` on top. */
  const describe = (abs: string, name: string, path: string, isDir: boolean): CodeFileEntry => {
    let size: number | undefined;
    let modifiedAt: string | undefined;
    try {
      const st = statSync(abs);
      size = isDir ? undefined : st.size;
      modifiedAt = st.mtime.toISOString();
    } catch {
      // ignore stat failures for a single entry
    }
    return {
      name,
      path,
      type: isDir ? 'dir' : 'file',
      category: isDir ? 'other' : getFileCategory(extname(name)),
      ...defined('size', size),
      ...defined('modifiedAt', modifiedAt),
      ...defined('mediaUrl', isDir ? undefined : mediaUrlFor(abs)),
    };
  };

  /**
   * The entries a listing may show: no dotfiles, no build/vendor directories, and
   * no symlinks. Symlinks are excluded because the walk recurses — following one
   * could leave the workspace or loop for ever, and a workspace of generated
   * outputs has no legitimate use for them.
   */
  const visibleEntries = (dir: string): Dirent[] => {
    try {
      return readdirSync(dir, { withFileTypes: true }).filter(
        (entry) => !entry.name.startsWith('.') && !CODE_HIDDEN_DIRS.has(entry.name) && !entry.isSymbolicLink(),
      );
    } catch {
      // A directory that vanished (or is unreadable) contributes nothing.
      return [];
    }
  };

  /** Directories first, then by name — the order the explorer renders. */
  const sortEntries = <T extends { name: string; type: 'dir' | 'file' }>(entries: T[]): T[] =>
    entries.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

  const listDir = (absDir: string, relDir: string, depth: number, state: WalkState): CodeTreeEntry[] => {
    if (depth > maxDepth) {
      state.truncated = true;
      return [];
    }
    const entries: CodeTreeEntry[] = [];
    for (const entry of visibleEntries(absDir)) {
      if (state.count >= maxEntries) {
        state.truncated = true;
        break;
      }
      state.count += 1;
      const abs = join(absDir, entry.name);
      const path = relDir ? `${relDir}/${entry.name}` : entry.name;
      const isDir = entry.isDirectory();
      const described = describe(abs, entry.name, path, isDir);
      entries.push(isDir ? { ...described, children: listDir(abs, path, depth + 1, state) } : described);
    }
    return sortEntries(entries);
  };

  router.get('/root', (_req: Request, res: Response) => {
    try {
      respond(res, { root: codeRoot() });
    } catch (error) {
      fail(res, error instanceof Error ? error.message : String(error));
    }
  });

  /**
   * The whole workspace in one request, so the explorer (and Quick open) can see
   * every file rather than only the folders the user has already expanded.
   */
  router.get('/tree', (_req: Request, res: Response) => {
    try {
      if (!existsSync(codeRoot())) return fail(res, 'Workspace directory not found', 404);
      const state: WalkState = { count: 0, truncated: false };
      const entries = listDir(codeRoot(), '', 0, state);
      const body: CodeTreeResponse = { root: codeRoot(), entries, truncated: state.truncated };
      respond(res, body);
    } catch (error) {
      fail(res, error instanceof Error ? error.message : String(error));
    }
  });

  router.get('/files', (req: Request, res: Response) => {
    try {
      const rel = String(req.query.path ?? '');
      const dir = safeCodePath(rel);
      if (!dir) return fail(res, 'Invalid path', 400);
      if (!existsSync(dir)) return fail(res, 'Directory not found', 404);
      const entries = sortEntries(
        visibleEntries(dir).map((entry) =>
          describe(join(dir, entry.name), entry.name, rel ? `${rel}/${entry.name}` : entry.name, entry.isDirectory()),
        ),
      );
      respond(res, entries);
    } catch (error) {
      fail(res, error instanceof Error ? error.message : String(error));
    }
  });

  router.get('/file', (req: Request, res: Response) => {
    try {
      const rel = String(req.query.path ?? '');
      const file = safeCodePath(rel);
      if (!file || !rel) return fail(res, 'Invalid path', 400);
      if (!existsSync(file)) return fail(res, 'File not found', 404);
      const st = statSync(file);
      if (st.isDirectory()) return fail(res, 'Path is a directory', 400);
      if (st.size > MAX_CODE_FILE_BYTES) return fail(res, `File too large (${st.size} bytes)`, 413);
      const buf = readFileSync(file);
      if (buf.indexOf(0) !== -1) return fail(res, 'Binary file not supported', 415);
      respond(res, {
        path: rel,
        name: basename(file),
        content: buf.toString('utf8'),
        size: st.size,
        modifiedAt: st.mtime.toISOString(),
        category: getFileCategory(extname(file)),
        ...defined('mediaUrl', mediaUrlFor(file)),
      });
    } catch (error) {
      fail(res, error instanceof Error ? error.message : String(error));
    }
  });

  router.post('/file', (req: Request, res: Response) => {
    try {
      const { path: rel, content } = (req.body ?? {}) as { path?: unknown; content?: unknown };
      if (typeof rel !== 'string' || !rel.trim()) return fail(res, 'Missing path', 400);
      if (typeof content !== 'string') return fail(res, 'Missing content', 400);
      const file = safeCodePath(rel);
      if (!file) return fail(res, 'Invalid path', 400);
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
      if (!file || !rel) return fail(res, 'Invalid path', 400);
      if (!existsSync(file)) return fail(res, 'File not found', 404);
      if (statSync(file).isDirectory()) return fail(res, 'Cannot delete a directory', 400);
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
        return fail(res, 'Missing oldPath or newPath', 400);
      }
      const oldAbs = safeCodePath(oldPath);
      const newAbs = safeCodePath(newPath);
      if (!oldAbs || !newAbs) return fail(res, 'Invalid path', 400);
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
