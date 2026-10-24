import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { VectorCollection, VectorSearchResult } from '@lofiaistudio/shared';
import { apiFail, apiOk, http, installMsw, server } from '@/test/msw';
import { queryDefaults } from '@/lib/queryClient';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { useAppStore, useOrchestrationStore, useStorageStore } from '@/stores';
import { VectorIndicesTab } from './VectorIndicesTab';

installMemoryStorage();

/**
 * The Vector indices view.
 *
 * MSW is the wire, so the tab is exercised against the real contract: the figures on a card come
 * from the collection the server returned, a search's scores and `scanned`/`tookMs` come from the
 * response, and starting a run is asserted by what was posted. The stub data is deliberately
 * *awkward* in places (an L2 metric, a collection with an error) because those are the cases where
 * a panel that invented its own numbers would look right and be wrong.
 */

const COSINE: VectorCollection = {
  id: 'cosine-1',
  name: 'Studio docs',
  sourceId: 'lofiaistudio',
  path: 'docs',
  modelId: 'nomic-embed-text',
  runtime: 'ollama',
  dimensions: 768,
  metric: 'cosine',
  chunkChars: 1000,
  chunkOverlap: 100,
  chunks: 412,
  filesIndexed: 9,
  bytes: 1_048_576,
  status: 'idle',
  lastError: null,
  lastIndexedAt: '2026-05-03T09:00:00.000Z',
  createdAt: '2026-05-01T09:00:00.000Z',
  updatedAt: '2026-05-03T09:00:00.000Z',
};

const L2: VectorCollection = {
  ...COSINE,
  id: 'l2-1',
  name: 'Unbuilt',
  metric: 'l2',
  dimensions: 0,
  chunks: 0,
  filesIndexed: 0,
  bytes: 0,
  lastIndexedAt: null,
  status: 'error',
  lastError: 'The ollama runtime cannot produce embeddings.',
};

const MODELS = [{ modelId: 'nomic-embed-text', name: 'nomic-embed-text', runtime: 'ollama' as const }];

const SEARCH: VectorSearchResult = {
  collectionId: 'cosine-1',
  metric: 'cosine',
  scanned: 412,
  tookMs: 37,
  hits: [
    {
      text: 'the quick brown fox',
      score: 0.8123,
      sourceId: 'lofiaistudio',
      relativePath: 'docs/notes.txt',
      chunkIndex: 2,
    },
  ],
};

/** Every write the tab makes, recorded so a test can assert what it sent. */
const calls: { method: string; url: string; body: unknown }[] = [];

function record(method: string, url: string, body: unknown = null) {
  calls.push({ method, url, body });
}

function handlers() {
  return [
    http.get('/api/vectors/collections', () => apiOk([COSINE, L2])),
    http.get('/api/vectors/models', () => apiOk(MODELS)),
    http.get('/api/storage/sources', () =>
      apiOk([{ id: 'lofiaistudio', label: 'LoFi AI Studio Outputs', path: '/out', exists: true }]),
    ),
    http.post('/api/vectors/collections', async ({ request }) => {
      record('POST', '/api/vectors/collections', await request.json());
      return apiOk({ ...COSINE, id: 'created-1', name: 'Created', chunks: 0, filesIndexed: 0 });
    }),
    http.post('/api/vectors/collections/:id/index', async ({ params, request }) => {
      record('POST', `/api/vectors/collections/${String(params.id)}/index`, await request.json());
      // The real route answers 202 with the row the run has already written: `indexing`.
      return apiOk({ ...COSINE, status: 'indexing' }, 202);
    }),
    http.post('/api/vectors/collections/:id/query', async ({ params, request }) => {
      record('POST', `/api/vectors/collections/${String(params.id)}/query`, await request.json());
      return apiOk(SEARCH);
    }),
    http.delete('/api/vectors/collections/:id', ({ params }) => {
      record('DELETE', `/api/vectors/collections/${String(params.id)}`);
      return apiOk(true);
    }),
  ];
}

installMsw(...handlers());

function renderTab() {
  const client = new QueryClient({ defaultOptions: { queries: { ...queryDefaults, retry: false } } });
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return render(
    <Wrapper>
      <VectorIndicesTab />
    </Wrapper>,
  );
}

beforeEach(() => {
  calls.length = 0;
  useStorageStore.setState({ sources: [], activeSourceId: 'lofiaistudio', currentPath: 'docs' });
  useOrchestrationStore.setState({ toasts: [] });
  useAppStore.setState({ executionMode: 'local' });
});

