import { beforeEach, describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import type {
  StorageDirectoryResponse,
  StorageSource,
  StorageSourceStats,
  VectorCollection,
  VectorFileState,
} from '@lofiaistudio/shared';
import { apiFail, apiOk, http, installMsw, server } from '@/test/msw';
import { queryDefaults } from '@/lib/queryClient';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { useOrchestrationStore, useStorageStore } from '@/stores';
import { useProjectScopeStore } from '@/stores/projectScopeStore';
import { axeViolations, describeViolations } from '@/test/axe';
import { StoragePanel } from './StoragePanel';

installMemoryStorage();

/**
 * The Storage panel.
 *
 * The wire is MSW's, so the reads the panel is built from are the real contract: a
 * panel that stopped asking for the listing or the totals would fail here rather than
 * render an empty folder. The store is the real one, because the browse position, the
 * filter axes and the layout are its consumers.
 */

const sources: StorageSource[] = [
  {
    id: 'lofiaistudio',
    label: 'LoFi AI Studio Outputs',
    path: '/home/.lofiaistudio/outputs',
    exists: true,
    // Every Studio output directory is studio-wide, so it belongs to Internal.
    projectId: 'project-internal',
  },
  {
    id: 'comfyui',
    label: 'ComfyUI Outputs',
    path: '/comfy/output',
    exists: false,
    projectId: 'project-internal',
  },
];

const stats: StorageSourceStats[] = [
  {
    id: 'lofiaistudio',
    label: 'LoFi AI Studio Outputs',
    path: '/home/.lofiaistudio/outputs',
    exists: true,
    files: 3,
    directories: 1,
    bytes: 4096,
    truncated: false,
  },
  {
    id: 'comfyui',
    label: 'ComfyUI Outputs',
    path: '/comfy/output',
    exists: false,
    files: 0,
    directories: 0,
    bytes: 0,
    truncated: false,
  },
];

const runtimes = [
  { type: 'comfyui', connected: false, endpoint: 'http://localhost:8188', models: [] },
  { type: 'unsloth', connected: true, endpoint: 'http://localhost:8888', models: [] },
  { type: 'ollama', connected: true, endpoint: 'http://localhost:11434', models: [] },
];

const ROOT: StorageDirectoryResponse = {
  source: 'lofiaistudio',
  path: '',
  files: [
    {
      name: 'images',
      path: '/home/.lofiaistudio/outputs/images',
      relativePath: 'images',
      size: 0,
      modifiedAt: '2026-05-03T10:00:00.000Z',
      type: 'directory',
      extension: '',
      mimeCategory: 'other',
    },
    {
      name: 'render.png',
      path: '/home/.lofiaistudio/outputs/render.png',
      relativePath: 'render.png',
      size: 2048,
      modifiedAt: '2026-05-02T10:00:00.000Z',
      type: 'file',
      extension: '.png',
      mimeCategory: 'image',
      mediaUrl: '/api/files/lofiaistudio/render.png',
    },
    {
      name: 'mesh.glb',
      path: '/home/.lofiaistudio/outputs/mesh.glb',
      relativePath: 'mesh.glb',
      size: 2048,
      modifiedAt: '2026-05-01T10:00:00.000Z',
      type: 'file',
      extension: '.glb',
      mimeCategory: 'model3d',
      mediaUrl: '/api/files/lofiaistudio/mesh.glb',
    },
    {
      name: 'notes.txt',
      path: '/home/.lofiaistudio/outputs/notes.txt',
      relativePath: 'notes.txt',
      size: 12,
      modifiedAt: '2026-04-30T10:00:00.000Z',
      type: 'file',
      extension: '.txt',
      mimeCategory: 'text',
      mediaUrl: '/api/files/lofiaistudio/notes.txt',
    },
  ],
};

/** Every write the panel makes, recorded so a test can assert what it sent. */
const calls: { method: string; url: string; body: unknown }[] = [];

/** One collection, and the state of the one file it holds. */
const vectorCollections: VectorCollection[] = [
  {
    id: 'collection-1',
    name: 'Studio notes',
    sourceId: 'lofiaistudio',
    path: '',
    modelId: 'nomic-embed-text',
    runtime: 'ollama',
    dimensions: 768,
    metric: 'cosine',
    chunkChars: 1000,
    chunkOverlap: 100,
    chunks: 12,
    filesIndexed: 1,
    bytes: 4096,
    status: 'idle',
    lastError: null,
    lastIndexedAt: '2026-05-03T09:00:00.000Z',
    createdAt: '2026-05-01T09:00:00.000Z',
    updatedAt: '2026-05-03T09:00:00.000Z',
  },
];

const vectorFileStates: VectorFileState[] = [
  { relativePath: 'notes.txt', collectionIds: ['collection-1'], chunks: 3, stale: false },
];

function handlers() {
  return [
    http.get('/api/storage/sources', () => apiOk(sources)),
    // The scope picker's options: Internal owns the Studio output directories.
    http.get('/api/projects', () =>
      apiOk([
        { id: 'project-internal', name: 'Internal', description: '', status: 'active' },
        { id: 'project-lofiaistudio', name: 'LoFi AI Studio', description: '', status: 'active' },
      ]),
    ),
    http.get('/api/storage/stats', () => apiOk(stats)),
    http.get('/api/storage/list/:sourceId', ({ params, request }) => {
      const path = new URL(request.url).searchParams.get('path') ?? '';
      if (String(params.sourceId) === 'comfyui') {
        return apiOk({ source: 'comfyui', path: '', files: [], error: 'Directory not found' });
      }
      return apiOk(path === '' ? ROOT : { source: 'lofiaistudio', path, files: [] });
    }),
    http.get('/api/storage/read', ({ request }) => {
      const url = new URL(request.url);
      const sourceId = url.searchParams.get('sourceId');
      const path = url.searchParams.get('path') ?? '';
      // The contract S-1 introduced: a source **and** a path inside it. An absolute path
      // (POSIX `/…` or a Windows `C:\…`) is what the old client sent and what the old route
      // honoured, so answering it with a 400 is what makes this handler a regression test.
      if (!sourceId || path.startsWith('/') || /^[a-zA-Z]:/.test(path)) {
        return apiFail('sourceId and a relative path are required', 400);
      }
      return apiOk({ content: 'hello from disk' });
    }),
    // The vector half: a listing of nothing indexed by default, so the panel draws no badge
    // unless a test says otherwise.
    http.get('/api/vectors/collections', () => apiOk(vectorCollections)),
    http.get('/api/vectors/models', () =>
      apiOk([{ modelId: 'nomic-embed-text', name: 'nomic-embed-text', runtime: 'ollama' }]),
    ),
    http.get('/api/vectors/files', ({ request }) => {
      const path = new URL(request.url).searchParams.get('path') ?? '';
      return apiOk(path === '' ? vectorFileStates : []);
    }),
    http.get('/api/runtimes', () => apiOk(runtimes)),
    http.get('/api/system/resources', () =>
      apiOk({
        memory: { totalBytes: 32_000_000_000, freeBytes: 10_000_000_000, usedBytes: 22_000_000_000 },
        cpu: { cores: 12, usagePercent: 20 },
        disk: { path: '/home', totalBytes: 500_000_000_000, freeBytes: 300_000_000_000, usedBytes: 200_000_000_000 },
        sampledAt: '2026-05-03T10:00:00.000Z',
      }),
    ),
    http.delete('/api/storage/delete', ({ request }) => {
      const url = new URL(request.url);
      calls.push({ method: 'DELETE', url: `${url.pathname}${url.search}`, body: null });
      return apiOk(true);
    }),
    http.post('/api/storage/upload/:sourceId', async ({ params, request }) => {
      const entry: { method: string; url: string; body: unknown } = {
        method: 'POST',
        url: `/api/storage/upload/${String(params.sourceId)}`,
        body: null,
      };
      calls.push(entry);
      try {
        entry.body = await request.formData();
      } catch {
        // jsdom's multipart body is not always parseable; the URL is the contract here.
      }
      return apiOk({ path: '/home/.lofiaistudio/outputs/uploaded.png', name: 'uploaded.png' });
    }),
  ];
}

installMsw(...handlers());

/** Renders the router state a handoff arrived with, so a test can assert on it. */
function LocationProbe() {
  const location = useLocation();
  return <div data-testid="handoff-state">{JSON.stringify(location.state)}</div>;
}

function makeWrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { ...queryDefaults, retry: false } } });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/storage']}>
        <Routes>
          <Route path="/storage" element={<>{children}</>} />
          <Route path="/image" element={<LocationProbe />} />
          <Route path="/video" element={<LocationProbe />} />
          <Route path="/3d" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

