import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import type { AppSettings, Model, RuntimeStatus, StoragePathsInfo, SystemResources } from '@lofiaistudio/shared';
import { apiFail, apiOk, http, HttpResponse, installMsw, server } from '@/test/msw';
import { queryDefaults } from '@/lib/queryClient';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { useAppStore } from '@/stores/appStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { axeViolations, describeViolations } from '@/test/axe';
import { SettingsPanel } from './SettingsPanel';

installMemoryStorage();

/**
 * The Settings panel.
 *
 * The wire is MSW's, so the reads are the real contract: the record, the resolved storage
 * paths, the runtime list, the host sample, the model lists and the cloud rows. What is
 * pinned beyond the rendering is the **write**: `PUT /api/settings` merges, so a patch that
 * named an unchanged key (or a key this page does not own) would be a real bug, and the body
 * is asserted rather than assumed.
 *
 * The cloud grid is the Integrations panel's component, so its six source reads are handled
 * here too — a panel that stopped asking for one of them would fail loudly rather than render
 * an empty section.
 */

const settings: AppSettings = {
  runtimes: {
    ollama: 'http://localhost:11434',
    comfyui: 'http://localhost:8188',
    unsloth: 'http://localhost:8888',
    unslothApiKey: '',
    qwen3Audio: 'http://localhost:8001',
  },
  outputDir: 'C:/Users/brand/.lofiaistudio/outputs',
  modelsDir: 'D:/lofi-models',
  theme: 'dark',
  cloudProviders: [],
};

const storagePaths: StoragePathsInfo = {
  dataDir: 'C:/Users/brand/.lofiaistudio',
  databaseDir: 'C:/Users/brand/AppData/lofiaistudio',
  defaultDataDir: 'C:/Users/brand/.lofiaistudio',
  defaultDatabaseDir: 'C:/Users/brand/AppData/lofiaistudio',
  storePath: 'C:/Users/brand/AppData/lofiaistudio/lofiaistudio.db',
  encryptionKeyPath: 'C:/Users/brand/AppData/lofiaistudio/key',
  outputsDir: 'C:/Users/brand/.lofiaistudio/outputs',
  modelsDir: 'D:/lofi-models',
  defaultModelsDir: 'C:/Users/brand/.lofiaistudio/models',
  overridden: false,
  envVars: {
    data: 'LOFIAISTUDIO_DATA_DIR',
    database: 'LOFIAISTUDIO_DB_DIR',
    master: 'LOFIAISTUDIO_CONFIG_DIR',
  },
};

const runtimes: RuntimeStatus[] = [
  { type: 'ollama', connected: true, endpoint: 'http://localhost:11434', version: '0.3.0', models: [] },
  { type: 'comfyui', connected: false, endpoint: 'http://localhost:8188', models: [] },
];

const resources: SystemResources = {
  memory: { totalBytes: 32 * 1024 ** 3, freeBytes: 10 * 1024 ** 3, usedBytes: 22 * 1024 ** 3 },
  cpu: { cores: 16, usagePercent: 34 },
  disk: {
    path: 'C:/Users/brand/.lofiaistudio/outputs',
    totalBytes: 1000 * 1024 ** 3,
    freeBytes: 400 * 1024 ** 3,
    usedBytes: 600 * 1024 ** 3,
  },
  sampledAt: '2026-10-23T10:00:00.000Z',
};

const models: Model[] = [
  {
    id: 'gemma3:4b',
    name: 'gemma3:4b',
    modality: 'text',
    status: 'unloaded',
    runtime: 'ollama',
    metadata: { size: 3 * 1024 ** 3 },
  },
];

/** Every write the panel makes, recorded so a test can assert what it sent. */
const writes: unknown[] = [];

function handlers() {
  return [
    http.get('/api/settings', () => apiOk(settings)),
    http.get('/api/settings/storage-paths', () => apiOk(storagePaths)),
    http.get('/api/runtimes', () => apiOk(runtimes)),
    http.get('/api/system/resources', () => apiOk(resources)),
    http.get('/api/models/:modality', ({ params }) => apiOk(params.modality === 'text' ? models : [])),
    http.get('/api/cloud-providers', () => apiOk([])),
    // The cloud grid's other five sources.
    http.get('/api/inbox/accounts', () => apiOk([])),
    http.get('/api/calendarEvents/sources', () => apiOk([])),
    http.get('/api/channels', () => apiOk({ channels: [] })),
    http.get('/api/integrations', () => apiOk([])),
    http.put('/api/settings', async ({ request }) => {
      const body = (await request.json()) as Partial<AppSettings>;
      writes.push(body);
      // The real route merges, so answer with the merged record.
      return apiOk({ ...settings, ...body });
    }),
    // The per-endpoint Test action fetches the runtime URL directly, never through `api()`.
    http.get('http://localhost:11434', () => HttpResponse.text('ok')),
  ];
}

