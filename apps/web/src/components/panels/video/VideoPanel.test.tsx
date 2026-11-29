import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { ReactNode } from 'react';
import { DEFAULT_VIDEO_PARAMS } from '@lofiaistudio/shared';
import type { ProviderDescriptor, RuntimeStatus, VideoModel } from '@lofiaistudio/shared';
import { apiOk, http, installMsw } from '@/test/msw';
import { queryDefaults } from '@/lib/queryClient';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { useVideoStore, type GeneratedVideo } from '@/stores/videoStore';
import { useModelStore } from '@/stores';
import { VideoPanel } from './VideoPanel';

installMemoryStorage();

/**
 * Harness for the Video panel.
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

const VIDEO_MODEL: VideoModel = {
  id: 'MiniMax-H3-GGUF',
  name: 'MiniMax-H3-GGUF',
  modality: 'video',
  status: 'loaded',
  runtime: 'unsloth',
};

const PROVIDERS: ProviderDescriptor[] = [
  {
    id: 'unsloth',
    kind: 'local',
    name: 'Unsloth',
    supportedModalities: ['video'],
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
  http.get('/api/models/video', () => apiOk([VIDEO_MODEL])),
  http.get('/api/providers', () => apiOk(PROVIDERS)),
  http.get('/api/runtimes', () => apiOk(runtimeConnected ? RUNTIMES : [{ ...RUNTIMES[0], connected: false }])),
  http.post('/api/runtimes/connect', () => {
    connectCalls += 1;
    return apiOk(RUNTIMES);
  }),
  http.get('/api/video/workflows', () => apiOk([])),
  http.get('/api/storage/sources', () => apiOk([])),
  http.post('/api/video/text-to-video', async ({ request }) => {
    posts.push({ url: '/api/video/text-to-video', body: await request.json() });
    return apiOk({ videoFile: '/api/files/lofiaistudio/videos/gen.mp4', duration: 0.8, frames: 16 });
  }),
  http.post('/api/video/image-to-video', async ({ request }) => {
    posts.push({ url: '/api/video/image-to-video', body: await request.json() });
    return apiOk({ videoFile: '/api/files/lofiaistudio/videos/ref.mp4', duration: 0.8, frames: 16 });
  }),
);

function makeVideo(overrides: Partial<GeneratedVideo> = {}): GeneratedVideo {
  return {
    id: 'vid-1',
    url: '/api/files/lofiaistudio/videos/gen.mp4',
    prompt: 'a paper boat',
    params: { ...DEFAULT_VIDEO_PARAMS },
    modelId: 'MiniMax-H3-GGUF',
    timestamp: new Date('2026-10-17T10:00:00.000Z'),
    duration: 0.8,
    frames: 16,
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
      <MemoryRouter initialEntries={['/video']}>
        <Routes>
          <Route path="/video" element={<VideoPanel />} />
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
    selectedModel: { text: null, image: null, audio: null, video: VIDEO_MODEL.id, '3d': null },
    selectedProvider: { text: null, image: null, audio: null, video: 'unsloth', '3d': null },
  });

  useVideoStore.setState({
    videos: [],
    history: [],
    selectedVideo: null,
    prompt: '',
    negativePrompt: '',
    referenceImage: null,
    referenceImageFile: null,
    isGenerating: false,
    params: { ...DEFAULT_VIDEO_PARAMS },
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

describe('VideoPanel', () => {
  it('shows the empty state and fills the prompt from an example card', async () => {
    renderPanel();

    expect(await screen.findByText('What should move?')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /A paper boat drifting down a rainy street/ }));

    expect(useVideoStore.getState().prompt).toContain('A paper boat drifting down a rainy street');
  });

  it('fills the prompt and negative prompt from the Prompts menu', async () => {
    useVideoStore.setState({
      promptTemplates: [
        { id: 'p1', name: 'Boat drift', prompt: 'a paper boat', negativePrompt: 'jitter', createdAt: '' },
      ],
    });
    renderPanel();
    await screen.findByText('What should move?');

    fireEvent.click(screen.getByRole('button', { name: 'Prompts' }));
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Prompts' })).getByRole('button', { name: /^Boat drift/ }),
    );

    expect(useVideoStore.getState().prompt).toBe('a paper boat');
    expect(useVideoStore.getState().negativePrompt).toBe('jitter');
  });

  it('appends a camera motion to the prompt from a chip', async () => {
    useVideoStore.setState({ prompt: 'a paper boat' });
    renderPanel();
    await screen.findByText('What should move?');

    fireEvent.click(screen.getByRole('button', { name: '+ Orbit' }));

    expect(useVideoStore.getState().prompt).toBe('a paper boat, orbit');
  });

  it('writes a runtime-safe frame size from a size chip', async () => {
    renderPanel();
    await screen.findByText('What should move?');

    fireEvent.click(screen.getByRole('button', { name: '1024×576' }));

    expect(useVideoStore.getState().params).toMatchObject({ width: 1024, height: 576 });
  });

  it('generates on Ctrl+Enter and registers the result', async () => {
    useVideoStore.setState({ prompt: 'a paper boat' });
    renderPanel();
    await screen.findByText('What should move?');

    fireEvent.keyDown(document, { key: 'Enter', ctrlKey: true });

    await waitFor(() => expect(useVideoStore.getState().videos).toHaveLength(1));
    expect(posts[0].url).toBe('/api/video/text-to-video');
    expect(posts[0].body).toMatchObject({ modelId: 'MiniMax-H3-GGUF', prompt: 'a paper boat', runtime: 'unsloth' });
    expect(useVideoStore.getState().selectedVideo).toBeNull();
  });

  it('routes to image-to-image when a start frame is set, and records the mode', async () => {
    useVideoStore.setState({ prompt: 'continue this scene', referenceImage: 'data:image/png;base64,AAA' });
    renderPanel();
    await screen.findByText('What should move?');

    fireEvent.keyDown(document, { key: 'Enter', ctrlKey: true });

    await waitFor(() => expect(useVideoStore.getState().videos).toHaveLength(1));
    expect(posts[0].url).toBe('/api/video/image-to-video');
    expect(posts[0].body).toMatchObject({ referenceImage: 'data:image/png;base64,AAA' });
    expect(useVideoStore.getState().videos[0].usedReference).toBe(true);
  });

  it('opens the parameters rail from the header button', async () => {
    renderPanel();
    await screen.findByText('What should move?');
    // Collapsed by default since the UX pass — the header button is the way in.
    expect(screen.queryByText('Sampling')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Parameters' }));

    expect(screen.getByText('Sampling')).toBeTruthy();
  });

  it('opens the lightbox from a tile and deletes with confirmation', async () => {
    useVideoStore.setState({ videos: [makeVideo()] });
    renderPanel();

    fireEvent.click(await screen.findByRole('button', { name: 'Open video: a paper boat' }));
    expect(await screen.findByRole('button', { name: /Reuse settings/ })).toBeTruthy();

    h.confirm.mockResolvedValue(true);
    fireEvent.click(screen.getByRole('button', { name: /Delete/ }));

    await waitFor(() => expect(useVideoStore.getState().videos).toHaveLength(0));
  });

  it('shows the recorded mode in the lightbox details', async () => {
    useVideoStore.setState({ videos: [makeVideo({ usedReference: true })] });
    renderPanel();

    fireEvent.click(await screen.findByRole('button', { name: 'Open video: a paper boat' }));

    expect(await screen.findByText('image-to-video')).toBeTruthy();
  });

  it('renders the history grid from the history slice', async () => {
    useVideoStore.setState({ history: [makeVideo({ prompt: 'a fox in snow' })] });
    renderPanel();
    await screen.findByText('What should move?');

    fireEvent.click(screen.getByRole('button', { name: /History/ }));

    expect(await screen.findByRole('button', { name: 'Open video: a fox in snow' })).toBeTruthy();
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
