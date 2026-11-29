import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { ReactNode } from 'react';
import { DEFAULT_3D_PARAMS } from '@lofiaistudio/shared';
import type { Model3DModel, ProviderDescriptor, RuntimeStatus } from '@lofiaistudio/shared';
import { apiOk, http, installMsw } from '@/test/msw';
import { queryDefaults } from '@/lib/queryClient';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { useModel3DStore, type GeneratedModel3D, type SavedModel3DConfig } from '@/stores/model3dStore';
import { useModelStore } from '@/stores';
import { Model3DPanel } from './Model3DPanel';

installMemoryStorage();

/**
 * The viewer is a WebGL custom element, which jsdom cannot host. Stubbing the
 * package (rather than the component) keeps every panel path real — the viewport
 * still renders a `<model-viewer>` element, the thumbnail hook still runs and the
 * geometry hook still fetches — while the element's imperative surface stays
 * absent, exactly as it is in a browser without WebGL.
 *
 * The decoder module is stubbed alongside it: it imports the package's own
 * `CachingGLTFLoader` (the seam `model3dDecoders.ts` documents), which would pull the real
 * `three` loader into a suite that has no WebGL. Its behaviour is pinned by its own test.
 */
vi.mock('@google/model-viewer', () => ({}));
vi.mock('@google/model-viewer/lib/three-components/CachingGLTFLoader.js', () => ({
  CachingGLTFLoader: { setDRACODecoderLocation: vi.fn(), setKTX2TranscoderLocation: vi.fn() },
}));

/**
 * Harness for the 3D Models panel.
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

const MODEL_3D: Model3DModel = {
  id: 'hunyuan_3d_v2.1.safetensors',
  name: 'hunyuan_3d_v2.1.safetensors',
  modality: '3d',
  status: 'loaded',
  runtime: 'comfyui',
};

const PROVIDERS: ProviderDescriptor[] = [
  {
    id: 'comfyui',
    kind: 'local',
    name: 'ComfyUI',
    supportedModalities: ['3d'],
    connected: true,
    endpoint: 'http://localhost:8188',
    modelCount: 1,
  },
];

const RUNTIMES: RuntimeStatus[] = [{ type: 'comfyui', connected: true, endpoint: 'http://localhost:8188', models: [] }];

const MESH_URL = '/api/files/lofiaistudio/3d/gen.glb';
/** Enough of a body for the stats hook's GET and HEAD to succeed. */
const MESH_BODY = new Uint8Array([0x67, 0x6c, 0x54, 0x46]);

/** Every write the panel makes, so a test can assert the wire payload. */
const posts: { url: string; body: unknown }[] = [];
let connectCalls = 0;
let runtimeConnected = true;

installMsw(
  http.get('/api/models/3d', () => apiOk([MODEL_3D])),
  http.get('/api/providers', () => apiOk(PROVIDERS)),
  http.get('/api/runtimes', () => apiOk(runtimeConnected ? RUNTIMES : [{ ...RUNTIMES[0], connected: false }])),
  http.post('/api/runtimes/connect', () => {
    connectCalls += 1;
    return apiOk(RUNTIMES);
  }),
  http.get('/api/3d/workflows', () => apiOk([])),
  http.get('/api/storage/sources', () => apiOk([])),
  http.get(MESH_URL, () => new Response(MESH_BODY, { headers: { 'content-type': 'model/gltf-binary' } })),
  http.head(MESH_URL, () => new Response(null, { headers: { 'content-length': String(MESH_BODY.byteLength) } })),
  http.post('/api/3d/text-to-3d', async ({ request }) => {
    posts.push({ url: '/api/3d/text-to-3d', body: await request.json() });
    return apiOk({ modelFiles: [MESH_URL], seeds: [4242] });
  }),
  http.post('/api/3d/image-to-3d', async ({ request }) => {
    posts.push({ url: '/api/3d/image-to-3d', body: await request.json() });
    // The same URL as the text route, so the stats hook's GET/HEAD stay covered.
    return apiOk({ modelFiles: [MESH_URL], seeds: [7] });
  }),
);

function makeModel(overrides: Partial<GeneratedModel3D> = {}): GeneratedModel3D {
  return {
    id: 'model-1',
    url: MESH_URL,
    prompt: 'a stylized vase',
    params: { ...DEFAULT_3D_PARAMS },
    modelId: MODEL_3D.id,
    timestamp: new Date('2026-10-17T10:00:00.000Z'),
    seed: 4242,
    ...overrides,
  };
}

