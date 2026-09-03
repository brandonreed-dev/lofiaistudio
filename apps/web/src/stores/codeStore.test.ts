import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useCodeStore } from './codeStore';

const mockFetch = vi.fn();
global.fetch = mockFetch as any;

const okJson = (data: unknown) => ({
  ok: true,
  status: 200,
  json: async () => ({ success: true, data }),
});

describe('useCodeStore (code)', () => {
  beforeEach(() => {
    mockFetch.mockReset();
    useCodeStore.setState({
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

    await useCodeStore.getState().loadWorkspace();

    const s = useCodeStore.getState();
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

    await useCodeStore.getState().openFile('a.ts');
    expect(useCodeStore.getState().buffers).toHaveLength(1);
    const firstId = useCodeStore.getState().buffers[0]?.id;

    await useCodeStore.getState().openFile('a.ts');
    expect(useCodeStore.getState().buffers).toHaveLength(1);
    expect(useCodeStore.getState().buffers[0]?.id).toBe(firstId);
    expect(useCodeStore.getState().activeBufferId).toBe(firstId);
  });

  it('updateBuffer marks dirty and saveBuffer clears it', async () => {
    mockFetch.mockResolvedValue(okJson({ name: 'a.ts', content: 'hello' }));
    await useCodeStore.getState().openFile('a.ts');
    const id = useCodeStore.getState().buffers[0]!.id;

    useCodeStore.getState().updateBuffer(id, 'hello world');
    expect(useCodeStore.getState().buffers[0]!.modified).toBe(true);

    mockFetch.mockResolvedValue(okJson({ ok: true, path: 'a.ts' }));
    await useCodeStore.getState().saveBuffer(id);
    expect(useCodeStore.getState().buffers[0]!.modified).toBe(false);
    expect(mockFetch).toHaveBeenCalledWith(
      '/api/code/file',
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('deleteFile removes the buffer and refreshes the cwd listing', async () => {
    mockFetch.mockResolvedValue(okJson({ name: 'a.ts', content: '' }));
    await useCodeStore.getState().openFile('a.ts');
    const id = useCodeStore.getState().buffers[0]!.id;
    useCodeStore.getState().setActiveBuffer(id);

    await useCodeStore.getState().deleteFile('a.ts');

    const s = useCodeStore.getState();
    expect(s.buffers).toHaveLength(0);
    expect(s.activeBufferId).toBeNull();
    expect(mockFetch).toHaveBeenCalledWith('/api/code/file?path=a.ts', expect.objectContaining({ method: 'DELETE' }));
  });
});
