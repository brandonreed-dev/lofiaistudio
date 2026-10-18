import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { ReactNode } from 'react';
import type { AudioModel, ProviderDescriptor, RuntimeStatus } from '@lofiaistudio/shared';
import { apiOk, http, installMsw } from '@/test/msw';
import { queryDefaults } from '@/lib/queryClient';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { useAudioStore } from '@/stores/audioStore';
import { useModelStore } from '@/stores';
import { AudioPanel } from './AudioPanel';

installMemoryStorage();

/**
 * Harness for the Audio panel.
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
  triggerDownload: vi.fn(),
}));

const STT_MODEL: AudioModel = {
  id: 'whisper-base',
  name: 'whisper-base',
  modality: 'audio',
  status: 'loaded',
  runtime: 'transformers',
  type: 'stt',
};

const TTS_MODEL: AudioModel = {
  id: 'mms-tts-eng',
  name: 'mms-tts-eng',
  modality: 'audio',
  status: 'loaded',
  runtime: 'transformers',
  type: 'tts',
};

const PROVIDERS: ProviderDescriptor[] = [
  {
    id: 'transformers',
    kind: 'local',
    name: 'Built-in (transformers.js)',
    supportedModalities: ['audio'],
    connected: true,
    endpoint: 'built-in',
    modelCount: 2,
  },
];

const RUNTIMES: RuntimeStatus[] = [{ type: 'transformers', connected: true, endpoint: 'built-in', models: [] }];

/** Every write the panel makes, so a test can assert the wire payload. */
const posts: { url: string; body: unknown }[] = [];

installMsw(
  http.get('/api/models/audio', () => apiOk([STT_MODEL, TTS_MODEL])),
  http.get('/api/providers', () => apiOk(PROVIDERS)),
  http.get('/api/runtimes', () => apiOk(RUNTIMES)),
  http.get('/api/storage/sources', () => apiOk([])),
  http.post('/api/audio/transcribe', async ({ request }) => {
    posts.push({ url: '/api/audio/transcribe', body: await request.json() });
    return apiOk({ text: 'Okay, so here is the plan.', duration: 4, language: 'en' });
  }),
  http.post('/api/audio/synthesize', async ({ request }) => {
    posts.push({ url: '/api/audio/synthesize', body: await request.json() });
    return apiOk({ audioFile: 'data:audio/wav;base64,AAAA', duration: 6, voice: 'default' });
  }),
);

function renderPanel() {
  const client = new QueryClient({ defaultOptions: { queries: { ...queryDefaults, retry: false } } });
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return render(
    <Wrapper>
      <MemoryRouter initialEntries={['/audio']}>
        <Routes>
          <Route path="/audio" element={<AudioPanel />} />
        </Routes>
      </MemoryRouter>
    </Wrapper>,
  );
}

beforeEach(() => {
  posts.length = 0;
  h.pushToast.mockClear();
  h.confirm.mockResolvedValue(false);

  useModelStore.setState({
    selectedModel: { text: null, image: null, audio: STT_MODEL.id, video: null, '3d': null },
    selectedProvider: { text: null, image: null, audio: 'transformers', video: null, '3d': null },
  });

  useAudioStore.setState({
    mode: 'stt',
    selectedSttModel: null,
    selectedTtsModel: null,
    sttProvider: 'transformers',
    ttsProvider: 'transformers',
    audioFile: null,
    audioDataUrl: null,
    text: '',
    isProcessing: false,
    errorMessage: null,
    transcriptions: [],
    syntheses: [],
    history: [],
    savedConfigs: [],
    selectedResult: null,
    currentlyPlaying: null,
    searchQuery: '',
    sortBy: 'newest',
    showStarsOnly: false,
  });
});