function renderPanel() {
  const Wrapper = makeWrapper();
  return render(
    <Wrapper>
      <StoragePanel />
    </Wrapper>,
  );
}

beforeEach(() => {
  calls.length = 0;
  useStorageStore.setState({
    sources: [],
    activeSourceId: null,
    isLoadingSources: false,
    sourcesError: null,
    currentPath: '',
    viewMode: 'list',
    filter: 'all',
    sort: 'date-desc',
    search: '',
    selectedPath: null,
    selectedPaths: [],
  });
  useOrchestrationStore.setState({ toasts: [] });
  useProjectScopeStore.setState({ scopeId: '' });
});

/** Wait until the listing has landed. */
async function ready() {
  await waitFor(() => expect(screen.getByText('render.png')).toBeTruthy());
}

describe('the vector half', () => {
  it('marks only the file a collection actually holds, and says which one is indexed', async () => {
    renderPanel();
    await ready();

    // One badge, for the one file the collection holds — not for the folder.
    await waitFor(() => expect(screen.getAllByText('Indexed')).toHaveLength(1));

    const row = screen.getByText('notes.txt').closest('button');
    expect(row?.textContent).toContain('Indexed');
    expect(screen.getByText('render.png').closest('button')?.textContent).not.toContain('Indexed');
  });

  it('says "Index stale" when the indexed copy is older than the file', async () => {
    server.use(
      http.get('/api/vectors/files', () =>
        apiOk([{ relativePath: 'notes.txt', collectionIds: ['collection-1'], chunks: 3, stale: true }]),
      ),
    );

    renderPanel();
    await ready();

    await waitFor(() => expect(screen.getByText('Index stale')).toBeTruthy());
    expect(screen.queryByText('Indexed')).toBeNull();
  });

  it('switches to the vector indices view from the source strip, and back to files', async () => {
    renderPanel();
    await ready();

    fireEvent.click(screen.getByRole('button', { name: /Vector indices/i }));

    // The collections view, with the real figures from the wire.
    await waitFor(() => expect(screen.getByText('Studio notes')).toBeTruthy());
    expect(screen.getByText(/1 collection · 12 chunks · 1 files/i)).toBeTruthy();

    // Back to the folder listing, which is still the one on screen.
    fireEvent.click(screen.getByRole('button', { name: /ComfyUI Outputs/i }));
    await waitFor(() => expect(screen.queryByText('Studio notes')).toBeNull());
  });
});

