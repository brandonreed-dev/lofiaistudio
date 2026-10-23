import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type {
  AppSettings,
  ProviderDescriptor,
  RuntimeEvent,
  RuntimeStatus,
  SupervisorSnapshot,
} from '@lofiaistudio/shared';
import { apiOk, http, installMsw } from '@/test/msw';
import { queryDefaults } from '@/lib/queryClient';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { DEFAULT_SERVER_FILTERS, useServersStore } from '@/stores/serversStore';
import { axeViolations, describeViolations } from '@/test/axe';
import { ServersPanel } from './ServersPanel';

installMemoryStorage();

/**
 * Harness for the Servers panel.
 *
 * The wire is MSW, so the real `api()` client and the real query cache run — the panel's
 * whole job is to join six reads into one row per service, and faking the hooks would test
 * the fakes. Two side channels are stubbed (the toast sink and the dialog host) because the
 * assertions are about *what the panel asks for*, not how a Radix dialog paints.
 */
const h = vi.hoisted(() => ({
  pushToast: vi.fn(),
  writes: [] as Array<{ method: string; url: string; body: unknown }>,
}));

vi.mock('@/stores/orchestrationStore', () => {
  const store = { pushToast: h.pushToast };
  return {
    useOrchestrationStore: (selector?: (state: typeof store) => unknown) => (selector ? selector(store) : store),
  };
});

vi.mock('@/components/ui/dialog', () => ({
  useAppDialog: () => ({ dialog: null, info: vi.fn(), prompt: vi.fn(), confirm: vi.fn() }),
}));

const RUNTIMES: RuntimeStatus[] = [
  {
    type: 'ollama',
    connected: true,
    endpoint: 'http://localhost:11434',
    version: '0.5.0',
    models: [{ id: 'llama3.2', name: 'Llama 3.2', modality: 'text', status: 'loaded', runtime: 'ollama' }],
  },
  { type: 'comfyui', connected: false, endpoint: 'http://localhost:8188', models: [] },
  { type: 'llama-cpp', connected: true, endpoint: 'Built-in (node-llama-cpp)', models: [] },
  { type: 'transformers', connected: true, endpoint: 'Built-in (transformers.js)', models: [] },
  { type: 'qwen3-asr', connected: true, endpoint: 'http://localhost:8001', models: [] },
  { type: 'qwen3-tts', connected: true, endpoint: 'http://localhost:8001', models: [] },
  { type: 'unsloth', connected: false, endpoint: 'http://localhost:8888', models: [] },
];

const SUPERVISOR: SupervisorSnapshot = {
  enabled: true,
  services: [
    {
      service: 'ollama',
      label: 'Ollama',
      kind: 'external',
      adapters: ['ollama'],
      state: 'running',
      command: 'ollama serve',
      pid: 4242,
      restarts: 0,
    },
    {
      service: 'comfyui',
      label: 'ComfyUI',
      kind: 'external',
      adapters: ['comfyui'],
      state: 'stopped',
      command: 'python main.py',
      restarts: 1,
    },
    {
      service: 'qwen3-audio',
      label: 'Qwen3 Audio',
      kind: 'external',
      adapters: ['qwen3-asr', 'qwen3-tts'],
      state: 'stopped',
      restarts: 0,
    },
    { service: 'unsloth', label: 'Unsloth', kind: 'external', adapters: ['unsloth'], state: 'stopped', restarts: 0 },
    {
      service: 'openai-compatible',
      label: 'OpenAI-compatible server',
      kind: 'external',
      adapters: ['openai-compatible'],
      state: 'stopped',
      restarts: 0,
    },
  ],
};

const PROVIDERS: ProviderDescriptor[] = [
  { id: 'ollama', kind: 'local', name: 'Ollama', supportedModalities: ['text'], connected: true, modelCount: 1 },
  {
    id: 'comfyui',
    kind: 'local',
    name: 'ComfyUI',
    supportedModalities: ['image', 'video'],
    connected: false,
    modelCount: 0,
  },
  { id: 'qwen3-asr', kind: 'local', name: 'Qwen3 ASR', supportedModalities: ['audio'], connected: true, modelCount: 1 },
  { id: 'qwen3-tts', kind: 'local', name: 'Qwen3 TTS', supportedModalities: ['audio'], connected: true, modelCount: 1 },
];

