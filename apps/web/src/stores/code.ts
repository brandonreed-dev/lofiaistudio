import { create } from 'zustand';
import { api } from '@/lib/api';
import { readJsonStorage, writeJsonStorage } from '@/lib/storage';

export type NeovimMode = 'normal' | 'insert' | 'visual' | 'replace';

export interface CodeFileNode {
  name: string;
  path: string;
  type: 'dir' | 'file';
  size?: number;
  modifiedAt?: string;
}

export interface NeovimBuffer {
  id: string;
  name: string;
  path: string;
  content: string;
  savedContent: string;
  modified: boolean;
}

const OPEN_PATHS_KEY = 'localai-code-open-paths';
const basename = (path: string) => path.split('/').pop() || path;

export function getOpenBufferPaths(): string[] {
  return readJsonStorage<string[]>(OPEN_PATHS_KEY, []);
}

function persistOpenPaths(buffers: NeovimBuffer[]) {
  writeJsonStorage(OPEN_PATHS_KEY, buffers.map((b) => b.path));
}

export interface CodeStore {
  connected: boolean;
  root: string | null;
  cwd: string;
  entries: CodeFileNode[];
  buffers: NeovimBuffer[];
  activeBufferId: string | null;
  mode: NeovimMode;
  cursor: { line: number; column: number };
  lastError: string | null;

  loadWorkspace: (subdir?: string) => Promise<void>;
  setWorkspace: (dir: string) => Promise<void>;
  openFile: (path: string) => Promise<void>;
  newFile: (path: string) => Promise<void>;
  updateBuffer: (id: string, content: string) => void;
  saveBuffer: (id: string) => Promise<void>;
  saveAll: () => Promise<void>;
  closeBuffer: (id: string) => void;
    deleteFile: (path: string) => Promise<void>;
  renameFile: (oldPath: string, newPath: string) => Promise<void>;
  setActiveBuffer: (id: string | null) => void;
  setMode: (mode: NeovimMode) => void;
  setCursor: (cursor: { line: number; column: number }) => void;
  setLastError: (error: string | null) => void;
}

export const useNeovimStore = create<CodeStore>((set, get) => ({
  connected: false,
  root: null,
  cwd: '',
  entries: [],
  buffers: [],
  activeBufferId: null,
  mode: 'normal',
  cursor: { line: 1, column: 1 },
  lastError: null,

  loadWorkspace: async (subdir) => {
    try {
      const { root } = await api<{ root: string }>('/api/code/root');
      const cwd = subdir ?? '';
      const entries = await api<CodeFileNode[]>(`/api/code/files?path=${encodeURIComponent(cwd)}`);
      set({ connected: true, root, cwd, entries, lastError: null });
    } catch (err) {
      set({ connected: false, lastError: err instanceof Error ? err.message : 'Failed to connect to workspace' });
    }
  },

  setWorkspace: async (dir) => {
    try {
      const entries = await api<CodeFileNode[]>(`/api/code/files?path=${encodeURIComponent(dir)}`);
      set({ cwd: dir, entries, connected: true, lastError: null });
    } catch (err) {
      set({ lastError: err instanceof Error ? err.message : 'Failed to load folder' });
    }
  },

  openFile: async (path) => {
    const existing = get().buffers.find((b) => b.path === path);
    if (existing) {
      set({ activeBufferId: existing.id });
      return;
    }
    try {
      const data = await api<{ name: string; content: string }>(
        `/api/code/file?path=${encodeURIComponent(path)}`
      );
      const buffer: NeovimBuffer = {
        id: crypto.randomUUID(),
        name: data.name || basename(path),
        path,
        content: data.content,
        savedContent: data.content,
        modified: false,
      };
      const buffers = [...get().buffers, buffer];
      set({ buffers, activeBufferId: buffer.id });
      persistOpenPaths(buffers);
    } catch (err) {
      set({ lastError: err instanceof Error ? err.message : 'Failed to open file' });
    }
  },

  newFile: async (path) => {
    try {
      await api('/api/code/file', {
        method: 'POST',
        body: JSON.stringify({ path, content: '' }),
      });
      await get().openFile(path);
      await get().setWorkspace(get().cwd);
    } catch (err) {
      set({ lastError: err instanceof Error ? err.message : 'Failed to create file' });
    }
  },

    updateBuffer: (id, content) =>
    set((state) => ({
      buffers: state.buffers.map((b) =>
        b.id === id ? { ...b, content, modified: content !== b.savedContent } : b
      ),
    })),

  saveBuffer: async (id) => {
    const buffer = get().buffers.find((b) => b.id === id);
    if (!buffer) return;
    try {
      await api('/api/code/file', {
        method: 'POST',
        body: JSON.stringify({ path: buffer.path, content: buffer.content }),
      });
      set((state) => ({
        buffers: state.buffers.map((b) =>
          b.id === id ? { ...b, savedContent: buffer.content, modified: false } : b
        ),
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
          body: JSON.stringify({ path: buffer.path, content: buffer.content }),
        });
      }
      set((state) => ({
        buffers: state.buffers.map((b) =>
          b.modified ? { ...b, savedContent: b.content, modified: false } : b
        ),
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
      await api(`/api/code/file?path=${encodeURIComponent(path)}`, { method: 'DELETE' });
      const prevActive = get().activeBufferId;
      const buffers = get().buffers.filter((b) => b.path !== path);
      set({
        buffers,
        activeBufferId: buffers.some((b) => b.id === prevActive) ? prevActive : (buffers[0]?.id ?? null),
      });
      persistOpenPaths(buffers);
      await get().setWorkspace(get().cwd);
    } catch (err) {
      set({ lastError: err instanceof Error ? err.message : 'Failed to delete file' });
    }
  },

    renameFile: async (oldPath, newPath) => {
    try {
      await api('/api/code/rename', {
        method: 'POST',
        body: JSON.stringify({ oldPath, newPath }),
      });
            const buffers = get().buffers.map((b) =>
        b.path === oldPath ? { ...b, path: newPath, name: basename(newPath) } : b
      );
      set({ buffers });
      persistOpenPaths(buffers);
      await get().setWorkspace(get().cwd);
    } catch (err) {
      set({ lastError: err instanceof Error ? err.message : 'Failed to rename file' });
    }
  },

  setActiveBuffer: (id) => set({ activeBufferId: id }),
  setMode: (mode) => set({ mode }),
  setCursor: (cursor) => set({ cursor }),
  setLastError: (lastError) => set({ lastError }),
}));