describe('AudioPanel', () => {
  it('switches the input card with the direction cards', async () => {
    renderPanel();
    expect(await screen.findByText('Click to record')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Text to Speech/ }));

    expect(screen.getByLabelText('Text to synthesize')).toBeTruthy();
    expect(screen.queryByText('Click to record')).toBeNull();
  });

  it('transcribes the loaded clip and records the model it used', async () => {
    useAudioStore.setState({
      audioDataUrl: 'data:audio/wav;base64,AAAA',
      audioFile: new File(['x'], 'clip.wav', { type: 'audio/wav' }),
    });
    renderPanel();

    fireEvent.click(await screen.findByRole('button', { name: /^Transcribe/ }));

    await waitFor(() => expect(useAudioStore.getState().transcriptions).toHaveLength(1));
    expect(posts[0].url).toBe('/api/audio/transcribe');
    expect(posts[0].body).toMatchObject({ modelId: 'whisper-base', runtime: 'transformers' });
    // The model is recorded on the result, so the card can show it later.
    expect(useAudioStore.getState().transcriptions[0]).toMatchObject({
      text: 'Okay, so here is the plan.',
      language: 'en',
      modelId: 'whisper-base',
      modelName: 'whisper-base',
    });
  });

  it('synthesizes the text with the requested speed', async () => {
    useAudioStore.setState({
      mode: 'tts',
      text: 'welcome aboard',
      params: { ...useAudioStore.getState().params, speed: 1.5 },
    });
    renderPanel();

    fireEvent.click(await screen.findByRole('button', { name: /Synthesize speech/ }));

    await waitFor(() => expect(useAudioStore.getState().syntheses).toHaveLength(1));
    expect(posts[0].body).toMatchObject({
      modelId: 'mms-tts-eng',
      text: 'welcome aboard',
      params: { speed: 1.5 },
    });
    expect(useAudioStore.getState().syntheses[0]).toMatchObject({ modelName: 'mms-tts-eng', speed: 1.5 });
  });

  it('runs the active direction on Ctrl+Enter', async () => {
    useAudioStore.setState({ mode: 'tts', text: 'hello there' });
    renderPanel();
    await screen.findByRole('button', { name: /Synthesize speech/ });

    fireEvent.keyDown(document, { key: 'Enter', ctrlKey: true });

    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0].url).toBe('/api/audio/synthesize');
  });

  it('toggles the parameters rail from the header', async () => {
    renderPanel();
    await screen.findByText('Click to record');
    expect(screen.queryByText('STT Model')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Parameters' }));

    expect(await screen.findByText('STT Model')).toBeTruthy();
  });

  it('filters history by kind', async () => {
    useAudioStore.setState({
      history: [
        {
          type: 'transcription',
          data: {
            id: 't1',
            text: 'spoken words',
            duration: 5,
            audioFileName: 'clip.wav',
            timestamp: new Date(),
          },
        },
        {
          type: 'synthesis',
          data: {
            id: 's1',
            text: 'generated words',
            duration: 9,
            audioUrl: 'blob:x',
            voice: 'default',
            timestamp: new Date(),
          },
        },
      ],
    });
    renderPanel();
    fireEvent.click(await screen.findByRole('button', { name: /History/ }));

    expect(await screen.findByText('clip.wav')).toBeTruthy();
    expect(screen.getByText('generated words')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Speech' }));

    expect(screen.queryByText('generated words')).toBeNull();
    expect(screen.getByText('clip.wav')).toBeTruthy();
  });

  it('opens the save-template dialog from the Templates tab', async () => {
    renderPanel();
    await screen.findByText('Click to record');

    fireEvent.click(screen.getByRole('button', { name: /Templates/ }));
    fireEvent.click(await screen.findByRole('button', { name: /From current settings/ }));

    expect(await screen.findByLabelText('Template name')).toBeTruthy();
  });

  it('restores a synthesis into the generator with Reuse', async () => {
    useAudioStore.setState({
      mode: 'tts',
      syntheses: [
        {
          id: 's1',
          text: 'welcome aboard',
          audioUrl: 'blob:x',
          duration: 9,
          timestamp: new Date(),
          voice: 'default',
          speed: 1.5,
        },
      ],
    });
    renderPanel();
    await screen.findByLabelText('Text to synthesize');

    fireEvent.click(screen.getByRole('button', { name: 'Reuse' }));

    expect(useAudioStore.getState().text).toBe('welcome aboard');
    expect(useAudioStore.getState().params.speed).toBe(1.5);
  });
});
