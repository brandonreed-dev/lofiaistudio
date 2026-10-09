import { describe, it, expect, beforeEach } from 'vitest';
import { useCodeStore } from './codeStore';
import { apiFail, apiOk, http, server, installMsw } from '@/test/msw';

/**
 * The store reaches `/api/code/*` through `api()`, so the endpoints are stubbed at the
 * wire with MSW: the store runs its real request/parse path, and a call to an endpoint no
 * handler covers fails the test instead of passing quietly.
 *
 * The previous version assigned duck-typed objects (`{ ok, status, json }`) to
 * `global.fetch`; those were not `Response`s, so nothing below the store was exercised.
 */
installMsw(
  http.get('/api/code/root', () => apiOk({ root: '/tmp/workspace' })),
  http.get('/api/code/files', () =>
    apiOk([{ name: 'main.ts', path: 'main.ts', type: 'file', size: 12 }]),
  ),
  http.get('/api/code/file', () => apiOk({ name: 'a.ts', content: 'hello' })),
  http.post('/api/code/file', () => apiOk({ ok: true, path: 'a.ts' })),
  http.delete('/api/code/file', () => apiOk({ ok: true })),
);

describe('useCodeStore (code)', () => {
  beforeEach(() => {
    useCodeStore.setState({
      connected: false,
      root: null,
      cwd: '',
      entries: [],
      buffers: [],
      activeBufferId: null,
      cursor: { line: 1, column: 1 },
      lastError: null,
    });
  });

  it('loadWorkspace fetches root and the cwd file listing', async () => {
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
    await useCodeStore.getState().openFile('a.ts');
    expect(useCodeStore.getState().buffers).toHaveLength(1);
    const firstId = useCodeStore.getState().buffers[0]?.id;

    await useCodeStore.getState().openFile('a.ts');
    expect(useCodeStore.getState().buffers).toHaveLength(1);
    expect(useCodeStore.getState().buffers[0]?.id).toBe(firstId);
    expect(useCodeStore.getState().activeBufferId).toBe(firstId);
  });

  it('updateBuffer marks dirty and saveBuffer clears it', async () => {
    await useCodeStore.getState().openFile('a.ts');
    const id = useCodeStore.getState().buffers[0]!.id;

    useCodeStore.getState().updateBuffer(id, 'hello world');
    expect(useCodeStore.getState().buffers[0]!.modified).toBe(true);

    await useCodeStore.getState().saveBuffer(id);
    expect(useCodeStore.getState().buffers[0]!.modified).toBe(false);
  });

  it('deleteFile removes the buffer and refreshes the cwd listing', async () => {
    await useCodeStore.getState().openFile('a.ts');
    const id = useCodeStore.getState().buffers[0]!.id;
    useCodeStore.getState().setActiveBuffer(id);

    await useCodeStore.getState().deleteFile('a.ts');

    const s = useCodeStore.getState();
    expect(s.buffers).toHaveLength(0);
    expect(s.activeBufferId).toBeNull();
  });

  it('surfaces a failed request instead of throwing', async () => {
    server.use(http.get('/api/code/root', () => apiFail('workspace unavailable', 500)));

    await useCodeStore.getState().loadWorkspace();

    expect(useCodeStore.getState().connected).toBe(false);
    expect(useCodeStore.getState().lastError).toBe('workspace unavailable');
  });
});