describe('the summary', () => {
  it('totals the collections that exist, and states what is stored', async () => {
    renderTab();

    await waitFor(() => expect(screen.getByText(/2 collections/i)).toBeTruthy());
    // 412 chunks and 9 files in one collection, 0 in the other.
    expect(screen.getByText(/412 chunks · 9 files/i)).toBeTruthy();
    expect(screen.getByText(/1\.0 MB stored on disk/i)).toBeTruthy();
  });

  it('says so when no installed runtime can embed', async () => {
    server.use(http.get('/api/vectors/models', () => apiOk([])));
    renderTab();

    await waitFor(() => expect(screen.getByText(/no embedding-capable runtime is installed/i)).toBeTruthy());
  });

  it('shows an error state when the collections cannot be read, and retries', async () => {
    server.use(http.get('/api/vectors/collections', () => apiFail('database is locked', 500)));
    renderTab();

    await waitFor(() => expect(screen.getByText('Could not read the vector index')).toBeTruthy());
    expect(screen.getByText('database is locked')).toBeTruthy();

    server.use(http.get('/api/vectors/collections', () => apiOk([COSINE])));
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.getByText('Studio docs')).toBeTruthy());
  });
});

describe('a collection card', () => {
  it('shows the stored settings and the measured figures, not estimates', async () => {
    renderTab();
    await waitFor(() => expect(screen.getByText('Studio docs')).toBeTruthy());

    const card = screen.getByText('Studio docs').closest('article') as HTMLElement;
    expect(within(card).getByText('412')).toBeTruthy();
    expect(within(card).getByText('9')).toBeTruthy();
    expect(within(card).getByText('768')).toBeTruthy();
    expect(within(card).getByText(/nomic-embed-text · Cosine similarity/i)).toBeTruthy();
    expect(within(card).getByText(/1,000 chars per chunk, 100 overlap/i)).toBeTruthy();
  });

  it('reports a collection that has never been built as empty rather than as plausible', async () => {
    renderTab();
    await waitFor(() => expect(screen.getByText('Unbuilt')).toBeTruthy());

    const card = screen.getByText('Unbuilt').closest('article') as HTMLElement;
    expect(within(card).getAllByText('0').length).toBeGreaterThan(0);
    // No dimension is known until the first embedding comes back, so the card says so.
    expect(within(card).getByText('—')).toBeTruthy();
    expect(card.textContent).toContain('nothing stored yet');
    expect(card.textContent).not.toContain('stored on disk');
  });

  it("shows a failed run's own message", async () => {
    renderTab();
    await waitFor(() => expect(screen.getByText('Unbuilt')).toBeTruthy());

    expect(screen.getByText('The ollama runtime cannot produce embeddings.')).toBeTruthy();
    expect(screen.getByText('error')).toBeTruthy();
  });

  it('starts a run and posts nothing but the collection id', async () => {
    renderTab();
    await waitFor(() => expect(screen.getByText('Studio docs')).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: 'Re-index' }));

    await waitFor(() => expect(calls.some((call) => call.method === 'POST')).toBe(true));
    expect(calls[0]).toEqual({ method: 'POST', url: '/api/vectors/collections/cosine-1/index', body: {} });
    // The row the route answered with is adopted, so the chip is real rather than optimistic.
    await waitFor(() => expect(screen.getByText('indexing')).toBeTruthy());
  });

  it('labels an unbuilt collection "Build index" rather than "Re-index"', async () => {
    renderTab();
    await waitFor(() => expect(screen.getByText('Unbuilt')).toBeTruthy());

    const card = screen.getByText('Unbuilt').closest('article') as HTMLElement;
    expect(within(card).getByRole('button', { name: 'Build index' })).toBeTruthy();
  });
});

