import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { ReactNode } from 'react';
import { DEFAULT_IMAGE_PARAMS } from '@lofiaistudio/shared';
import type { ImageModel, ProviderDescriptor, RuntimeStatus } from '@lofiaistudio/shared';
import { apiOk, http, installMsw } from '@/test/msw';
import { queryDefaults } from '@/lib/queryClient';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { useImageStore, type GeneratedImage } from '@/stores/imageStore';
import { useModelStore } from '@/stores';
import { ImagePanel } from './ImagePanel';

installMemoryStorage();

/**
 * Harness for the Image panel.
 *
 * The wire is MSW (the sanctioned mock style), so the real `api()` client, the
 * real react-query hooks and the real generation path run; only the toast and the
 * app dialog are stubbed, because the panel's assertions are about what it does,
 * not about how a toast renders.
 */
const h = vi.hoisted(() => ({
  pushToast: vi.fn(),
  confirm: vi.fn(async () => false),
}));

vi.mock('@/stores/orchestrationStore', () => {
  const store = { pushToast: h.pushToast };
  return {
    useOrchestrationStore: Object.assign(
      (selector?: (state: typeof store) => unknown) => (selector ? selector(store) : store),
      { getState: () => store },
    ),
  };
});

vi.mock('@/components/ui/dialog', () => ({
  useAppDialog: () => ({ dialog: null, info: vi.fn(), prompt: vi.fn(), confirm: h.confirm }),
}));

const IMAGE_MODEL: ImageModel = {
  id: 'sdxl-turbo',
  name: 'sdxl-turbo',
  modality: 'image',
  status: 'loaded',
  runtime: 'unsloth',
};

const PROVIDERS: ProviderDescriptor[] = [
  {
    id: 'unsloth',
    kind: 'local',
    name: 'Unsloth',
    supportedModalities: ['image'],
    connected: true,
    endpoint: 'http://localhost:8888',
    modelCount: 1,
  },
];

const RUNTIMES: RuntimeStatus[] = [{ type: 'unsloth', connected: true, endpoint: 'http://localhost:8888', models: [] }];

/** Every write the panel makes, so a test can assert the wire payload. */
const posts: { url: string; body: unknown }[] = [];
let connectCalls = 0;
let runtimeConnected = true;

installMsw(
  http.get('/api/models/image', () => apiOk([IMAGE_MODEL])),
  http.get('/api/providers', () => apiOk(PROVIDERS)),
  http.get('/api/runtimes', () => apiOk(runtimeConnected ? RUNTIMES : [{ ...RUNTIMES[0], connected: false }])),
  http.post('/api/runtimes/connect', () => {
    connectCalls += 1;
    return apiOk(RUNTIMES);
  }),
  http.get('/api/image/workflows', () => apiOk([])),
  http.get('/api/storage/sources', () => apiOk([])),
  http.post('/api/image/text-to-image', async ({ request }) => {
    posts.push({ url: '/api/image/text-to-image', body: await request.json() });
    return apiOk({ images: ['/api/files/lofiaistudio/images/gen.png'], seeds: [1234] });
  }),
  http.post('/api/image/image-to-image', async ({ request }) => {
    posts.push({ url: '/api/image/image-to-image', body: await request.json() });
    return apiOk({ images: ['/api/files/lofiaistudio/images/ref.png'], seeds: [7] });
  }),
  http.post('/api/text/complete', async ({ request }) => {
    posts.push({ url: '/api/text/complete', body: await request.json() });
    return apiOk({ text: 'A red fox, cinematic light' });
  }),
);

function makeImage(overrides: Partial<GeneratedImage> = {}): GeneratedImage {
  return {
    id: 'img-1',
    url: '/api/files/lofiaistudio/images/gen.png',
    prompt: 'a red fox',
    params: { ...DEFAULT_IMAGE_PARAMS },
    modelId: 'sdxl-turbo',
    timestamp: new Date('2026-10-17T10:00:00.000Z'),
    seed: 42,
    ...overrides,
  };
}

function renderPanel() {
  const client = new QueryClient({ defaultOptions: { queries: { ...queryDefaults, retry: false } } });
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return render(
    <Wrapper>
      <MemoryRouter initialEntries={['/image']}>
        <Routes>
          <Route path="/image" element={<ImagePanel />} />
        </Routes>
      </MemoryRouter>
    </Wrapper>,
  );
}

beforeEach(() => {
  posts.length = 0;
  connectCalls = 0;
  runtimeConnected = true;
  h.pushToast.mockClear();
  h.confirm.mockResolvedValue(false);

  useModelStore.setState({
    selectedModel: { text: null, image: IMAGE_MODEL.id, audio: null, video: null, '3d': null },
    selectedProvider: { text: null, image: 'unsloth', audio: null, video: null, '3d': null },
  });

  useImageStore.setState({
    images: [],
    selectedImage: null,
    prompt: '',
    negativePrompt: '',
    referenceImage: null,
    referenceImageFile: null,
    isGenerating: false,
    params: { ...DEFAULT_IMAGE_PARAMS },
    savedConfigs: [],
    promptTemplates: [],
    searchQuery: '',
    showStarsOnly: false,
    sortBy: 'newest',
    workflows: [],
    workflowsError: null,
    workflowsLoading: false,
  });
});

