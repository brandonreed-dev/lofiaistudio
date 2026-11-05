import { create } from 'zustand';
import { defined } from '@lofiaistudio/shared';
import type { CodeTreeEntry, CodeWorkspace, CodeWorkspaceList, FileCategory } from '@lofiaistudio/shared';
import { api } from '@/lib/api';
import { readJsonStorage, writeJsonStorage } from '@/lib/storage';
import { STORAGE_KEYS } from './shared';
import { findEntry, parentDir, replaceDirChildren } from '@/components/panels/code/codeTreeHelpers';
import type { CodeAssistantMessage, CodeRightTab } from '@/components/panels/code/types';

/**
 * The Code panel's domain state.
 *
 * The workspace is one nested tree (`GET /api/code/tree`, server-capped) rather than
 * the single directory the panel used to list, because the explorer renders the whole
 * workspace and Quick open has to search all of it. A single folder can still be
 * re-read on its own (`refreshDir`) after a create, delete or rename — that is the
 * cheap request, and it leaves every other expanded folder untouched.
 */

/** A workspace entry — the shared route contract, so the two cannot drift. */
export type CodeFileNode = CodeTreeEntry;

/**
 * An open tab.
 *
 * A buffer is either **textual** (fetched into `content`) or a **preview** (an image,
 * a clip, a mesh): the preview case has no content to edit, which is why `category`
 * and `mediaUrl` travel with it — the surface renders from them, and the route would
 * refuse to serve the bytes as text anyway.
 */
export interface CodeBuffer {
  id: string;
  name: string;
  path: string;
  category: FileCategory;
  content: string;
  savedContent: string;
  modified: boolean;
  mediaUrl?: string;
  size?: number;
}

const OPEN_PATHS_KEY = STORAGE_KEYS.code.openPaths;

const basename = (path: string) => path.split('/').pop() || path;

/** A file the panel opens in the editor rather than previewing. */
const isTextual = (category: FileCategory) => category === 'text' || category === 'json';

export function getOpenBufferPaths(): string[] {
  return readJsonStorage<string[]>(OPEN_PATHS_KEY, []);
}

function persistOpenPaths(buffers: CodeBuffer[]) {
  writeJsonStorage(
    OPEN_PATHS_KEY,
    buffers.map((b) => b.path),
  );
}

/** The slice of the panel's view state that survives a reload. */
interface PersistedView {
  expanded: string[];
  /** The workspace root the panel was showing, e.g. `storage:comfyui` or `repo:project-lofiaistudio`. */
  workspaceId: string;
  rightPanel: CodeRightTab | null;
  problemsOpen: boolean;
  fontSize: number;
}

export const DEFAULT_FONT_SIZE = 13;
export const MIN_FONT_SIZE = 11;
export const MAX_FONT_SIZE = 20;

function readPersistedView(): PersistedView {
  const stored = readJsonStorage<Partial<PersistedView>>(STORAGE_KEYS.code.view, {});
  return {
    expanded: Array.isArray(stored.expanded) ? stored.expanded.filter((p) => typeof p === 'string') : [],
    rightPanel:
      stored.rightPanel === 'assistant' || stored.rightPanel === 'outline' || stored.rightPanel === 'tree'
        ? stored.rightPanel
        : 'assistant',
    problemsOpen: stored.problemsOpen === true,
    fontSize: clampFontSize(stored.fontSize),
    workspaceId: typeof stored.workspaceId === 'string' ? stored.workspaceId : '',
  };
}

/** Keeps a font size inside the range the toolbar can step through. */
export function clampFontSize(size: unknown): number {
  const value = typeof size === 'number' && Number.isFinite(size) ? Math.round(size) : DEFAULT_FONT_SIZE;
  return Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, value));
}