describe('StoragePanel', () => {
  it('lists the sources and the entries in the open folder', async () => {
    renderPanel();
    await ready();

    // The active source's label also appears in the breadcrumb's Home button, so the
    // unambiguous assertion is the *other* source's tab plus the listing itself.
    expect(screen.getByRole('button', { name: /ComfyUI Outputs/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Go to the root of LoFi AI Studio Outputs/ })).toBeTruthy();
    expect(screen.getByText('images')).toBeTruthy();
    expect(screen.getByText('mesh.glb')).toBeTruthy();
  });

  it('shows the four measured figures, each with its coverage', async () => {
    renderPanel();
    await ready();

    // Two of the four are "1 / 2" — sources present, and writer runtimes online.
    await waitFor(() => expect(screen.getAllByText('1 / 2')).toHaveLength(2));
    expect(screen.getByText(/Not written yet: ComfyUI Outputs/)).toBeTruthy();
    expect(screen.getByText('3 files · 1 folder')).toBeTruthy();
    // The drive figure is the host's, and says so rather than implying it is this source's.
    expect(screen.getByText(/The whole drive at \/home/)).toBeTruthy();
    expect(screen.getByText(/Offline: comfyui/)).toBeTruthy();
  });

  it('filters by category and keeps the folders visible', async () => {
    renderPanel();
    await ready();

    fireEvent.click(screen.getByRole('button', { name: 'Images' }));

    expect(screen.getByText('render.png')).toBeTruthy();
    expect(screen.getByText('images')).toBeTruthy();
    expect(screen.queryByText('mesh.glb')).toBeNull();
  });

  it('filters by the "other" category, which has a real pill', async () => {
    renderPanel();
    await ready();

    fireEvent.click(screen.getByRole('button', { name: 'Other' }));

    expect(screen.getByText('images')).toBeTruthy();
    expect(screen.queryByText('render.png')).toBeNull();
  });

  it('searches by name and reports what the filter is hiding', async () => {
    renderPanel();
    await ready();

    fireEvent.change(screen.getByLabelText('Filter files by name'), { target: { value: 'mesh' } });

    expect(screen.getByText('mesh.glb')).toBeTruthy();
    expect(screen.queryByText('render.png')).toBeNull();
    expect(screen.getByText(/Showing 1 of 4 items in all/)).toBeTruthy();
  });

  it('reorders the listing when the sort changes', async () => {
    renderPanel();
    await ready();

    // The checkbox's label is the stable way to read the row order: the name button's
    // textContent also carries the badge and the timestamp. Folders always sort first,
    // so the file order is what this case is about.
    const order = () =>
      screen
        .getAllByLabelText(/^Select /)
        .map((node) => node.getAttribute('aria-label')?.replace('Select ', '') ?? '')
        .filter((name) => name.includes('.'));

    expect(order()).toEqual(['render.png', 'mesh.glb', 'notes.txt']);

    fireEvent.change(screen.getByLabelText('Sort files'), { target: { value: 'name-asc' } });
    expect(order()).toEqual(['mesh.glb', 'notes.txt', 'render.png']);
  });

  it('navigates into a folder from its name', async () => {
    renderPanel();
    await ready();

    fireEvent.click(screen.getByText('images'));

    await waitFor(() => expect(useStorageStore.getState().currentPath).toBe('images'));
  });

  it('opens the detail rail and reads a text file', async () => {
    renderPanel();
    await ready();

    fireEvent.click(screen.getByText('notes.txt'));

    expect(await screen.findByText('hello from disk')).toBeTruthy();
    expect(screen.getByText('Metadata & path')).toBeTruthy();
  });

  it('hands an image to the panel that owns it, with the URL the server offered', async () => {
    renderPanel();
    await ready();

    fireEvent.click(screen.getByText('render.png'));
    fireEvent.click(await screen.findByRole('button', { name: /Image Studio/ }));

    const state = await screen.findByTestId('handoff-state');
    expect(JSON.parse(state.textContent ?? '{}')).toEqual({
      previewImageUrl: '/api/files/lofiaistudio/render.png',
      previewImageName: 'render.png',
    });
  });

  it('deletes a file after a confirmation, sending the source and the relative path', async () => {
    renderPanel();
    await ready();

    fireEvent.click(screen.getByText('notes.txt'));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete notes.txt' }));
    expect(await screen.findByText('Delete file')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]?.method).toBe('DELETE');

    // S-2: the delete names the source and the path *inside* it. The absolute path the
    // client used to send is now refused by the server, so sending it would be a regression
    // that only shows up as a failed delete in the panel.
    const sent = new URL(decodeURIComponent(calls[0]?.url ?? ''), 'http://localhost');
    expect(sent.pathname).toBe('/api/storage/delete');
    expect(sent.searchParams.get('sourceId')).toBe('lofiaistudio');
    expect(sent.searchParams.get('path')).toBe('notes.txt');
  });

  it('uploads into the open source and folder', async () => {
    renderPanel();
    await ready();

    const file = new File(['x'], 'uploaded.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText('Upload files into the open storage folder'), {
      target: { files: [file] },
    });

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]?.url).toBe('/api/storage/upload/lofiaistudio');
  });

  it('selects every shown entry and deletes the selection in one pass', async () => {
    renderPanel();
    await ready();

    fireEvent.click(screen.getByLabelText('Select render.png'));
    expect(await screen.findByText('1 selected')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^Delete$/ }));
    expect(await screen.findByText('Delete selected items')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]?.url).toContain('render.png');
  });

  it('says so when a source has no directory on disk', async () => {
    renderPanel();
    await ready();

    fireEvent.click(screen.getByRole('button', { name: /ComfyUI Outputs/ }));

    expect(await screen.findByText('Source not found')).toBeTruthy();
  });

  it('is accessible', async () => {
    const { container } = renderPanel();
    await ready();

    expect(describeViolations(await axeViolations(container))).toBe('');
  });
});

describe('the project scope', () => {
  it('narrows the source strip to Internal, where the Studio output directories live', async () => {
    renderPanel();
    await ready();

    // The picker's options are the real projects; the sources are Internal's.
    expect(await screen.findByRole('option', { name: 'LoFi AI Studio' })).toBeTruthy();
    expect(screen.getAllByText('LoFi AI Studio Outputs').length).toBeGreaterThan(0);

    act(() => useProjectScopeStore.setState({ scopeId: 'project-lofiaistudio' }));

    // No storage is attributed to that project, and the panel says so rather than showing the
    // studio-wide directories as if a runtime wrote them per project.
    expect(await screen.findByText(/No storage is attributed to this project/)).toBeTruthy();
    expect(screen.queryByText('LoFi AI Studio Outputs')).toBeNull();
    // The vector indices are studio-wide too, so the tab is not offered under another project.
    expect(screen.queryByText('Vector indices')).toBeNull();
  });
});