describe('the query playground', () => {
  it('is closed until asked for, and disabled while nothing is stored', async () => {
    renderTab();
    await waitFor(() => expect(screen.getByText('Unbuilt')).toBeTruthy());

    const unbuilt = screen.getByText('Unbuilt').closest('article') as HTMLElement;
    expect((within(unbuilt).getByRole('button', { name: 'Query' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByPlaceholderText(/Search this collection/)).toBeNull();
  });

  it('posts the query and reports the real scores, the scan and the metric', async () => {
    renderTab();
    await waitFor(() => expect(screen.getByText('Studio docs')).toBeTruthy());

    fireEvent.click(screen.getAllByRole('button', { name: 'Query' })[0] as HTMLElement);
    fireEvent.change(screen.getByLabelText('Search Studio docs'), { target: { value: 'quick fox' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));

    await waitFor(() => expect(screen.getByText('docs/notes.txt')).toBeTruthy());
    expect(calls[0]).toEqual({
      method: 'POST',
      url: '/api/vectors/collections/cosine-1/query',
      body: { query: 'quick fox', k: 5 },
    });
    expect(screen.getByText('0.8123')).toBeTruthy();
    expect(screen.getByText(/1 of 412 chunks scanned in 37 ms/i)).toBeTruthy();
    expect(screen.getByText(/Cosine similarity \(larger is more alike\)/i)).toBeTruthy();
    expect(screen.getByText('the quick brown fox')).toBeTruthy();
  });

  it("says which way to read a distance metric's scores", async () => {
    server.use(
      http.get('/api/vectors/collections', () =>
        apiOk([{ ...L2, metric: 'l2' as const, chunks: 5, dimensions: 384, status: 'idle' as const, lastError: null }]),
      ),
    );
    server.use(
      http.post('/api/vectors/collections/:id/query', () => apiOk({ ...SEARCH, metric: 'l2' as const, hits: [] })),
    );

    renderTab();
    await waitFor(() => expect(screen.getByText('Unbuilt')).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: 'Query' }));
    fireEvent.change(screen.getByLabelText('Search Unbuilt'), { target: { value: 'anything' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));

    await waitFor(() => expect(screen.getByText(/L2 distance \(smaller is closer\)/i)).toBeTruthy());
    expect(screen.getByText('Nothing matched.')).toBeTruthy();
  });

  it("surfaces the server's refusal rather than an empty result", async () => {
    server.use(
      http.post('/api/vectors/collections/:id/query', () =>
        apiFail('The query embedded to 512 dimensions, but this collection holds 768.', 400),
      ),
    );

    renderTab();
    await waitFor(() => expect(screen.getByText('Studio docs')).toBeTruthy());

    fireEvent.click(screen.getAllByRole('button', { name: 'Query' })[0] as HTMLElement);
    fireEvent.change(screen.getByLabelText('Search Studio docs'), { target: { value: 'anything' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));

    await waitFor(() => expect(screen.getByText(/but this collection holds 768/i)).toBeTruthy());
  });
});

describe('creating and deleting', () => {
  it('creates from the dialog with the draft the form holds, then starts the build', async () => {
    renderTab();
    await waitFor(() => expect(screen.getByText('Studio docs')).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: /New index/i }));
    fireEvent.change(screen.getByPlaceholderText(/Studio documentation/i), { target: { value: 'Handbook' } });
    fireEvent.click(screen.getByRole('button', { name: /Create collection/i }));

    await waitFor(() => expect(calls.some((call) => call.url === '/api/vectors/collections')).toBe(true));
    expect(calls[0]).toEqual({
      method: 'POST',
      url: '/api/vectors/collections',
      body: {
        name: 'Handbook',
        sourceId: 'lofiaistudio',
        path: 'docs',
        modelId: 'nomic-embed-text',
        runtime: 'ollama',
        metric: 'cosine',
        chunkChars: 1000,
        chunkOverlap: 100,
      },
    });
    // Creating is only half of it: the run is started straight away.
    await waitFor(() => expect(calls[1]?.url).toBe('/api/vectors/collections/created-1/index'));
  });

  it('refuses to submit without a name, and explains when no model can embed', async () => {
    server.use(http.get('/api/vectors/models', () => apiOk([])));
    renderTab();
    await waitFor(() => expect(screen.getByText('Studio docs')).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: /New index/i }));
    expect((screen.getByRole('button', { name: /Create collection/i }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/No installed runtime can produce embeddings/i)).toBeTruthy();

    fireEvent.change(screen.getByPlaceholderText(/Studio documentation/i), { target: { value: 'Handbook' } });
    expect((screen.getByRole('button', { name: /Create collection/i }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('asks before deleting, and only deletes once confirmed', async () => {
    renderTab();
    await waitFor(() => expect(screen.getByText('Studio docs')).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: 'Delete Studio docs' }));
    await waitFor(() => expect(screen.getByText('Delete collection')).toBeTruthy());
    // The message is rendered twice (visibly and as the dialog's description).
    expect(screen.getAllByText(/its 412 stored chunk\(s\)/i).length).toBeGreaterThan(0);

    // The dialog's own confirm button, not the card's.
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(calls.some((call) => call.method === 'DELETE')).toBe(true));
    expect(calls[0]?.url).toBe('/api/vectors/collections/cosine-1');
  });

  it('leaves the collection alone when the confirmation is dismissed', async () => {
    renderTab();
    await waitFor(() => expect(screen.getByText('Studio docs')).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: 'Delete Studio docs' }));
    await waitFor(() => expect(screen.getByText('Delete collection')).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByText('Delete collection')).toBeNull());
    expect(calls).toHaveLength(0);
  });
});

describe('the empty view', () => {
  it('explains what an index is, and offers the one action that changes that', async () => {
    server.use(http.get('/api/vectors/collections', () => apiOk([])));
    renderTab();

    await waitFor(() => expect(screen.getByText('No vector indices yet')).toBeTruthy());
    expect(screen.getByText(/the files themselves are never changed/i)).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /New index/i }).length).toBeGreaterThan(1);
  });
});
