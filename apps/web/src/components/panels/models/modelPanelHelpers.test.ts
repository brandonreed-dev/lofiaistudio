import { describe, expect, it } from 'vitest';
import type { Model, ModelDownloadJob, RuntimeStatus } from '@lofiaistudio/shared';
import {
  canDeleteDownloadedFile,
  describeModel,
  downloadEtaSeconds,
  downloadProgress,
  filterModels,
  formatEta,
  isActiveDownload,
  isBuiltinRuntime,
  isStudioManagedModel,
  loadActionHint,
  loadActionKind,
  loadActionLabel,
  loadSemantics,
  modelAttachments,
  modelFamily,
  modelKey,
  modelQuantization,
  modelRoleLabel,
  modelSizeBytes,
  modelStats,
  modelStatusLabel,
  runtimeLabel,
  runtimeMemory,
  sortDownloads,
} from './modelPanelHelpers';
import type { ModelFilters } from './types';

/**
 * The panel's honesty rules, pinned.
 *
 * The load-semantics table is the important one: the endpoint answers `true` for
 * runtimes that only flip a flag in their own list, so the table is what stops the
 * UI from claiming a model was loaded when nothing happened.
 */

const EMPTY_FILTERS: ModelFilters = { search: '', modality: 'all', runtime: 'all', status: 'all' };

/** A llama.cpp GGUF, as the adapter reports it. */
function gguf(overrides: Partial<Model> = {}): Model {
  return {
    id: 'Qwen2.5-0.5B-Instruct-Q4_K_M.gguf',
    name: 'Qwen2.5-0.5B-Instruct-Q4_K_M',
    modality: 'text',
    status: 'unloaded',
    runtime: 'llama-cpp',
    metadata: { fileSize: 2_600_000_000, quantization: 'Q4_K_M', engine: 'node-llama-cpp' },
    source: 'huggingface',
    localPath: 'C:/models/text/model.gguf',
    ...overrides,
  } as Model;
}

/** An Ollama model, as the adapter reports it. */
function ollama(overrides: Partial<Model> = {}): Model {
  return {
    id: 'llama3.2:1b',
    name: 'llama3.2:1b',
    modality: 'text',
    status: 'unloaded',
    runtime: 'ollama',
    metadata: {
      size: 1_300_000_000,
      details: { family: 'llama', parameter_size: '1B', quantization_level: 'Q4_K_M' },
    },
    ...overrides,
  } as Model;
}