function makeTemplate(overrides: Partial<SavedModel3DConfig> = {}): SavedModel3DConfig {
  return {
    id: 'tpl-1',
    name: 'Vase look',
    prompt: 'a tall ceramic vase',
    negativePrompt: '',
    params: { steps: 40, cfgScale: 8 },
    createdAt: '2026-10-17T09:00:00.000Z',
    modelId: MODEL_3D.id,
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
      <MemoryRouter initialEntries={['/3d']}>
        <Routes>
          <Route path="/3d" element={<Model3DPanel />} />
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
    selectedModel: { text: null, image: null, audio: null, video: null, '3d': MODEL_3D.id },
    selectedProvider: { text: null, image: null, audio: null, video: null, '3d': 'comfyui' },
  });

  useModel3DStore.setState({
    models: [],
    selectedModel: null,
    thumbnails: {},
    prompt: '',
    negativePrompt: '',
    referenceImage: null,
    referenceImageFile: null,
    isGenerating: false,
    params: { ...DEFAULT_3D_PARAMS },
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

describe('Model3DPanel', () => {
  it('shows the empty state and fills the prompt from an example card', async () => {
    renderPanel();

    expect(await screen.findByText('What should we build?')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /A stylized ceramic vase with blue glaze/ }));

    expect(useModel3DStore.getState().prompt).toContain('A stylized ceramic vase');
  });

  it('fills the prompt and negative prompt from the Prompts menu', async () => {
    useModel3DStore.setState({
      promptTemplates: [
        { id: 'p1', name: 'Vase study', prompt: 'a stylized vase', negativePrompt: 'holes', createdAt: '' },
      ],
    });
    renderPanel();
    await screen.findByText('What should we build?');

    fireEvent.click(screen.getByRole('button', { name: 'Prompts' }));
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Prompts' })).getByRole('button', { name: /^Vase study/ }),
    );

    expect(useModel3DStore.getState().prompt).toBe('a stylized vase');
    expect(useModel3DStore.getState().negativePrompt).toBe('holes');
  });

  it('generates on Ctrl+Enter with the selected model and runtime', async () => {
    useModel3DStore.setState({ prompt: 'a stylized vase' });
    renderPanel();
    await screen.findByText('What should we build?');

    fireEvent.keyDown(document, { key: 'Enter', ctrlKey: true });

    await waitFor(() => expect(useModel3DStore.getState().models).toHaveLength(1));
    expect(posts[0].url).toBe('/api/3d/text-to-3d');
    expect(posts[0].body).toMatchObject({ modelId: MODEL_3D.id, prompt: 'a stylized vase', runtime: 'comfyui' });
    // The newest model is what the viewport shows.
    expect(useModel3DStore.getState().selectedModel?.id).toBe(useModel3DStore.getState().models[0].id);
    expect(useModel3DStore.getState().models[0].seed).toBe(4242);
  });

  it('routes to image-to-3D when a reference image is attached, and records the flow', async () => {
    useModel3DStore.setState({ prompt: 'a vase like this', referenceImage: 'data:image/png;base64,AAA' });
    renderPanel();
    await screen.findByText('What should we build?');

    fireEvent.keyDown(document, { key: 'Enter', ctrlKey: true });

    await waitFor(() => expect(useModel3DStore.getState().models).toHaveLength(1));
    expect(posts[0].url).toBe('/api/3d/image-to-3d');
    expect(posts[0].body).toMatchObject({ referenceImage: 'data:image/png;base64,AAA' });
    expect(useModel3DStore.getState().models[0].usedReference).toBe(true);
  });

  it('opens the parameters rail from the header button', async () => {
    renderPanel();
    await screen.findByText('What should we build?');
    // Collapsed by default since the UX pass — the header button is the way in.
    expect(screen.queryByRole('button', { name: /Save as template/ })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Parameters' }));

    expect(screen.getByRole('button', { name: /Save as template/ })).toBeTruthy();
  });

  it('opens a model in the generator viewport from a history tile', async () => {
    useModel3DStore.setState({ models: [makeModel({ prompt: 'a mossy boulder' })] });
    renderPanel();

    fireEvent.click(await screen.findByRole('button', { name: /History/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Open model: a mossy boulder' }));

    // Back on the generator, with that model selected and its details showing.
    expect(await screen.findByRole('button', { name: /Export/ })).toBeTruthy();
    expect(useModel3DStore.getState().selectedModel?.prompt).toBe('a mossy boulder');
    expect(screen.getByText('text-to-3D')).toBeTruthy();
  });

  it('applies a saved template from the Templates tab', async () => {
    useModel3DStore.setState({ savedConfigs: [makeTemplate()] });
    renderPanel();
    await screen.findByText('What should we build?');

    fireEvent.click(screen.getByRole('button', { name: /Templates/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Use' }));

    const state = useModel3DStore.getState();
    expect(state.prompt).toBe('a tall ceramic vase');
    expect(state.params.steps).toBe(40);
    // The tab switched back to the generator, so the composer is on screen.
    expect(await screen.findByRole('button', { name: /Generate/ })).toBeTruthy();
  });

  it('offers a reconnect when the runtime is offline, and re-probes on click', async () => {
    runtimeConnected = false;
    renderPanel();

    const reconnect = await screen.findByRole('button', { name: /Reconnect runtimes/ });
    expect(screen.getByText(/offline/)).toBeTruthy();

    fireEvent.click(reconnect);

    await waitFor(() => expect(connectCalls).toBe(1));
  });
});
