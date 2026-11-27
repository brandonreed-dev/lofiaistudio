import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { AudioModel, ProviderDescriptor, TextGenerationParams, TextModel } from '@lofiaistudio/shared';
import { TextParamsPanel } from './TextParamsPanel';
import { axeViolations, describeViolations } from '@/test/axe';

const stores = vi.hoisted(() => ({
  chat: {
    parameters: {} as TextGenerationParams,
    setParameters: vi.fn(),
    systemPrompt: '',
    setSystemPrompt: vi.fn(),
    memory: { enabled: false, mode: 'window', windowSize: 10, summaryFrequency: 5 },
    setMemory: vi.fn(),
    sttModel: null as string | null,
    setSttModel: vi.fn(),
    ttsModel: null as string | null,
    setTtsModel: vi.fn(),
    sessionSummaryFormat: 'none',
    setSessionSummaryFormat: vi.fn(),
    templates: [] as { id: string; name: string }[],
    applyTemplate: vi.fn(),
  },
  models: {
    selectedModel: { text: null as string | null },
    setSelectedModel: vi.fn(),
    selectedProvider: { text: null as string | null },
    setSelectedProvider: vi.fn(),
    cloudModels: {} as Record<string, { id: string; name: string }[]>,
    cloudModelsDegraded: {} as Record<string, boolean>,
    cloudModelsLoading: null as string | null,
    fetchCloudModels: vi.fn(),
  },
  queries: {
    audioModels: [] as AudioModel[],
    textModels: [] as TextModel[],
    providers: [] as ProviderDescriptor[],
    providersLoading: false,
  },
}));

vi.mock('@/stores/chatStore', () => ({
  useChatStore: (selector: (state: typeof stores.chat) => unknown) => selector(stores.chat),
}));
vi.mock('@/stores', () => ({
  useModelStore: (selector: (state: typeof stores.models) => unknown) => selector(stores.models),
}));
vi.mock('@/lib/queries/models', () => ({
  useModels: (modality: 'text' | 'audio') => ({
    data: modality === 'text' ? stores.queries.textModels : stores.queries.audioModels,
  }),
  // The pickers use the chat-safe list; the fixtures hold no embedder, so it is the same data.
  useChatModels: (modality: 'text' | 'audio') => ({
    data: modality === 'text' ? stores.queries.textModels : stores.queries.audioModels,
  }),
}));
vi.mock('@/lib/queries/providers', () => ({
  useProviders: () => ({
    data: stores.queries.providers,
    isLoading: stores.queries.providersLoading,
  }),
}));
vi.mock('./TextTemplateSaveDialog', () => ({
  TextTemplateSaveDialog: ({ open }: { open: boolean }) => (open ? <div>SAVE_DIALOG_STUB</div> : null),
}));

function provider(overrides: Partial<ProviderDescriptor> = {}): ProviderDescriptor {
  return {
    id: 'ollama',
    kind: 'local',
    name: 'Ollama',
    supportedModalities: ['text'],
    connected: true,
    endpoint: 'http://localhost:11434',
    ...overrides,
  };
}

function textModel(overrides: Partial<TextModel> = {}): TextModel {
  return {
    id: 'gemma3',
    name: 'Gemma 3',
    modality: 'text',
    status: 'unloaded',
    runtime: 'ollama',
    ...overrides,
  };
}

function audioModel(overrides: Partial<AudioModel> = {}): AudioModel {
  return {
    id: 'whisper',
    name: 'Whisper',
    modality: 'audio',
    status: 'unloaded',
    runtime: 'qwen3-asr',
    type: 'stt',
    ...overrides,
  };
}

/** Finds a `<select>` by one of its option labels (the Field labels are not wired up). */
function selectWithOption(optionText: string): HTMLSelectElement {
  const found = screen
    .getAllByRole('combobox')
    .find((select) => Array.from((select as HTMLSelectElement).options).some((o) => o.textContent === optionText));
  if (!found) throw new Error(`No select with option "${optionText}"`);
  return found as HTMLSelectElement;
}