const EVENTS: RuntimeEvent[] = [
  {
    id: 'e1',
    service: 'ollama',
    type: 'started',
    at: new Date(Date.now() - 5 * 60_000).toISOString(),
    source: 'supervisor',
    detail: 'answered in 41 ms',
  },
  {
    id: 'e2',
    service: 'comfyui',
    type: 'crashed',
    at: new Date(Date.now() - 60 * 60_000).toISOString(),
    source: 'supervisor',
    detail: 'Exited with code 1.',
  },
];

const SETTINGS = {
  runtimes: { ollama: 'http://localhost:11434', comfyui: 'http://localhost:8188' },
  runtimeProcesses: { comfyui: { command: 'python main.py', healthIntervalSec: 15 } },
} as unknown as AppSettings;

installMsw(
  http.get('/api/runtimes', () => apiOk(RUNTIMES)),
  http.get('/api/runtimes/supervisor', () => apiOk(SUPERVISOR)),
  http.get('/api/runtimes/events', () => apiOk(EVENTS)),
  http.get('/api/providers', () => apiOk(PROVIDERS)),
  http.get('/api/settings', () => apiOk(SETTINGS)),
  http.get('/api/system/resources', () =>
    apiOk({
      cpu: { cores: 8, usagePercent: 12 },
      memory: { totalBytes: 32 * 1024 ** 3, usedBytes: 8 * 1024 ** 3, freeBytes: 24 * 1024 ** 3 },
    }),
  ),
  http.get('/api/dashboard/metrics', () =>
    apiOk({
      range: '7d',
      models: [
        {
          modelId: 'llama3.2',
          runtime: 'ollama',
          modality: 'text',
          requests: 12,
          errors: 0,
          avgLatencyMs: 250,
          tokens: 0,
          tokensPerSecond: null,
        },
      ],
      totals: { requests: 12 },
    }),
  ),
  http.put('/api/settings', async ({ request }) => {
    const body = (await request.json()) as Record<string, unknown>;
    h.writes.push({ method: 'PUT', url: '/api/settings', body });
    return apiOk({ ...SETTINGS, ...body });
  }),
  http.post('/api/runtimes/connect', () => apiOk(RUNTIMES)),
  http.post('/api/runtimes/probe', () => apiOk({ reachable: true, status: 200, latencyMs: 7 })),
  http.post('/api/runtimes/discover', () =>
    apiOk([
      {
        port: 11434,
        label: 'Ollama',
        service: 'ollama',
        url: 'http://localhost:11434',
        reachable: true,
        status: 200,
        latencyMs: 3,
        configured: true,
        commandHint: 'ollama serve',
      },
      {
        port: 1234,
        label: 'LM Studio',
        service: 'openai-compatible',
        url: 'http://localhost:1234',
        reachable: true,
        status: 200,
        latencyMs: 9,
        configured: false,
        commandHint: '',
      },
    ]),
  ),
  http.post('/api/runtimes/:service/start', ({ params }) => {
    h.writes.push({ method: 'POST', url: `/api/runtimes/${String(params.service)}/start`, body: null });
    return apiOk({ service: String(params.service), state: 'starting' });
  }),
  http.post('/api/runtimes/:service/stop', ({ params }) => {
    h.writes.push({ method: 'POST', url: `/api/runtimes/${String(params.service)}/stop`, body: null });
    return apiOk({ service: String(params.service), state: 'stopping' });
  }),
  http.post('/api/runtimes/:service/restart', ({ params }) => {
    h.writes.push({ method: 'POST', url: `/api/runtimes/${String(params.service)}/restart`, body: null });
    return apiOk({ service: String(params.service), state: 'restarting' });
  }),
);