export interface CodeStore {
  connected: boolean;
  root: string | null;
  /** Every root the server offers, with the project each belongs to. */
  workspaces: CodeWorkspace[];
  /** The root being browsed (`storage:<id>` or `repo:<projectId>`). */
  workspaceId: string;
  tree: CodeFileNode[];
  /** True when the server's walk hit a cap — surfaced, never hidden. */
  treeTruncated: boolean;
  /** Directory paths the explorer has open. */
  expanded: string[];
  buffers: CodeBuffer[];
  activeBufferId: string | null;
  cursor: { line: number; column: number; selectionLength: number };
  rightPanel: CodeRightTab | null;
  problemsOpen: boolean;
  fontSize: number;
  assistantMessages: CodeAssistantMessage[];
  lastError: string | null;

  loadWorkspace: () => Promise<void>;
  /** Switch roots: the tree, the buffers and the expanded set belong to the one being left. */
  setWorkspace: (workspaceId: string) => void;
  /** Re-read one directory (after a create, delete or rename). */
  refreshDir: (dir: string) => Promise<void>;
  toggleDir: (path: string) => void;
  expandDirs: (paths: string[]) => void;

  openFile: (path: string) => Promise<void>;
  newFile: (path: string) => Promise<void>;
  updateBuffer: (id: string, content: string) => void;
  saveBuffer: (id: string) => Promise<void>;
  saveAll: () => Promise<void>;
  closeBuffer: (id: string) => void;
  deleteFile: (path: string) => Promise<void>;
  renameFile: (oldPath: string, newPath: string) => Promise<void>;
  setActiveBuffer: (id: string | null) => void;
  setCursor: (cursor: { line: number; column: number; selectionLength: number }) => void;
  setLastError: (error: string | null) => void;

  setRightPanel: (tab: CodeRightTab | null) => void;
  setProblemsOpen: (open: boolean) => void;
  /** True while the editor area shows the diff against the saved copy. */
  showDiff: boolean;
  setShowDiff: (show: boolean) => void;
  setFontSize: (size: number) => void;
  pushAssistantMessage: (message: CodeAssistantMessage) => void;
  clearAssistantMessages: () => void;
}

const view = readPersistedView();

/**
 * A code route, scoped to the workspace being browsed.
 *
 * The workspace travels on every call — read, write, delete and rename — so a file can never be
 * edited in a root the panel is not showing. An empty id means "the server's default", which is the
 * outputs root, so an install that has never picked one behaves exactly as it did before.
 */
function withWorkspace(path: string, workspaceId: string): string {
  if (!workspaceId) return path;
  const separator = path.includes('?') ? '&' : '?';
  return `${path}${separator}workspace=${encodeURIComponent(workspaceId)}`;
}

function persistView(state: CodeStore) {
  writeJsonStorage(STORAGE_KEYS.code.view, {
    expanded: state.expanded,
    rightPanel: state.rightPanel,
    problemsOpen: state.problemsOpen,
    fontSize: state.fontSize,
    workspaceId: state.workspaceId,
  } satisfies PersistedView);
}

