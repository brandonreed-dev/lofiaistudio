import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useNeovimStore } from './code';

const mockFetch = vi.fn();
global.fetch = mockFetch as any;

const okJson = (data: unknown) => ({
  ok: true,
  status: 200,
  json: async () => ({ success: true, data }),
});

describe('useNeovimStore (code)', () => {
  beforeEach(() => {
    mockFetch.mockReset();
    useNeovimStore.setState({
      connected: false,
      root: null,
      cwd: '',
      entries: [],
      buffers: [],
      activeBufferId: null,
      mode: 'normal',
      cursor: { line: 1, column: 1 },
      lastError: null,
    });
  });

  it('loadWorkspace fetches root and the cwd file listing', async () => {
    mockFetch.mockImplementation(async (path: string) => {
      if (path === '/api/code/root') return okJson({ root: '/tmp/workspace' });
      if (String(path).startsWith('/api/code/files?path=')) {
        return okJson([{ name: 'main.ts', path: 'main.ts', type: 'file', size: 12 }]);
      }
      return okJson(null);
    });

    await useNeovimStore.getState().loadWorkspace();

    const s = useNeovimStore.getState();
    expect(s.connected).toBe(true);
    expect(s.root).toBe('/tmp/workspace');
    expect(s.cwd).toBe('');
    expect(s.entries).toEqual([
      expect.objectContaining({ name: 'main.ts', path: 'main.ts', type: 'file' }),
    ]);
    expect(s.lastError).toBeNull();
  });

  it('openFile dedupes an already-open buffer', async () => {
    mockFetch.mockResolvedValue(okJson({ name: 'a.ts', content: 'hello' }));

    await useNeovimStore.getState().openFile('a.ts');
    expect(useNeovimStore.getState().buffers).toHaveLength(1);
    const firstId = useNeovimStore.getState().buffers[0]?.id;

    await useNeovimStore.getState().openFile('a.ts');
    expect(useNeovimStore.getState().buffers).toHaveLength(1);
    expect(useNeovimStore.getState().buffers[0]?.id).toBe(firstId);
    expect(useNeovimStore.getState().activeBufferId).toBe(firstId);
  });

  it('updateBuffer marks dirty and saveBuffer clears it', async () => {
    mockFetch.mockResolvedValue(okJson({ name: 'a.ts', content: 'hello' }));
    await useNeovimStore.getState().openFile('a.ts');
    const id = useNeovimStore.getState().buffers[0]!.id;

    useNeovimStore.getState().updateBuffer(id, 'hello world');
    expect(useNeovimStore.getState().buffers[0]!.modified).toBe(true);

    mockFetch.mockResolvedValue(okJson({ ok: true, path: 'a.ts' }));
    await useNeovimStore.getState().saveBuffer(id);
    expect(useNeovimStore.getState().buffers[0]!.modified).toBe(false);
    expect(mockFetch).toHaveBeenCalledWith(
      '/api/code/file',
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('deleteFile removes the buffer and refreshes the cwd listing', async () => {
    mockFetch.mockResolvedValue(okJson({ name: 'a.ts', content: '' }));
    await useNeovimStore.getState().openFile('a.ts');
    const id = useNeovimStore.getState().buffers[0]!.id;
    useNeovimStore.getState().setActiveBuffer(id);

    await useNeovimStore.getState().deleteFile('a.ts');

    const s = useNeovimStore.getState();
    expect(s.buffers).toHaveLength(0);
    expect(s.activeBufferId).toBeNull();
    expect(mockFetch).toHaveBeenCalledWith('/api/code/file?path=a.ts', expect.objectContaining({ method: 'DELETE' }));
  });
});