describe('ImagePanel', () => {
  it('shows the empty state and fills the prompt from an example card', async () => {
    renderPanel();

    expect(await screen.findByText('What should we create?')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Cozy cabin in a snowy forest/ }));

    expect(useImageStore.getState().prompt).toContain('Cozy cabin in a snowy forest');
  });

  it('writes a runtime-safe size from an aspect chip', async () => {
    renderPanel();
    await screen.findByText('What should we create?');

    fireEvent.click(screen.getAllByRole('button', { name: '16:9' })[0]);

    expect(useImageStore.getState().params).toMatchObject({ width: 768, height: 432 });
  });

  it('fills the prompt and negative prompt from the Prompts menu', async () => {
    useImageStore.setState({
      promptTemplates: [{ id: 'p1', name: 'Fox study', prompt: 'a red fox', negativePrompt: 'blurry', createdAt: '' }],
    });
    renderPanel();
    await screen.findByText('What should we create?');

    fireEvent.click(screen.getByRole('button', { name: 'Prompts' }));
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Prompts' })).getByRole('button', { name: /^Fox study/ }),
    );

    expect(useImageStore.getState().prompt).toBe('a red fox');
    expect(useImageStore.getState().negativePrompt).toBe('blurry');
  });

  it('generates on Ctrl+Enter and registers the result', async () => {
    useImageStore.setState({ prompt: 'a red fox' });
    renderPanel();
    await screen.findByText('What should we create?');

    fireEvent.keyDown(document, { key: 'Enter', ctrlKey: true });

    await waitFor(() => expect(useImageStore.getState().images).toHaveLength(1));
    expect(posts[0].url).toBe('/api/image/text-to-image');
    expect(posts[0].body).toMatchObject({ modelId: 'sdxl-turbo', prompt: 'a red fox', runtime: 'unsloth' });
  });

  it('opens the parameters rail from the header button', async () => {
    renderPanel();
    await screen.findByText('What should we create?');
    // The rail is collapsed by default (the UX pass made it opt-in), so the header's
    // Parameters button is the only way in — and its `aria-pressed` is the state.
    expect(screen.queryByText('Sampling')).toBeNull();
    expect(screen.getByRole('button', { name: 'Parameters' }).getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(screen.getByRole('button', { name: 'Parameters' }));

    expect(screen.getByText('Sampling')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Parameters' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('opens the lightbox from a tile and deletes with confirmation', async () => {
    useImageStore.setState({ images: [makeImage()] });
    renderPanel();

    fireEvent.click(await screen.findByRole('button', { name: 'Open image: a red fox' }));
    expect(await screen.findByRole('button', { name: /Reuse settings/ })).toBeTruthy();

    h.confirm.mockResolvedValue(true);
    fireEvent.click(screen.getByRole('button', { name: /Delete/ }));

    await waitFor(() => expect(useImageStore.getState().images).toHaveLength(0));
  });

  it('rewrites the prompt with the local text model when Enhance is used', async () => {
    useModelStore.setState((state) => ({
      selectedModel: { ...state.selectedModel, text: 'qwen3:4b' },
      selectedProvider: { ...state.selectedProvider, text: 'ollama' },
    }));
    useImageStore.setState({ prompt: 'a red fox' });
    renderPanel();

    fireEvent.click(await screen.findByRole('button', { name: /Enhance/ }));

    await waitFor(() => expect(useImageStore.getState().prompt).toBe('A red fox, cinematic light'));
    expect(posts[0].url).toBe('/api/text/complete');
  });

  it('offers a reconnect when the runtime is offline, and re-probes on click', async () => {
    runtimeConnected = false;
    renderPanel();

    const reconnect = await screen.findByRole('button', { name: /Reconnect runtimes/ });
    expect(screen.getByText(/offline/)).toBeTruthy();

    fireEvent.click(reconnect);

    await waitFor(() => expect(connectCalls).toBe(1));
  });

  it('routes to image-to-image when a reference is set, and records the mode', async () => {
    useImageStore.setState({ prompt: 'restyle this', referenceImage: 'data:image/png;base64,AAA' });
    renderPanel();
    await screen.findByText('What should we create?');

    fireEvent.keyDown(document, { key: 'Enter', ctrlKey: true });

    await waitFor(() => expect(useImageStore.getState().images).toHaveLength(1));
    expect(posts[0].url).toBe('/api/image/image-to-image');
    expect(posts[0].body).toMatchObject({ referenceImage: 'data:image/png;base64,AAA' });
    expect(useImageStore.getState().images[0].usedReference).toBe(true);
  });
});