function renderPanel() {
  const client = new QueryClient({ defaultOptions: queryDefaults });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/servers']}>
        <ServersPanel />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** Waits for the first row to arrive, so assertions do not race the six reads. */
async function renderReady() {
  const view = renderPanel();
  await screen.findAllByText('Ollama');
  return view;
}

/** The card a service is drawn in, scoped by its own accessible group name. */
async function card(label: string): Promise<HTMLElement> {
  return screen.findByRole('group', { name: label });
}

beforeEach(() => {
  h.writes.length = 0;
  vi.clearAllMocks();
  // The view store is module-level, so a test that opened a lightbox would otherwise leave
  // it open for the next one — and an axe scan that silently includes a previous test's
  // dialog is worse than no scan.
  useServersStore.setState({ tab: 'runtimes', filters: DEFAULT_SERVER_FILTERS, openService: null });
});

describe('ServersPanel', () => {
  it('joins every service into one row, with its real status', async () => {
    await renderReady();

    // Seven services from the shared table — not seven adapters, and not the four the old
    // panel listed.
    for (const label of ['Ollama', 'ComfyUI', 'Qwen3 Audio', 'Unsloth', 'OpenAI-compatible server']) {
      expect(screen.getAllByRole('button', { name: label }).length, label).toBeGreaterThan(0);
    }
    // The qwen3 pair is one card, with both adapters behind it.
    expect(screen.queryByRole('button', { name: 'Qwen3 ASR' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Qwen3 TTS' })).toBeNull();

    // A service with no endpoint is "not configured" rather than "offline".
    expect(screen.getAllByText('Not configured').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Online').length).toBeGreaterThan(0);
  });

  it('shows the measured figures, and names the coverage behind them', async () => {
    await renderReady();

    expect(screen.getByText('Runtimes online')).toBeTruthy();
    expect(screen.getByText('Models loaded')).toBeTruthy();
    // 12 requests over the window, from the metrics payload.
    expect(screen.getByText('Measured over 7d')).toBeTruthy();
    // The figure is on the KPI card and on Ollama's own card, from the same measurement.
    expect(screen.getAllByText('250 ms').length).toBeGreaterThan(1);
    // One recorded crash inside 48 h.
    expect(screen.getByText('Incidents · 48 h')).toBeTruthy();
    expect(screen.getByText('From recorded transitions')).toBeTruthy();
  });

  it('starts a service through the supervisor', async () => {
    await renderReady();

    const comfyui = await card('ComfyUI');
    within(comfyui).getByRole('button', { name: /Start/ }).click();

    await waitFor(() => {
      expect(h.writes).toContainEqual({ method: 'POST', url: '/api/runtimes/comfyui/start', body: null });
    });
    expect(h.pushToast).toHaveBeenCalledWith(expect.stringContaining('ComfyUI'));
  });

  it('offers Stop and Restart only while a process is running', async () => {
    await renderReady();

    const ollama = await card('Ollama');
    expect(within(ollama).getByRole('button', { name: /Stop/ })).toBeTruthy();
    expect(within(ollama).queryByRole('button', { name: /^Start$/ })).toBeNull();

    within(ollama)
      .getByRole('button', { name: /Restart/ })
      .click();
    await waitFor(() => {
      expect(h.writes).toContainEqual({ method: 'POST', url: '/api/runtimes/ollama/restart', body: null });
    });
  });

  it('draws no process control for a built-in engine', async () => {
    await renderReady();

    const builtIn = await card('Built-in (llama.cpp)');
    expect(within(builtIn).queryByRole('button', { name: /^Start$/ })).toBeNull();
    expect(within(builtIn).queryByRole('button', { name: /Logs/ })).toBeNull();
    // It is still a row with its own state — it is simply not a process Studio owns.
    expect(within(builtIn).getByText('built-in')).toBeTruthy();
  });

  it('sends the whole runtimes object when an endpoint is saved', async () => {
    await renderReady();

    // Open Configure on ComfyUI, change the port, save.
    const comfyui = await card('ComfyUI');
    within(comfyui)
      .getByRole('button', { name: /Configure/ })
      .click();
    const endpoint = await screen.findByLabelText('Endpoint');
    fireEvent.change(endpoint, { target: { value: 'http://localhost:9999' } });
    screen.getByRole('button', { name: /Save changes/ }).click();

    await waitFor(() => {
      const write = h.writes.find((entry) => entry.method === 'PUT');
      // Ollama's endpoint must survive: the server *replaces* `runtimes`, it does not merge
      // into it, so a partial object would silently delete it.
      expect(write?.body).toEqual({
        runtimes: { ollama: 'http://localhost:11434', comfyui: 'http://localhost:9999' },
      });
    });
  });

  it('has no accessibility violations', async () => {
    const { container } = await renderReady();

    const violations = await axeViolations(container);
    expect(violations, describeViolations(violations)).toHaveLength(0);
  });

  it('has no accessibility violations with the lightbox open', async () => {
    // The lightbox is not portalled, so the render container covers it — and its own axe
    // pass is the only thing that checks the four tabs' markup.
    const { container } = await renderReady();
    const comfyui = await card('ComfyUI');
    within(comfyui)
      .getByRole('button', { name: /Configure/ })
      .click();
    await screen.findByLabelText('Endpoint');

    const violations = await axeViolations(container);
    expect(violations, describeViolations(violations)).toHaveLength(0);
  });
});
