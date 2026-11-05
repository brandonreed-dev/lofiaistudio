import { describe, it, expect, beforeEach } from 'vitest';
import type { CodeTreeEntry } from '@lofiaistudio/shared';
import { MAX_FONT_SIZE, MIN_FONT_SIZE, useCodeStore } from './codeStore';
import { apiFail, apiOk, http, server, installMsw } from '@/test/msw';

/**
 * The store reaches `/api/code/*` through `api()`, so the endpoints are stubbed at the
 * wire with MSW: the store runs its real request/parse path, and a call to an endpoint
 * no handler covers fails the test instead of passing quietly.
 *
 * Two behaviours are worth more than the CRUD: a **preview buffer** must not be
 * fetched (the route refuses to serve those bytes as text, so a fetch would be a
 * guaranteed 415), and a **single-folder refresh** must leave the rest of the tree
 * referentially intact so the explorer re-renders only what changed.
 */

/** Requests this suite saw, so "did not fetch" can be asserted. */
const requests: string[] = [];

const TREE: CodeTreeEntry[] = [
  { name: 'images', path: 'images', type: 'dir', category: 'other', children: [] },
  { name: 'shot.png', path: 'shot.png', type: 'file', category: 'image', size: 10, mediaUrl: '/api/files/x/shot.png' },
  { name: 'main.ts', path: 'main.ts', type: 'file', category: 'text', size: 24 },
];

installMsw(
  // The panel asks for its roots first: that list is what tells it which one it is showing.
  http.get('/api/code/workspaces', () =>
    apiOk({
      workspaces: [
        {
          id: 'storage:lofiaistudio',
          label: 'LoFi AI Studio Outputs',
          kind: 'storage',
          projectId: 'project-internal',
          root: '/tmp/workspace',
          servesMedia: true,
        },
      ],
      defaultWorkspaceId: 'storage:lofiaistudio',
    }),
  ),
  http.get('/api/code/tree', () => apiOk({ root: '/tmp/workspace', entries: TREE, truncated: false })),
  http.get('/api/code/files', ({ request }) => {
    requests.push(new URL(request.url).search);
    return apiOk([{ name: 'fresh.ts', path: 'images/fresh.ts', type: 'file', category: 'text', size: 1 }]);
  }),
  http.get('/api/code/file', ({ request }) => {
    requests.push(new URL(request.url).search);
    return apiOk({ name: 'a.ts', content: 'hello', category: 'text' });
  }),
  http.post('/api/code/file', () => apiOk({ ok: true, path: 'a.ts' })),
  http.delete('/api/code/file', () => apiOk({ ok: true })),
  http.post('/api/code/rename', () => apiOk({ ok: true })),
);

describe('useCodeStore (code)', () => {
  beforeEach(() => {
    requests.length = 0;
    useCodeStore.setState({
      connected: false,
      root: null,
      tree: [],
      treeTruncated: false,
      expanded: [],
      buffers: [],
      activeBufferId: null,
      cursor: { line: 1, column: 1, selectionLength: 0 },
      assistantMessages: [],
      lastError: null,
    });
  });

  it('loadWorkspace fetches the whole tree in one request', async () => {
    await useCodeStore.getState().loadWorkspace();

    const s = useCodeStore.getState();
    expect(s.connected).toBe(true);
    expect(s.root).toBe('/tmp/workspace');
    expect(s.tree).toHaveLength(3);
    expect(s.treeTruncated).toBe(false);
    expect(s.lastError).toBeNull();
  });

  it('surfaces the truncation flag rather than hiding it', async () => {
    server.use(http.get('/api/code/tree', () => apiOk({ root: '/tmp/workspace', entries: TREE, truncated: true })));

    await useCodeStore.getState().loadWorkspace();

    expect(useCodeStore.getState().treeTruncated).toBe(true);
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

  it('opens a preview buffer without fetching the file', async () => {
    useCodeStore.setState({ tree: TREE });

    await useCodeStore.getState().openFile('shot.png');

    const buffer = useCodeStore.getState().buffers[0];
    expect(buffer).toMatchObject({ category: 'image', content: '', modified: false });
    expect(buffer?.mediaUrl).toBe('/api/files/x/shot.png');
    expect(requests).toEqual([]);
  });

  it('updateBuffer marks dirty and saveBuffer clears it', async () => {
    await useCodeStore.getState().openFile('a.ts');
    const id = useCodeStore.getState().buffers[0]!.id;

    useCodeStore.getState().updateBuffer(id, 'hello world');
    expect(useCodeStore.getState().buffers[0]!.modified).toBe(true);

    await useCodeStore.getState().saveBuffer(id);
    expect(useCodeStore.getState().buffers[0]!.modified).toBe(false);
  });

  it('refreshes only the folder that changed, leaving the rest of the tree intact', async () => {
    useCodeStore.setState({ tree: TREE });
    const untouched = useCodeStore.getState().tree[1];

    await useCodeStore.getState().refreshDir('images');

    const tree = useCodeStore.getState().tree;
    expect(tree[0]?.children?.map((entry) => entry.name)).toEqual(['fresh.ts']);
    // The sibling that was not re-read is the same object.
    expect(tree[1]).toBe(untouched);
    // The refresh is scoped to the workspace being browsed, so it re-reads the right root.
    expect(requests[0]).toBe('?path=images&workspace=storage%3Alofiaistudio');
  });

  it('deleteFile removes the buffer and refreshes its folder', async () => {
    await useCodeStore.getState().openFile('a.ts');
    const id = useCodeStore.getState().buffers[0]!.id;
    useCodeStore.getState().setActiveBuffer(id);

    await useCodeStore.getState().deleteFile('a.ts');

    expect(useCodeStore.getState().buffers).toHaveLength(0);
    expect(useCodeStore.getState().activeBufferId).toBeNull();
    // The root's own folder is re-read (an empty path), and the request stays inside the workspace.
    expect(requests.some((request) => request.startsWith('?path=&workspace='))).toBe(true);
  });

  it('keeps the expanded folders in the store, without duplicates', () => {
    useCodeStore.getState().toggleDir('images');
    useCodeStore.getState().toggleDir('nested/deep');
    useCodeStore.getState().expandDirs(['images']);

    expect(useCodeStore.getState().expanded).toEqual(['images', 'nested/deep']);

    useCodeStore.getState().toggleDir('images');
    expect(useCodeStore.getState().expanded).toEqual(['nested/deep']);
  });

  it('clamps the font size the toolbar steps through', () => {
    useCodeStore.getState().setFontSize(99);
    expect(useCodeStore.getState().fontSize).toBe(MAX_FONT_SIZE);

    useCodeStore.getState().setFontSize(1);
    expect(useCodeStore.getState().fontSize).toBe(MIN_FONT_SIZE);
  });

  it('keeps the assistant conversation, and can clear it', () => {
    useCodeStore.getState().pushAssistantMessage({ id: '1', role: 'user', text: 'hi' });
    useCodeStore.getState().pushAssistantMessage({ id: '2', role: 'assistant', text: 'hello' });

    expect(useCodeStore.getState().assistantMessages).toHaveLength(2);

    useCodeStore.getState().clearAssistantMessages();
    expect(useCodeStore.getState().assistantMessages).toEqual([]);
  });

  it('surfaces a failed request instead of throwing', async () => {
    server.use(http.get('/api/code/tree', () => apiFail('workspace unavailable', 500)));

    await useCodeStore.getState().loadWorkspace();

    expect(useCodeStore.getState().connected).toBe(false);
    expect(useCodeStore.getState().lastError).toBe('workspace unavailable');
  });
});