export const useCodeStore = create<CodeStore>((set, get) => ({
  connected: false,
  root: null,
  workspaces: [],
  workspaceId: view.workspaceId,
  tree: [],
  treeTruncated: false,
  expanded: view.expanded,
  buffers: [],
  activeBufferId: null,
  cursor: { line: 1, column: 1, selectionLength: 0 },
  rightPanel: view.rightPanel,
  problemsOpen: view.problemsOpen,
  showDiff: false,
  fontSize: view.fontSize,
  assistantMessages: [],
  lastError: null,

  loadWorkspace: async () => {
    try {
      // The list first: it is what tells the panel which root it is showing, and a stored id that
      // names a workspace the server no longer offers falls back to the default rather than
      // rendering an empty explorer with no explanation.
      let workspaces = get().workspaces;
      let workspaceId = get().workspaceId;
      if (workspaces.length === 0) {
        const list = await api<CodeWorkspaceList>('/api/code/workspaces');
        workspaces = list.workspaces;
        if (!workspaces.some((workspace) => workspace.id === workspaceId)) {
          workspaceId = list.defaultWorkspaceId || workspaces[0]?.id || '';
        }
      }
      const body = await api<{ root: string; entries: CodeFileNode[]; truncated: boolean }>(
        withWorkspace('/api/code/tree', workspaceId),
      );
      set({
        connected: true,
        workspaces,
        workspaceId,
        root: body.root,
        tree: body.entries,
        treeTruncated: body.truncated === true,
        lastError: null,
      });
    } catch (err) {
      set({ connected: false, lastError: err instanceof Error ? err.message : 'Failed to connect to workspace' });
    }
  },

  setWorkspace: (workspaceId) => {
    if (workspaceId === get().workspaceId) return;
    // The tree, the open buffers and the expanded folders all belong to the root being left: carrying
    // them over would show files under paths that do not exist in the new one.
    set({
      workspaceId,
      tree: [],
      expanded: [],
      buffers: [],
      activeBufferId: null,
      root: null,
      lastError: null,
    });
    writeJsonStorage(STORAGE_KEYS.code.view, {
      expanded: [],
      rightPanel: get().rightPanel,
      problemsOpen: get().problemsOpen,
      fontSize: get().fontSize,
      workspaceId,
    } satisfies PersistedView);
    void get().loadWorkspace();
  },

  refreshDir: async (dir) => {
    try {
      const children = await api<CodeFileNode[]>(
        withWorkspace(`/api/code/files?path=${encodeURIComponent(dir)}`, get().workspaceId),
      );
      set((state) => ({ tree: replaceDirChildren(state.tree, dir, children), lastError: null }));
    } catch (err) {
      set({ lastError: err instanceof Error ? err.message : 'Failed to refresh folder' });
    }
  },

  toggleDir: (path) =>
    set((state) => {
      const expanded = state.expanded.includes(path)
        ? state.expanded.filter((entry) => entry !== path)
        : [...state.expanded, path];
      const next = { ...state, expanded };
      persistView(next);
      return { expanded };
    }),

  expandDirs: (paths) =>
    set((state) => {
      const expanded = Array.from(new Set([...state.expanded, ...paths]));
      const next = { ...state, expanded };
      persistView(next);
      return { expanded };
    }),

  openFile: async (path) => {
    const existing = get().buffers.find((b) => b.path === path);
    if (existing) {
      set({ activeBufferId: existing.id });
      return;
    }
    const entry = findEntry(get().tree, path);
    if (entry?.type === 'dir') return;

    // A non-textual file is never fetched: the route refuses to serve its bytes as
    // text, and the surface renders a preview from the entry's own `mediaUrl`.
    if (entry && !isTextual(entry.category)) {
      const buffer: CodeBuffer = {
        id: crypto.randomUUID(),
        name: entry.name,
        path,
        category: entry.category,
        content: '',
        savedContent: '',
        modified: false,
        ...defined('mediaUrl', entry.mediaUrl),
        ...defined('size', entry.size),
      };
      const buffers = [...get().buffers, buffer];
      set({ buffers, activeBufferId: buffer.id });
      persistOpenPaths(buffers);
      return;
    }

    try {
      const data = await api<{
        name: string;
        content: string;
        category?: FileCategory;
        mediaUrl?: string;
        size?: number;
      }>(withWorkspace(`/api/code/file?path=${encodeURIComponent(path)}`, get().workspaceId));
      const buffer: CodeBuffer = {
        id: crypto.randomUUID(),
        name: data.name || basename(path),
        path,
        category: data.category ?? entry?.category ?? 'text',
        content: data.content,
        savedContent: data.content,
        modified: false,
        ...defined('mediaUrl', data.mediaUrl ?? entry?.mediaUrl),
        ...defined('size', data.size ?? entry?.size),
      };
      const buffers = [...get().buffers, buffer];
      set({ buffers, activeBufferId: buffer.id, lastError: null });
      persistOpenPaths(buffers);
    } catch (err) {
      set({ lastError: err instanceof Error ? err.message : 'Failed to open file' });
    }
  },

  newFile: async (path) => {
    try {
      await api('/api/code/file', {
        method: 'POST',
        body: JSON.stringify({ path, content: '', workspace: get().workspaceId }),
      });
      await get().refreshDir(parentDir(path));
      await get().openFile(path);
    } catch (err) {
      set({ lastError: err instanceof Error ? err.message : 'Failed to create file' });
    }
  },

  updateBuffer: (id, content) =>
    set((state) => ({
      buffers: state.buffers.map((b) => (b.id === id ? { ...b, content, modified: content !== b.savedContent } : b)),
    })),

  saveBuffer: async (id) => {
    const buffer = get().buffers.find((b) => b.id === id);
    if (!buffer) return;
    try {
      await api('/api/code/file', {
        method: 'POST',
        body: JSON.stringify({ path: buffer.path, content: buffer.content, workspace: get().workspaceId }),
      });
      set((state) => ({
        buffers: state.buffers.map((b) => (b.id === id ? { ...b, savedContent: buffer.content, modified: false } : b)),
      }));
    } catch (err) {
      set({ lastError: err instanceof Error ? err.message : 'Failed to save file' });
    }
  },

  saveAll: async () => {
    const dirty = get().buffers.filter((b) => b.modified);
    if (dirty.length === 0) return;
    try {
      for (const buffer of dirty) {
        await api('/api/code/file', {
          method: 'POST',
          body: JSON.stringify({ path: buffer.path, content: buffer.content, workspace: get().workspaceId }),
        });
      }
      set((state) => ({
        buffers: state.buffers.map((b) => (b.modified ? { ...b, savedContent: b.content, modified: false } : b)),
      }));
    } catch (err) {
      set({ lastError: err instanceof Error ? err.message : 'Failed to save all' });
    }
  },

  closeBuffer: (id) => {
    const buffers = get().buffers.filter((b) => b.id !== id);
    set((state) => ({
      buffers,
      activeBufferId: state.activeBufferId === id ? (buffers[0]?.id ?? null) : state.activeBufferId,
    }));
    persistOpenPaths(buffers);
  },

  deleteFile: async (path) => {
    try {
      await api(withWorkspace(`/api/code/file?path=${encodeURIComponent(path)}`, get().workspaceId), {
        method: 'DELETE',
      });
      const prevActive = get().activeBufferId;
      const buffers = get().buffers.filter((b) => b.path !== path);
      set({
        buffers,
        activeBufferId: buffers.some((b) => b.id === prevActive) ? prevActive : (buffers[0]?.id ?? null),
      });
      persistOpenPaths(buffers);
      await get().refreshDir(parentDir(path));
    } catch (err) {
      set({ lastError: err instanceof Error ? err.message : 'Failed to delete file' });
    }
  },

  renameFile: async (oldPath, newPath) => {
    try {
      await api('/api/code/rename', {
        method: 'POST',
        body: JSON.stringify({ oldPath, newPath, workspace: get().workspaceId }),
      });
      const buffers = get().buffers.map((b) =>
        b.path === oldPath ? { ...b, path: newPath, name: basename(newPath) } : b,
      );
      set({ buffers });
      persistOpenPaths(buffers);
      // Both ends can move the tree, and only the folder that changed is re-read.
      await get().refreshDir(parentDir(oldPath));
      if (parentDir(newPath) !== parentDir(oldPath)) await get().refreshDir(parentDir(newPath));
    } catch (err) {
      set({ lastError: err instanceof Error ? err.message : 'Failed to rename file' });
    }
  },

  setActiveBuffer: (id) => set({ activeBufferId: id, showDiff: false }),
  setShowDiff: (showDiff) => set({ showDiff }),
  setCursor: (cursor) => set({ cursor }),
  setLastError: (lastError) => set({ lastError }),

  setRightPanel: (rightPanel) =>
    set((state) => {
      persistView({ ...state, rightPanel });
      return { rightPanel };
    }),

  setProblemsOpen: (problemsOpen) =>
    set((state) => {
      persistView({ ...state, problemsOpen });
      return { problemsOpen };
    }),

  setFontSize: (size) =>
    set((state) => {
      const fontSize = clampFontSize(size);
      persistView({ ...state, fontSize });
      return { fontSize };
    }),

  pushAssistantMessage: (message) => set((state) => ({ assistantMessages: [...state.assistantMessages, message] })),
  clearAssistantMessages: () => set({ assistantMessages: [] }),
}));
