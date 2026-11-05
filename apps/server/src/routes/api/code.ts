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
import type { CodeFileEntry, CodeTreeEntry, CodeTreeResponse, CodeWorkspaceList } from '@lofiaistudio/shared';
import { getFileCategory } from '../../services/outputMimeTypes.js';
import { STUDIO_OUTPUT_URL_PREFIX } from '../../services/outputs.js';
import { SKIPPED_DIR_NAMES } from '../../services/directoryWalk.js';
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

/**
 * One root the Code panel can browse.
 *
 * A workspace is **project-attributed**: the Studio's output directories are studio-wide (Internal),
 * and the `LoFi AI Studio` project models this repository, so its checkout is its own workspace.
 * `servesMedia` is the difference that matters to the UI — a storage root sits under the
 * `/api/files/:sourceId` mount, so its entries carry a `mediaUrl`; a repository does not, and the
 * panel says so instead of pointing an `<img>` at a URL that would 404.
 */
export interface CodeWorkspaceDefinition {
  id: string;
  label: string;
  kind: 'storage' | 'repo';
  projectId: string;
  root: string;
  /** Root of the static media mount for this workspace. Defaults to the workspace root. */
  mediaRoot?: string;
  /** URL prefix the media root is served at. Defaults to the Studio outputs mount. */
  mediaPrefix?: string;
  /** False for a root whose files are not served as media (a repository). */
  servesMedia?: boolean;
  note?: string;
}

export interface CodeRouterOptions {
  /** Absolute path the default workspace is rooted at. */
  root: string;
  /** Root of the static media mount. Defaults to the workspace root. */
  mediaRoot?: string;
  /** URL prefix `mediaRoot` is served at. Defaults to the Studio outputs mount. */
  mediaPrefix?: string;
  /** Directory nesting `GET /tree` walks before it stops. */
  maxDepth?: number;
  /** Entries `GET /tree` returns before it stops. */
  maxEntries?: number;
  /**
   * Every root the panel may open.
   *
   * Optional so a bare router (a test, a single-root deployment) behaves exactly as before; `root`
   * then becomes the one workspace, under {@link DEFAULT_CODE_WORKSPACE_ID}.
   */
  workspaces?: CodeWorkspaceDefinition[];
}