function job(overrides: Partial<ModelDownloadJob> = {}): ModelDownloadJob {
  return {
    id: 'job-1',
    source: 'huggingface',
    repoId: 'Qwen/Qwen2.5-0.5B',
    fileId: 'model.gguf',
    fileName: 'model.gguf',
    modality: 'text',
    targetRuntime: 'llama-cpp',
    bytesTotal: 1000,
    bytesDone: 250,
    speedBps: 50,
    status: 'downloading',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('runtime identity', () => {
  it('owns weights only for the built-in runtimes', () => {
    expect(isStudioManagedModel(gguf())).toBe(true);
    expect(isStudioManagedModel(ollama())).toBe(false);
    expect(isBuiltinRuntime('transformers')).toBe(true);
    expect(isBuiltinRuntime('comfyui')).toBe(false);
  });

  it('labels a runtime with the shared name, falling back to the id', () => {
    expect(runtimeLabel('llama-cpp')).toBe('Built-in (llama.cpp)');
    expect(runtimeLabel('ollama')).toBe('Ollama');
  });

  it('keys a model by runtime and id, because an id alone is not unique', () => {
    expect(modelKey(ollama())).toBe('ollama:llama3.2:1b');
  });
});

describe('metadata extraction', () => {
  it('reads llama.cpp file sizes and Ollama blob sizes', () => {
    expect(modelSizeBytes(gguf())).toBe(2_600_000_000);
    expect(modelSizeBytes(ollama())).toBe(1_300_000_000);
  });

  it('reports no size when the runtime reported none', () => {
    const transformers: Model = {
      id: 'whisper-base',
      name: 'whisper-base',
      modality: 'audio',
      status: 'unloaded',
      runtime: 'transformers',
    };
    expect(modelSizeBytes(transformers)).toBeUndefined();
    expect(modelSizeBytes(gguf({ metadata: { fileSize: 0 } }))).toBeUndefined();
  });

  it('reads the quantization from either adapter shape', () => {
    expect(modelQuantization(gguf())).toBe('Q4_K_M');
    expect(modelQuantization(ollama())).toBe('Q4_K_M');
    expect(modelQuantization(ollama({ metadata: { size: 1 } }))).toBeUndefined();
  });

  it('reads the family from Ollama details', () => {
    expect(modelFamily(ollama())).toBe('llama');
    expect(modelFamily(gguf())).toBeUndefined();
  });

  it('labels every status', () => {
    expect(modelStatusLabel('loading')).toBe('loading…');
    expect(modelStatusLabel('loaded')).toBe('loaded');
    expect(modelStatusLabel('unloaded')).toBe('unloaded');
    expect(modelStatusLabel('error')).toBe('error');
  });
});

describe('load semantics', () => {
  it('treats the built-in runtimes as real memory loads', () => {
    expect(loadSemantics(gguf())).toBe('memory');
    expect(
      loadSemantics({
        id: 'whisper-base',
        name: 'whisper-base',
        modality: 'audio',
        status: 'unloaded',
        runtime: 'transformers',
      }),
    ).toBe('memory');
  });

  it('only trusts Unsloth for image/video — its text path returns true without loading', () => {
    const image: Model = { id: 'flux', name: 'flux', modality: 'image', status: 'unloaded', runtime: 'unsloth' };
    const text: Model = { id: 'qwen', name: 'qwen', modality: 'text', status: 'unloaded', runtime: 'unsloth' };

    expect(loadSemantics(image)).toBe('memory');
    expect(loadSemantics(text)).toBe('bookkeeping');
  });

  it("calls Ollama's load what it is: a pull", () => {
    expect(loadSemantics(ollama())).toBe('pull');
  });

  it('never claims ComfyUI or the Qwen3 runtimes load into memory', () => {
    const comfy: Model = {
      id: 'sd15.safetensors',
      name: 'sd15',
      modality: 'image',
      status: 'unloaded',
      runtime: 'comfyui',
    };
    const asr: Model = {
      id: 'qwen3-asr',
      name: 'Qwen3 ASR',
      modality: 'audio',
      status: 'unloaded',
      runtime: 'qwen3-asr',
    };

    expect(loadSemantics(comfy)).toBe('bookkeeping');
    expect(loadSemantics(asr)).toBe('bookkeeping');
  });

  it('offers Load/Unload only where the runtime really does it', () => {
    expect(loadActionLabel(gguf())).toBe('Load into memory');
    expect(loadActionKind(gguf())).toBe('load');
    expect(loadActionLabel(gguf({ status: 'loaded' }))).toBe('Unload from memory');
    expect(loadActionKind(gguf({ status: 'loaded' }))).toBe('unload');
  });

  it("labels Ollama's load as a pull, and keeps the real unload", () => {
    expect(loadActionLabel(ollama())).toBe('Pull model');
    expect(loadActionKind(ollama())).toBe('load');
    expect(loadActionLabel(ollama({ status: 'loaded' }))).toBe('Unload from memory');
  });

  it('offers no action at all for a runtime that only flips a flag', () => {
    const comfy: Model = {
      id: 'sd15.safetensors',
      name: 'sd15',
      modality: 'image',
      status: 'unloaded',
      runtime: 'comfyui',
    };

    expect(loadActionLabel(comfy)).toBeNull();
    expect(loadActionKind(comfy)).toBeNull();
    expect(loadActionHint(comfy)).toContain('ComfyUI');
    expect(loadActionHint(comfy)).toContain('does not report a memory state');
  });

  it('explains each button in the runtime’s own terms', () => {
    expect(loadActionHint(gguf())).toContain('Loads the weights now');
    expect(loadActionHint(ollama())).toContain('pulling fetches the weights');
  });
});

describe('filters and stats', () => {
  const models = [gguf(), ollama(), ollama({ id: 'nomic-embed-text', name: 'nomic-embed-text', status: 'loaded' })];

  it('searches name, id and runtime', () => {
    expect(filterModels(models, { ...EMPTY_FILTERS, search: 'qwen2.5' })).toHaveLength(1);
    expect(filterModels(models, { ...EMPTY_FILTERS, search: 'llama3.2:1b' })).toHaveLength(1);
    expect(filterModels(models, { ...EMPTY_FILTERS, search: 'ollama' })).toHaveLength(2);
    expect(filterModels(models, { ...EMPTY_FILTERS, search: '  ' })).toHaveLength(3);
  });

  it('filters by modality, runtime and status together', () => {
    expect(filterModels(models, { ...EMPTY_FILTERS, runtime: 'ollama', status: 'loaded' })).toHaveLength(1);
    expect(filterModels(models, { ...EMPTY_FILTERS, modality: 'audio' })).toHaveLength(0);
    expect(filterModels(models, { ...EMPTY_FILTERS, runtime: 'llama-cpp', status: 'loaded' })).toHaveLength(0);
  });

  it('counts what the runtimes actually reported', () => {
    expect(modelStats(models)).toEqual({
      total: 3,
      loaded: 1,
      onDiskBytes: 2_600_000_000 + 1_300_000_000 * 2,
      sized: 3,
    });
  });

  it('does not treat an unreported size as zero', () => {
    const unknown: Model = {
      id: 'whisper-base',
      name: 'whisper-base',
      modality: 'audio',
      status: 'unloaded',
      runtime: 'transformers',
    };

    expect(modelStats([unknown, gguf()])).toMatchObject({ total: 2, onDiskBytes: 2_600_000_000, sized: 1 });
  });
});

describe('describeModel', () => {
  it('lists only the fields the model really carries', () => {
    const rows = describeModel(ollama());
    const labels = rows.map((row) => row.label);

    expect(labels).toEqual(['ID', 'Modality', 'Runtime', 'Status', 'Size', 'Quantization', 'Family']);
    expect(rows.find((row) => row.label === 'Runtime')?.value).toBe('Ollama');
    expect(rows.find((row) => row.label === 'Family')?.value).toBe('llama');
  });

  it('omits a quantization and a family it does not have, and shows — for an unknown size', () => {
    const bare: Model = {
      id: 'whisper-base',
      name: 'whisper-base',
      modality: 'audio',
      status: 'unloaded',
      runtime: 'transformers',
    };
    const rows = describeModel(bare);

    expect(rows.map((row) => row.label)).toEqual(['ID', 'Modality', 'Runtime', 'Status', 'Size']);
    expect(rows.find((row) => row.label === 'Size')?.value).toBe('—');
  });

  it('adds the Studio-managed extras when the model has them', () => {
    const rows = describeModel(gguf());

    expect(rows.find((row) => row.label === 'Source')?.value).toBe('huggingface');
    expect(rows.find((row) => row.label === 'On disk')?.value).toContain('model.gguf');
  });

  it('reports a context window only for a text model that has one', () => {
    const withContext = gguf({ contextLength: 32_768 } as Partial<Model>);

    expect(describeModel(withContext).find((row) => row.label === 'Context')?.value).toBe('32,768 tokens');
    expect(describeModel(ollama()).some((row) => row.label === 'Context')).toBe(false);
  });
});

describe('download derivations', () => {
  it('takes progress from the bytes when they are known', () => {
    expect(downloadProgress(job())).toBe(25);
    expect(downloadProgress(job({ bytesTotal: 0, progressPercent: 40 }))).toBe(40);
    expect(downloadProgress(job({ bytesTotal: 0, progressPercent: 120 }))).toBe(100);
  });

  it('estimates the remaining time from the real transfer rate', () => {
    // 750 bytes left at 50 B/s.
    expect(downloadEtaSeconds(job())).toBe(15);
    expect(downloadEtaSeconds(job({ status: 'paused' }))).toBeNull();
    expect(downloadEtaSeconds(job({ speedBps: 0 }))).toBeNull();
    expect(downloadEtaSeconds(job({ bytesDone: 1000 }))).toBeNull();
  });

  it('formats an ETA in the unit that reads best', () => {
    expect(formatEta(12)).toBe('12s left');
    expect(formatEta(300)).toBe('5m left');
    expect(formatEta(7200)).toBe('2h left');
  });

  it('groups active jobs first, newest first inside each group', () => {
    const jobs = [
      job({ id: 'done-old', status: 'completed', updatedAt: '2026-01-01T00:00:00.000Z' }),
      job({ id: 'done-new', status: 'completed', updatedAt: '2026-02-01T00:00:00.000Z' }),
      job({ id: 'paused', status: 'paused', updatedAt: '2026-01-15T00:00:00.000Z' }),
      job({ id: 'running', status: 'downloading', updatedAt: '2026-01-20T00:00:00.000Z' }),
    ];

    expect(sortDownloads(jobs).map((entry) => entry.id)).toEqual(['running', 'paused', 'done-new', 'done-old']);
    expect(isActiveDownload(job({ status: 'queued' }))).toBe(true);
    expect(isActiveDownload(job({ status: 'cancelled' }))).toBe(false);
  });

  it('only offers a file delete for weights Studio owns', () => {
    expect(canDeleteDownloadedFile(job({ status: 'completed' }))).toBe(true);
    expect(canDeleteDownloadedFile(job({ status: 'completed', source: 'ollama-registry' }))).toBe(false);
    expect(canDeleteDownloadedFile(job({ status: 'downloading' }))).toBe(false);
  });
});

describe('runtimeMemory', () => {
  const status = (overrides: Partial<RuntimeStatus>): RuntimeStatus =>
    ({ type: 'ollama', connected: true, endpoint: 'x', models: [], ...overrides }) as RuntimeStatus;

  it('reports the first runtime that advertises memory', () => {
    expect(runtimeMemory([status({}), status({ type: 'comfyui', vramUsage: 6_000, vramTotal: 24_000 })])).toEqual({
      runtime: 'comfyui',
      usedBytes: 6_000,
      totalBytes: 24_000,
    });
  });

  it('reports nothing when no runtime advertises it, rather than guessing', () => {
    expect(runtimeMemory([status({}), status({ type: 'comfyui', vramUsage: 6_000 })])).toBeNull();
    expect(runtimeMemory([])).toBeNull();
  });
});

/**
 * The role a runtime classified, and what it costs to ignore it.
 *
 * `llama-cpp` reads each GGUF's header, so the panel can finally say "this is an embedder" and "this one's
 * architecture is newer than the engine" instead of offering the same Load button to all of them.
 */
describe('model roles and attachments', () => {
  it('chips an embedder and leaves a chat model unlabelled', () => {
    expect(modelRoleLabel(gguf({ type: 'embedding' }))).toBe('embedding');
    expect(modelRoleLabel(gguf({ type: 'chat' }))).toBeUndefined();
    // A runtime that does not classify reports nothing, and the panel says nothing.
    expect(modelRoleLabel(gguf({}))).toBeUndefined();
  });

  it('lists the projector and draft head the runtime found beside the model', () => {
    const attachments = modelAttachments(
      gguf({ metadata: { mmprojFile: 'mmproj-gemma-4-E4B-it-BF16.gguf', draftFile: 'mtp-gemma-4-E4B-it-Q4_0.gguf' } }),
    );

    expect(attachments).toEqual([
      { label: 'vision/audio projector', file: 'mmproj-gemma-4-E4B-it-BF16.gguf' },
      { label: 'draft head', file: 'mtp-gemma-4-E4B-it-Q4_0.gguf' },
    ]);
    expect(modelAttachments(gguf({}))).toEqual([]);
  });

  it('offers no Load for an embedder, and says why', () => {
    const embedder = gguf({ type: 'embedding', status: 'unloaded' });

    expect(loadActionLabel(embedder)).toBeNull();
    expect(loadActionKind(embedder)).toBeNull();
    expect(loadActionHint(embedder)).toContain('vector index');
  });

  it('offers no Load for an architecture the engine rejected, and names the remedy', () => {
    // Learned from a real load attempt by `llama-cpp`, not guessed from the file name.
    const newer = gguf({ status: 'error', metadata: { unsupportedArchitecture: 'lfm3' } });

    expect(loadActionLabel(newer)).toBeNull();
    expect(loadActionKind(newer)).toBeNull();
    expect(loadActionHint(newer)).toContain('lfm3');
    expect(loadActionHint(newer)).toContain('Servers');
  });

  it('shows the role and the attachments as drawer rows', () => {
    const rows = describeModel(
      gguf({ type: 'embedding', metadata: { architecture: 'gemma-embedding2', mmprojFile: 'mmproj-x.gguf' } }),
    );

    expect(rows).toContainEqual({ label: 'Role', value: 'embedding' });
    expect(rows).toContainEqual({ label: 'vision/audio projector', value: 'mmproj-x.gguf' });
  });
});