function seedInput(): HTMLInputElement {
  return screen.getByPlaceholderText('Random') as HTMLInputElement;
}

/** The control inside the `Field` with the given label text. */
function fieldControl(labelText: string): HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement {
  const field = screen.getByText(labelText).parentElement;
  const control = field?.querySelector('input, select, textarea');
  if (!control) throw new Error(`No control inside field "${labelText}"`);
  return control as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
}

/** The memory switch is an unlabelled button sitting next to its caption. */
function memoryToggle(): HTMLButtonElement {
  const button = screen.getByText('Enable Memory').nextElementSibling;
  if (!button) throw new Error('No memory toggle found');
  return button as HTMLButtonElement;
}

describe('TextParamsPanel', () => {
  beforeEach(() => {
    stores.chat.parameters = {};
    stores.chat.systemPrompt = '';
    stores.chat.memory = { enabled: false, mode: 'window', windowSize: 10, summaryFrequency: 5 };
    stores.chat.sttModel = null;
    stores.chat.ttsModel = null;
    stores.chat.sessionSummaryFormat = 'none';
    stores.chat.templates = [];
    for (const fn of [
      stores.chat.setParameters,
      stores.chat.setSystemPrompt,
      stores.chat.setMemory,
      stores.chat.setSttModel,
      stores.chat.setTtsModel,
      stores.chat.setSessionSummaryFormat,
      stores.chat.applyTemplate,
      stores.models.setSelectedModel,
      stores.models.setSelectedProvider,
      stores.models.fetchCloudModels,
    ]) {
      fn.mockReset();
    }

    stores.models.selectedModel = { text: null };
    stores.models.selectedProvider = { text: null };
    stores.models.cloudModels = {};
    stores.models.cloudModelsDegraded = {};
    stores.models.cloudModelsLoading = null;
    stores.queries.audioModels = [];
    stores.queries.textModels = [];
    stores.queries.providers = [];
    stores.queries.providersLoading = false;
  });

  it('renders the Parameters heading', () => {
    render(<TextParamsPanel />);

    expect(screen.getByText('Parameters')).toBeTruthy();
  });

  it('defaults the provider to the runtime that owns the selected model', () => {
    stores.models.selectedModel = { text: 'gemma3' };
    stores.queries.textModels = [textModel({ id: 'gemma3', runtime: 'unsloth' })];
    stores.queries.providers = [
      provider({ id: 'ollama' }),
      provider({ id: 'unsloth', name: 'Unsloth', connected: false }),
    ];
    render(<TextParamsPanel />);

    expect(stores.models.setSelectedProvider).toHaveBeenCalledWith('text', 'unsloth');
  });

  it('falls back to a connected local provider that advertises models', () => {
    stores.queries.providers = [
      provider({ id: 'llama-cpp', name: 'llama.cpp', connected: false, modelCount: 3 }),
      provider({ id: 'ollama', connected: true, modelCount: 2 }),
    ];
    render(<TextParamsPanel />);

    expect(stores.models.setSelectedProvider).toHaveBeenCalledWith('text', 'ollama');
  });

  it('falls back to any local provider when none is connected', () => {
    stores.queries.providers = [provider({ id: 'llama-cpp', name: 'llama.cpp', connected: false })];
    render(<TextParamsPanel />);

    expect(stores.models.setSelectedProvider).toHaveBeenCalledWith('text', 'llama-cpp');
  });

  it('leaves an existing provider selection alone', () => {
    stores.models.selectedProvider = { text: 'ollama' };
    stores.queries.providers = [provider()];
    render(<TextParamsPanel />);

    expect(stores.models.setSelectedProvider).not.toHaveBeenCalled();
  });

  it('does nothing when the provider directory is empty', () => {
    render(<TextParamsPanel />);

    expect(stores.models.setSelectedProvider).not.toHaveBeenCalled();
  });

  it('shows the context length control for local providers and writes it to the parameters', () => {
    stores.models.selectedProvider = { text: 'ollama' };
    stores.models.selectedModel = { text: 'gemma3' };
    stores.queries.providers = [provider()];
    stores.queries.textModels = [textModel()];
    render(<TextParamsPanel />);

    const slider = screen.getByRole('slider', { name: 'Context length' });
    expect(slider).toBeTruthy();
    fireEvent.change(slider, { target: { value: '16384' } });

    expect(stores.chat.setParameters).toHaveBeenCalledWith({ contextLength: 16384 });
  });

  it('hides the context length control for cloud providers', () => {
    stores.models.selectedProvider = { text: 'openai' };
    stores.queries.providers = [provider({ id: 'openai', kind: 'cloud', name: 'OpenAI' })];
    render(<TextParamsPanel />);

    expect(screen.queryByRole('slider', { name: 'Context length' })).toBeNull();
  });

  it('loads the cloud catalog when a cloud provider is selected', () => {
    stores.models.selectedProvider = { text: 'openai' };
    stores.queries.providers = [provider({ id: 'openai', kind: 'cloud', name: 'OpenAI' })];
    render(<TextParamsPanel />);

    expect(stores.models.fetchCloudModels).toHaveBeenCalledWith('openai', 'text');
  });

  it('does not reload a cloud catalog that is already cached', () => {
    stores.models.selectedProvider = { text: 'openai' };
    stores.queries.providers = [provider({ id: 'openai', kind: 'cloud', name: 'OpenAI' })];
    stores.models.cloudModels = { openai: [{ id: 'gpt-4o', name: 'GPT-4o' }] };
    render(<TextParamsPanel />);

    expect(stores.models.fetchCloudModels).not.toHaveBeenCalled();
  });

  it('shows the connection badge and endpoint for a connected provider', () => {
    stores.models.selectedProvider = { text: 'ollama' };
    stores.queries.providers = [provider()];
    render(<TextParamsPanel />);

    expect(screen.getByText('Connected')).toBeTruthy();
    expect(screen.getByText('http://localhost:11434')).toBeTruthy();
  });

  it('flags a disconnected local provider as offline', () => {
    stores.models.selectedProvider = { text: 'ollama' };
    stores.queries.providers = [provider({ connected: false })];
    render(<TextParamsPanel />);

    expect(screen.getByText('Offline')).toBeTruthy();
  });

  it('flags a cloud provider without a key and points at Integrations', () => {
    stores.models.selectedProvider = { text: 'openai' };
    stores.queries.providers = [provider({ id: 'openai', kind: 'cloud', name: 'OpenAI', connected: false })];
    render(<TextParamsPanel />);

    expect(screen.getByText('No API key')).toBeTruthy();
    expect(screen.getByText('Add or rotate keys in Integrations → Cloud Providers.')).toBeTruthy();
  });

  it('groups local and cloud providers separately', () => {
    stores.queries.providers = [
      provider({ id: 'ollama', connected: true, modelCount: 4 }),
      provider({ id: 'llama-cpp', name: 'llama.cpp', connected: false }),
      provider({ id: 'openai', kind: 'cloud', name: 'OpenAI', connected: true }),
    ];
    render(<TextParamsPanel />);

    expect(screen.getByRole('group', { name: 'Local runtimes' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Cloud providers' })).toBeTruthy();
    expect(screen.getByText('Ollama (4)')).toBeTruthy();
    expect(screen.getByText('llama.cpp — offline')).toBeTruthy();
  });

  it('resets the model and preselects a loaded local model on provider change', () => {
    stores.queries.providers = [provider(), provider({ id: 'llama-cpp', name: 'llama.cpp' })];
    stores.queries.textModels = [
      textModel({ id: 'first', name: 'First', runtime: 'llama-cpp' }),
      textModel({ id: 'loaded', name: 'Loaded', runtime: 'llama-cpp', status: 'loaded' }),
    ];
    render(<TextParamsPanel />);

    fireEvent.change(selectWithOption('Select a provider…'), { target: { value: 'llama-cpp' } });

    expect(stores.models.setSelectedProvider).toHaveBeenCalledWith('text', 'llama-cpp');
    expect(stores.models.setSelectedModel).toHaveBeenCalledWith('text', null);
    expect(stores.models.setSelectedModel).toHaveBeenCalledWith('text', 'loaded');
  });

  it('falls back to the first local model when none is loaded', () => {
    stores.queries.providers = [provider({ id: 'llama-cpp', name: 'llama.cpp' })];
    stores.queries.textModels = [textModel({ id: 'first', name: 'First', runtime: 'llama-cpp' })];
    render(<TextParamsPanel />);

    fireEvent.change(selectWithOption('Select a provider…'), { target: { value: 'llama-cpp' } });

    expect(stores.models.setSelectedModel).toHaveBeenCalledWith('text', 'first');
  });

  it('fetches the cloud catalog when the provider changes to a cloud one', () => {
    stores.queries.providers = [provider(), provider({ id: 'openai', kind: 'cloud', name: 'OpenAI' })];
    render(<TextParamsPanel />);

    fireEvent.change(selectWithOption('Select a provider…'), { target: { value: 'openai' } });

    expect(stores.models.fetchCloudModels).toHaveBeenCalledWith('openai', 'text');
    expect(stores.models.setSelectedModel).toHaveBeenCalledWith('text', null);
  });

  it('clears the provider and model when the selection is emptied', () => {
    stores.models.selectedProvider = { text: 'ollama' };
    stores.queries.providers = [provider()];
    render(<TextParamsPanel />);

    fireEvent.change(selectWithOption('Select a provider…'), { target: { value: '' } });

    expect(stores.models.setSelectedProvider).toHaveBeenCalledWith('text', null);
    expect(stores.models.setSelectedModel).toHaveBeenCalledWith('text', null);
    expect(stores.models.fetchCloudModels).not.toHaveBeenCalled();
  });

  it('offers a free-text model field and the catalog for a cloud provider', () => {
    stores.models.selectedProvider = { text: 'openai' };
    stores.queries.providers = [provider({ id: 'openai', kind: 'cloud', name: 'OpenAI' })];
    stores.models.cloudModels = {
      openai: [
        { id: 'gpt-4o', name: 'GPT-4o' },
        { id: 'gpt-4o-mini', name: 'GPT-4o mini' },
      ],
    };
    render(<TextParamsPanel />);

    expect(screen.getByPlaceholderText('e.g. gpt-4o, claude-3-5-sonnet-20241022')).toBeTruthy();
    expect(screen.getByText('2 models available')).toBeTruthy();
    expect(screen.getByRole('button', { name: '↻' })).toBeTruthy();
  });

  it('writes the typed cloud model id', () => {
    stores.models.selectedProvider = { text: 'openai' };
    stores.queries.providers = [provider({ id: 'openai', kind: 'cloud', name: 'OpenAI' })];
    render(<TextParamsPanel />);

    fireEvent.change(screen.getByPlaceholderText('e.g. gpt-4o, claude-3-5-sonnet-20241022'), {
      target: { value: 'gpt-4o' },
    });

    expect(stores.models.setSelectedModel).toHaveBeenCalledWith('text', 'gpt-4o');
  });

  it('refreshes the cloud catalog from the button', () => {
    stores.models.selectedProvider = { text: 'openai' };
    stores.queries.providers = [provider({ id: 'openai', kind: 'cloud', name: 'OpenAI' })];
    stores.models.cloudModels = { openai: [{ id: 'gpt-4o', name: 'GPT-4o' }] };
    render(<TextParamsPanel />);

    fireEvent.click(screen.getByRole('button', { name: '↻' }));

    expect(stores.models.fetchCloudModels).toHaveBeenCalledWith('openai', 'text');
  });

  it('disables the refresh button and shows progress while loading', () => {
    stores.models.selectedProvider = { text: 'openai' };
    stores.queries.providers = [provider({ id: 'openai', kind: 'cloud', name: 'OpenAI' })];
    stores.models.cloudModels = { openai: [{ id: 'gpt-4o', name: 'GPT-4o' }] };
    stores.models.cloudModelsLoading = 'openai';
    render(<TextParamsPanel />);

    const refresh = screen.getByRole('button', { name: '…' }) as HTMLButtonElement;
    expect(refresh.disabled).toBe(true);
  });

  it('notes when the cloud catalog is a degraded offline list', () => {
    stores.models.selectedProvider = { text: 'openai' };
    stores.queries.providers = [provider({ id: 'openai', kind: 'cloud', name: 'OpenAI' })];
    stores.models.cloudModels = { openai: [{ id: 'gpt-4o', name: 'GPT-4o' }] };
    stores.models.cloudModelsDegraded = { openai: true };
    render(<TextParamsPanel />);

    expect(screen.getByText(/offline list — type a model id to be exact/)).toBeTruthy();
  });

  it('tells the user to type an id when there is no cloud catalog', () => {
    stores.models.selectedProvider = { text: 'openai' };
    stores.queries.providers = [provider({ id: 'openai', kind: 'cloud', name: 'OpenAI' })];
    render(<TextParamsPanel />);

    expect(screen.getByText(/No catalog available — type the provider/)).toBeTruthy();
  });

  it('disables the local model list until a provider is chosen', () => {
    render(<TextParamsPanel />);

    const modelSelect = selectWithOption('Choose a provider first');
    expect(modelSelect.disabled).toBe(true);
  });

  it('lists the local models for the selected provider, marking the loaded one', () => {
    stores.models.selectedProvider = { text: 'ollama' };
    stores.queries.providers = [provider()];
    stores.queries.textModels = [
      textModel({ id: 'gemma3', name: 'Gemma 3', status: 'loaded' }),
      textModel({ id: 'llama3', name: 'Llama 3' }),
      textModel({ id: 'elsewhere', name: 'Elsewhere', runtime: 'llama-cpp' }),
    ];
    render(<TextParamsPanel />);

    const options = Array.from(selectWithOption('Select a model…').options).map((o) => o.textContent);

    expect(options).toContain('Gemma 3 (loaded)');
    expect(options).toContain('Llama 3');
    expect(options).not.toContain('Elsewhere');
  });

  it('keeps the provider in step with the model runtime when a model is picked', () => {
    stores.models.selectedProvider = { text: 'ollama' };
    stores.queries.providers = [provider()];
    stores.queries.textModels = [textModel({ id: 'gemma3', name: 'Gemma 3' })];
    render(<TextParamsPanel />);

    fireEvent.change(selectWithOption('Select a model…'), { target: { value: 'gemma3' } });

    expect(stores.models.setSelectedModel).toHaveBeenCalledWith('text', 'gemma3');
    expect(stores.models.setSelectedProvider).toHaveBeenCalledWith('text', 'ollama');
  });

  it('points at the catalog when the provider has no models', () => {
    stores.models.selectedProvider = { text: 'ollama' };
    stores.queries.providers = [provider()];
    render(<TextParamsPanel />);

    expect(screen.getByText(/No models for this provider yet/)).toBeTruthy();
  });

  it('shows the portable subset when no provider is selected', () => {
    render(<TextParamsPanel />);

    expect(screen.getByText('Temperature: 0.7')).toBeTruthy();
    expect(screen.getByText('Top P: 0.90')).toBeTruthy();
    expect(screen.getByText('Max Tokens')).toBeTruthy();
    expect(screen.queryByText(/Top K/)).toBeNull();
    expect(screen.queryByText(/Min P/)).toBeNull();
    expect(screen.queryByText('Seed')).toBeNull();
  });

  it('adds the min-p extension and seed for unsloth', () => {
    stores.models.selectedProvider = { text: 'unsloth' };
    stores.queries.providers = [provider({ id: 'unsloth', name: 'Unsloth' })];
    render(<TextParamsPanel />);

    expect(screen.getByText('Top K: 40')).toBeTruthy();
    expect(screen.getByText('Min P: 0.05')).toBeTruthy();
    expect(screen.getByText('Repeat Penalty: 1.10')).toBeTruthy();
    expect(screen.getByText('Seed')).toBeTruthy();
  });

  it('shows top-k and seed but not min-p for the llama.cpp dialect', () => {
    stores.models.selectedProvider = { text: 'ollama' };
    stores.queries.providers = [provider()];
    render(<TextParamsPanel />);

    expect(screen.getByText('Top K: 40')).toBeTruthy();
    expect(screen.getByText('Seed')).toBeTruthy();
    expect(screen.queryByText(/Min P/)).toBeNull();
  });

  it('shows the stored value instead of the fallback', () => {
    stores.chat.parameters = { temperature: 1.5 };
    render(<TextParamsPanel />);

    expect(screen.getByText('Temperature: 1.5')).toBeTruthy();
  });

  it('writes a slider value through setParameters', () => {
    render(<TextParamsPanel />);

    fireEvent.change(fieldControl('Temperature: 0.7'), { target: { value: '1.5' } });

    expect(stores.chat.setParameters).toHaveBeenCalledWith({ temperature: 1.5 });
  });

  it('writes a number field through setParameters', () => {
    render(<TextParamsPanel />);

    fireEvent.change(fieldControl('Max Tokens'), { target: { value: '4096' } });

    expect(stores.chat.setParameters).toHaveBeenCalledWith({ maxTokens: 4096 });
  });

  it('clears a number field to undefined when emptied', () => {
    render(<TextParamsPanel />);

    fireEvent.change(fieldControl('Max Tokens'), { target: { value: '' } });

    // The key must be *present* and undefined, not dropped: the store merges
    // the patch, so an absent key would leave the old value in place.
    const patch = stores.chat.setParameters.mock.calls[0]![0] as Record<string, unknown>;
    expect('maxTokens' in patch).toBe(true);
    expect(patch.maxTokens).toBeUndefined();
  });

  it('fills the seed with a random integer', () => {
    stores.models.selectedProvider = { text: 'unsloth' };
    stores.queries.providers = [provider({ id: 'unsloth', name: 'Unsloth' })];
    render(<TextParamsPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Random' }));

    const patch = stores.chat.setParameters.mock.calls[0]![0] as { seed: number };
    expect(Number.isInteger(patch.seed)).toBe(true);
    expect(patch.seed).toBeGreaterThanOrEqual(0);
    expect(patch.seed).toBeLessThan(2147483647);
  });

  it('leaves the seed input blank when it is unset', () => {
    stores.models.selectedProvider = { text: 'unsloth' };
    stores.queries.providers = [provider({ id: 'unsloth', name: 'Unsloth' })];
    render(<TextParamsPanel />);

    expect(seedInput().value).toBe('');
    expect(screen.getByText('Blank = random')).toBeTruthy();
  });

  it('writes the system prompt', () => {
    render(<TextParamsPanel />);

    fireEvent.change(fieldControl('System Prompt'), { target: { value: 'be terse' } });

    expect(stores.chat.setSystemPrompt).toHaveBeenCalledWith('be terse');
  });

  it('lists only the STT models and writes the selection', () => {
    stores.queries.audioModels = [
      audioModel({ id: 'whisper', name: 'Whisper', type: 'stt' }),
      audioModel({ id: 'piper', name: 'Piper', type: 'tts', runtime: 'qwen3-tts' }),
    ];
    render(<TextParamsPanel />);

    const stt = fieldControl('STT Model (Voice Input)') as HTMLSelectElement;
    const names = Array.from(stt.options).map((o) => o.textContent ?? '');
    expect(names.some((n) => n.startsWith('Whisper'))).toBe(true);
    expect(names.some((n) => n.startsWith('Piper'))).toBe(false);

    fireEvent.change(stt, { target: { value: 'whisper' } });
    expect(stores.chat.setSttModel).toHaveBeenCalledWith('whisper');
  });

  it('lists only the TTS models and clears back to the default', () => {
    stores.chat.ttsModel = 'piper';
    stores.queries.audioModels = [
      audioModel({ id: 'whisper', name: 'Whisper', type: 'stt' }),
      audioModel({ id: 'piper', name: 'Piper', type: 'tts', runtime: 'qwen3-tts' }),
    ];
    render(<TextParamsPanel />);

    const tts = fieldControl('TTS Model (Voice Output)') as HTMLSelectElement;
    expect(tts.value).toBe('piper');

    fireEvent.change(tts, { target: { value: '' } });
    expect(stores.chat.setTtsModel).toHaveBeenCalledWith(null);
  });

  it('writes the session summary format', () => {
    render(<TextParamsPanel />);

    fireEvent.change(fieldControl('Session Summary'), { target: { value: 'concise' } });

    expect(stores.chat.setSessionSummaryFormat).toHaveBeenCalledWith('concise');
  });

  it('toggles memory on and off', () => {
    const { unmount } = render(<TextParamsPanel />);
    fireEvent.click(memoryToggle());
    expect(stores.chat.setMemory).toHaveBeenCalledWith({ enabled: true });
    unmount();

    stores.chat.memory = { enabled: true, mode: 'window', windowSize: 10, summaryFrequency: 5 };
    render(<TextParamsPanel />);
    fireEvent.click(memoryToggle());
    expect(stores.chat.setMemory).toHaveBeenCalledWith({ enabled: false });
  });

  it('hides the memory settings until memory is enabled', () => {
    render(<TextParamsPanel />);

    expect(screen.queryByText('Memory Mode')).toBeNull();
    expect(screen.queryByText('Window Size')).toBeNull();
  });

  it('writes the memory mode and window size', () => {
    stores.chat.memory = { enabled: true, mode: 'window', windowSize: 10, summaryFrequency: 5 };
    render(<TextParamsPanel />);

    fireEvent.change(fieldControl('Memory Mode'), { target: { value: 'summary' } });
    expect(stores.chat.setMemory).toHaveBeenCalledWith({ mode: 'summary' });

    fireEvent.change(fieldControl('Window Size'), { target: { value: '50' } });
    expect(stores.chat.setMemory).toHaveBeenCalledWith({ windowSize: 50 });
  });

  it('hides the summary frequency in plain window mode', () => {
    stores.chat.memory = { enabled: true, mode: 'window', windowSize: 10, summaryFrequency: 5 };
    render(<TextParamsPanel />);

    expect(screen.queryByText('Summary Frequency')).toBeNull();
    expect(screen.getByText('Only the last 10 messages are included in context.')).toBeTruthy();
  });

  it('writes the summary frequency for the summary modes', () => {
    stores.chat.memory = { enabled: true, mode: 'summary', windowSize: 10, summaryFrequency: 20 };
    render(<TextParamsPanel />);

    expect(screen.getByText('Every 20')).toBeTruthy();
    expect(screen.getByText('Messages are periodically summarized and injected into the system prompt.')).toBeTruthy();

    fireEvent.change(fieldControl('Summary Frequency'), { target: { value: '40' } });
    expect(stores.chat.setMemory).toHaveBeenCalledWith({ summaryFrequency: 40 });
  });

  it('explains the hybrid memory mode', () => {
    stores.chat.memory = { enabled: true, mode: 'hybrid', windowSize: 30, summaryFrequency: 5 };
    render(<TextParamsPanel />);

    expect(screen.getByText('Both a summary and the last 30 messages are used.')).toBeTruthy();
  });

  it('disables the template picker until a template is saved', () => {
    render(<TextParamsPanel />);

    const templates = fieldControl('Templates') as HTMLSelectElement;
    expect(templates.disabled).toBe(true);
    expect(Array.from(templates.options).map((o) => o.textContent)).toContain('No saved templates');
  });

  it('applies the chosen template and resets the picker', () => {
    stores.chat.templates = [{ id: 't1', name: 'Coding' }];
    render(<TextParamsPanel />);

    const templates = fieldControl('Templates') as HTMLSelectElement;
    fireEvent.change(templates, { target: { value: 't1' } });

    expect(stores.chat.applyTemplate).toHaveBeenCalledWith({ id: 't1', name: 'Coding' });
    expect(templates.value).toBe('');
  });

  it('opens the save-template dialog', () => {
    render(<TextParamsPanel />);

    expect(screen.queryByText('SAVE_DIALOG_STUB')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Save Template' }));

    expect(screen.getByText('SAVE_DIALOG_STUB')).toBeTruthy();
  });

  it('has no accessibility violations', async () => {
    render(<TextParamsPanel />);

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