installMsw(...handlers());

function renderPanel() {
  const client = new QueryClient({ defaultOptions: { queries: { ...queryDefaults, retry: false } } });
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <MemoryRouter>{children}</MemoryRouter>
    </QueryClientProvider>
  );
  return render(
    <Wrapper>
      <SettingsPanel />
    </Wrapper>,
  );
}

beforeEach(() => {
  writes.length = 0;
  useSettingsStore.setState({ category: 'appearance' });
  useAppStore.setState({ theme: 'system' });
  useOrchestrationStore.setState({ toasts: [] });
});

/** The panel has rendered its first section once the theme row is on screen. */
async function ready() {
  await waitFor(() => {
    expect(screen.getByText('Runtimes connected')).toBeDefined();
  });
  await waitFor(() => {
    expect(screen.getByRole('button', { name: 'Save' })).toBeDefined();
  });
}

/** Open one section from the sidebar. */
function openSection(name: string) {
  fireEvent.click(screen.getByRole('button', { name: new RegExp(name) }));
}

describe('SettingsPanel', () => {
  it('renders the figures, the sections and the draft’s theme', async () => {
    renderPanel();
    await ready();

    // Two runtimes, one offline — the denominator keeps it honest.
    expect(screen.getByText('1 / 2')).toBeDefined();
    expect(screen.getByText('1 offline')).toBeDefined();
    expect(screen.getByText('22.0 GB / 32.0 GB')).toBeDefined();
    expect(screen.getByText('3.0 GB')).toBeDefined();
    expect(screen.getByText('1 of 1 reported a size')).toBeDefined();

    // The stored theme is what the segmented control shows, and the badge agrees.
    expect(screen.getByRole('button', { name: 'Dark' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: /Appearance/ }).textContent).toContain('dark');
  });

  it('switches sections from the sidebar', async () => {
    renderPanel();
    await ready();

    expect(screen.queryByText('Media root')).toBeNull();
    openSection('Storage locations');

    expect(screen.getByText('Media root')).toBeDefined();
    // The reported roots are read-only fields, so the value is the assertion — not text.
    expect(screen.getByLabelText('Media root')).toHaveProperty('value', storagePaths.dataDir);
    expect(screen.getByLabelText('Store file')).toHaveProperty('value', storagePaths.storePath);
    expect(screen.getByLabelText('Models directory')).toHaveProperty('value', 'D:/lofi-models');
  });

  it('searches across every section and says so when nothing matches', async () => {
    renderPanel();
    await ready();

    fireEvent.change(screen.getByLabelText('Search settings'), { target: { value: '11434' } });

    // The Ollama endpoint row, from a section that is not the active one.
    expect(screen.getByLabelText('Ollama endpoint')).toBeDefined();
    expect(screen.queryByText('Media root')).toBeNull();

    fireEvent.change(screen.getByLabelText('Search settings'), { target: { value: 'vram' } });
    expect(screen.getByText(/No settings match/)).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(screen.getByRole('button', { name: 'Dark' })).toBeDefined();
  });

  it('marks the page dirty, previews the theme, and discards', async () => {
    renderPanel();
    await ready();

    expect(screen.queryByText('Unsaved changes')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Light' }));

    expect(screen.getByText('Unsaved changes')).toBeDefined();
    // The shell is themed immediately; the stored value waits for Save.
    expect(useAppStore.getState().theme).toBe('light');

    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));

    expect(screen.queryByText('Unsaved changes')).toBeNull();
    expect(useAppStore.getState().theme).toBe('dark');
    expect(screen.getByRole('button', { name: 'Dark' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('saves only the fields this page owns, and only the ones that changed', async () => {
    renderPanel();
    await ready();

    openSection('Runtime endpoints');
    fireEvent.change(screen.getByLabelText('ComfyUI endpoint'), { target: { value: 'http://192.168.1.5:8188' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(writes).toHaveLength(1);
    });

    const body = writes[0] as Record<string, unknown>;
    // The endpoints travel whole, because the server replaces the object.
    expect(body.runtimes).toEqual({
      ollama: 'http://localhost:11434',
      comfyui: 'http://192.168.1.5:8188',
      unsloth: 'http://localhost:8888',
      unslothApiKey: '',
      qwen3Audio: 'http://localhost:8001',
      // Sent through even when untouched: the server replaces the object, so omitting a key deletes it.
      openaiCompatible: '',
    });
    // Everything else is somebody else's field: a full-body write would clobber it.
    expect(body).not.toHaveProperty('outputDir');
    expect(body).not.toHaveProperty('cloudProviders');
    expect(body).not.toHaveProperty('theme');

    await waitFor(() => {
      expect(screen.queryByText('Unsaved changes')).toBeNull();
    });
  });

  it('does not write when a field is changed back', async () => {
    renderPanel();
    await ready();

    openSection('Runtime endpoints');
    const field = screen.getByLabelText('Ollama endpoint');
    fireEvent.change(field, { target: { value: 'http://10.0.0.9:11434' } });
    fireEvent.change(field, { target: { value: 'http://localhost:11434' } });

    expect(screen.queryByText('Unsaved changes')).toBeNull();
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    expect(writes).toHaveLength(0);
  });

  it('reports a refused save instead of swallowing it', async () => {
    server.use(
      http.put('/api/settings', () => apiFail('modelsDir must be an absolute path (for example D:\\lofi-models)', 400)),
    );
    renderPanel();
    await ready();

    openSection('Storage locations');
    fireEvent.change(screen.getByLabelText('Models directory'), { target: { value: 'relative/models' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      expect.stringContaining('modelsDir must be an absolute path'),
    );
  });

  it('tests one endpoint against the address the user typed', async () => {
    renderPanel();
    await ready();

    openSection('Runtime endpoints');
    // Only the row for the address with a handler answers, so the chip is a real result.
    fireEvent.click(screen.getAllByRole('button', { name: 'Test' })[0]!);

    expect(await screen.findByText('Answered')).toBeDefined();
  });

  it('resets the form to the shared defaults, behind a confirmation', async () => {
    renderPanel();
    await ready();

    openSection('Runtime endpoints');
    fireEvent.click(screen.getByRole('button', { name: 'Reset to defaults' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Reset' }));

    // The models directory is cleared, which is the server's own "use the default" value.
    // Awaiting, because the confirmation resolves a promise the click does not.
    openSection('Storage locations');
    await waitFor(() => {
      expect(screen.getByLabelText('Models directory')).toHaveProperty('value', '');
    });
    expect(screen.getByText('Unsaved changes')).toBeDefined();
  });

  it('runs diagnostics over the reads it already makes', async () => {
    renderPanel();
    await ready();

    fireEvent.click(screen.getByRole('button', { name: /Diagnostics/ }));

    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('Ollama');
    expect(dialog.textContent).toContain('ComfyUI');
    // The offline runtime is reported as a failure, with its endpoint and no invention.
    expect(dialog.textContent).toContain('http://localhost:8188 — no response');
    expect(dialog.textContent).toContain('Storage roots');
    // Six rows for these fixtures: two runtimes, the storage roots, the models directory, the
    // settings record (warned, because the Unsloth key is blank) and the host sample.
    expect(dialog.textContent).toContain('3 of 6 checks passed');
    expect(dialog.textContent).toContain('1 runtime did not answer');

    // Escape closes it — the dialog owns its own key, not the panel.
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });

  it('exports the draft, and imports a blob into the draft rather than the store', async () => {
    renderPanel();
    await ready();

    fireEvent.click(screen.getByRole('button', { name: /Export \/ import/ }));
    const area = await screen.findByLabelText('Settings JSON');
    expect((area as HTMLTextAreaElement).value).toContain('"modelsDir": "D:/lofi-models"');

    // Nonsense is reported rather than half-applied.
    fireEvent.change(area, { target: { value: '{ not json' } });
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(await screen.findByText(/not valid JSON/)).toBeDefined();

    // A valid blob fills the form and marks it dirty; nothing is written yet.
    fireEvent.change(area, { target: { value: '{"theme":"light"}' } });
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(useAppStore.getState().theme).toBe('light');
    expect(screen.getByText('Unsaved changes')).toBeDefined();
    expect(writes).toHaveLength(0);
  });

  it('embeds the cloud rows the Integrations panel owns', async () => {
    renderPanel();
    await ready();

    openSection('Cloud providers');
    expect(await screen.findByText('OpenAI')).toBeDefined();
  });

  it('has no accessibility violations', async () => {
    renderPanel();
    await ready();

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