/** The id the one-workspace form answers to, and the panel's default. */
export const DEFAULT_CODE_WORKSPACE_ID = 'storage:lofiaistudio';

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
  workspaces,
}: CodeRouterOptions): Router {
  const router = Router();

  /** The roots this router serves. One, when the caller named no list. */
  const workspaceList = (): CodeWorkspaceDefinition[] =>
    workspaces && workspaces.length > 0
      ? workspaces
      : [{ id: DEFAULT_CODE_WORKSPACE_ID, label: 'LoFi AI Studio Outputs', kind: 'storage', projectId: '', root }];

  /**
   * The workspace a request names, or the first one.
   *
   * `null` means the caller named a workspace that does not exist — a 400, not a silent fall back to
   * the default, because editing a file in a root the user did not pick is exactly the mistake a
   * fall back would hide.
   */
  const workspaceFor = (req: Request): CodeWorkspaceDefinition | null => {
    const list = workspaceList();
    const requested =
      typeof req.query.workspace === 'string'
        ? req.query.workspace
        : typeof (req.body as { workspace?: unknown } | undefined)?.workspace === 'string'
          ? (req.body as { workspace: string }).workspace
          : '';
    if (!requested) return list[0] ?? null;
    return list.find((candidate) => candidate.id === requested) ?? null;
  };

  const rootOf = (ws: CodeWorkspaceDefinition) => ws.root;

  const safeCodePath = (ws: CodeWorkspaceDefinition, rel: string): string | null => {
    const abs = resolve(rootOf(ws), rel || '.');
    const relCheck = relative(rootOf(ws), abs);
    if (relCheck.startsWith('..') || isAbsolute(relCheck)) return null;
    return abs;
  };

  /**
   * The URL this file is served at, or `undefined` when it is not servable.
   *
   * A workspace that does not serve media (a repository) answers `undefined` for everything, so the
   * panel shows "not served" rather than a broken element. `relative` settles the case question on
   * Windows too, so a mount whose configured spelling differs from the workspace path still matches.
   */
  const mediaUrlFor = (ws: CodeWorkspaceDefinition, abs: string): string | undefined => {
    if (ws.servesMedia === false) return undefined;
    const servedRoot = ws.mediaRoot ?? mediaRoot ?? rootOf(ws);
    const servedPrefix = ws.mediaPrefix ?? mediaPrefix ?? STUDIO_OUTPUT_URL_PREFIX;
    const rel = relative(servedRoot, abs);
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) return undefined;
    return `${servedPrefix}/${rel.split(sep).map(encodeURIComponent).join('/')}`;
  };

  /** The metadata every listing shares; the tree adds `children` on top. */
  const describe = (
    ws: CodeWorkspaceDefinition,
    abs: string,
    name: string,
    path: string,
    isDir: boolean,
  ): CodeFileEntry => {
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
      ...defined('mediaUrl', isDir ? undefined : mediaUrlFor(ws, abs)),
    };
  };

  /**
   * The entries a listing may show: no dotfiles, no build/vendor directories, and
   * no symlinks.
   *
   * The rule itself lives in `services/directoryWalk.ts` so the Storage panel's
   * per-source totals cannot count a folder this listing hides.
   */
  const visibleEntries = (dir: string): Dirent[] => {
    try {
      return readdirSync(dir, { withFileTypes: true }).filter(
        (entry) => !entry.name.startsWith('.') && !SKIPPED_DIR_NAMES.has(entry.name) && !entry.isSymbolicLink(),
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

  const listDir = (
    ws: CodeWorkspaceDefinition,
    absDir: string,
    relDir: string,
    depth: number,
    state: WalkState,
  ): CodeTreeEntry[] => {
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
      const described = describe(ws, abs, entry.name, path, isDir);
      entries.push(isDir ? { ...described, children: listDir(ws, abs, path, depth + 1, state) } : described);
    }
    return sortEntries(entries);
  };

  router.get('/workspaces', (_req: Request, res: Response) => {
    try {
      const list = workspaceList();
      const body: CodeWorkspaceList = {
        workspaces: list.map((ws) => ({
          id: ws.id,
          label: ws.label,
          kind: ws.kind,
          projectId: ws.projectId,
          root: ws.root,
          servesMedia: ws.servesMedia !== false,
          ...defined('note', ws.note),
        })),
        defaultWorkspaceId: list[0]?.id ?? DEFAULT_CODE_WORKSPACE_ID,
      };
      respond(res, body);
    } catch (error) {
      fail(res, error instanceof Error ? error.message : String(error));
    }
  });

  router.get('/root', (req: Request, res: Response) => {
    try {
      const ws = workspaceFor(req);
      if (!ws) return fail(res, 'Unknown workspace', 400);
      respond(res, { root: rootOf(ws), workspace: ws.id });
    } catch (error) {
      fail(res, error instanceof Error ? error.message : String(error));
    }
  });

  /**
   * The whole workspace in one request, so the explorer (and Quick open) can see
   * every file rather than only the folders the user has already expanded.
   */
  router.get('/tree', (req: Request, res: Response) => {
    try {
      const ws = workspaceFor(req);
      if (!ws) return fail(res, 'Unknown workspace', 400);
      if (!existsSync(rootOf(ws))) return fail(res, 'Workspace directory not found', 404);
      const state: WalkState = { count: 0, truncated: false };
      const entries = listDir(ws, rootOf(ws), '', 0, state);
      const body: CodeTreeResponse = { root: rootOf(ws), entries, truncated: state.truncated };
      respond(res, body);
    } catch (error) {
      fail(res, error instanceof Error ? error.message : String(error));
    }
  });

  router.get('/files', (req: Request, res: Response) => {
    try {
      const ws = workspaceFor(req);
      if (!ws) return fail(res, 'Unknown workspace', 400);
      const rel = String(req.query.path ?? '');
      const dir = safeCodePath(ws, rel);
      if (!dir) return fail(res, 'Invalid path', 400);
      if (!existsSync(dir)) return fail(res, 'Directory not found', 404);
      const entries = sortEntries(
        visibleEntries(dir).map((entry) =>
          describe(
            ws,
            join(dir, entry.name),
            entry.name,
            rel ? `${rel}/${entry.name}` : entry.name,
            entry.isDirectory(),
          ),
        ),
      );
      respond(res, entries);
    } catch (error) {
      fail(res, error instanceof Error ? error.message : String(error));
    }
  });

  router.get('/file', (req: Request, res: Response) => {
    try {
      const ws = workspaceFor(req);
      if (!ws) return fail(res, 'Unknown workspace', 400);
      const rel = String(req.query.path ?? '');
      const file = safeCodePath(ws, rel);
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
        ...defined('mediaUrl', mediaUrlFor(ws, file)),
      });
    } catch (error) {
      fail(res, error instanceof Error ? error.message : String(error));
    }
  });

  router.post('/file', (req: Request, res: Response) => {
    try {
      const ws = workspaceFor(req);
      if (!ws) return fail(res, 'Unknown workspace', 400);
      const { path: rel, content } = (req.body ?? {}) as { path?: unknown; content?: unknown };
      if (typeof rel !== 'string' || !rel.trim()) return fail(res, 'Missing path', 400);
      if (typeof content !== 'string') return fail(res, 'Missing content', 400);
      const file = safeCodePath(ws, rel);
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
      const ws = workspaceFor(req);
      if (!ws) return fail(res, 'Unknown workspace', 400);
      const rel = String(req.query.path ?? '');
      const file = safeCodePath(ws, rel);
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
      const ws = workspaceFor(req);
      if (!ws) return fail(res, 'Unknown workspace', 400);
      const { oldPath, newPath } = (req.body ?? {}) as { oldPath?: unknown; newPath?: unknown };
      if (typeof oldPath !== 'string' || typeof newPath !== 'string' || !oldPath.trim() || !newPath.trim()) {
        return fail(res, 'Missing oldPath or newPath', 400);
      }
      const oldAbs = safeCodePath(ws, oldPath);
      const newAbs = safeCodePath(ws, newPath);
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
