import { describe, expect, it, vi } from 'vitest';
import type { RuntimeAdapter } from './base.js';
import { AdapterRegistry, createAdapterRegistry } from './index.js';

/**
 * Tests for the adapter registry.
 *
 * It was at 29%: the happy path is exercised everywhere (every route resolves models
 * through it), and what nothing exercised was the **tolerance** — a single adapter that
 * cannot list its models or answer a status probe must not take resolution or the
 * status read down with it.
 */

/** A minimal adapter whose `getModels`/`getStatus` behaviour is decided per test. */
function adapter(overrides: Partial<Record<string, unknown>> = {}): RuntimeAdapter {
  const type = (overrides.type as string) ?? 'ollama';
  const endpoint = (overrides.endpoint as string) ?? 'http://localhost:11434';
  return {
    type,
    endpoint,
    isConnected: () => true,
    getSupportedModalities: () => ['text'],
    getModels: async () => [],
    connect: async () => true,
    // Echoes the adapter's own type/endpoint, so a test that re-types the fixture does not
    // get a status claiming to be Ollama.
    getStatus: async () => ({ type, connected: true, endpoint, models: [] }),
    ...overrides,
  } as unknown as RuntimeAdapter;
}

describe('AdapterRegistry registration', () => {
  it('registers by type, replaces on re-register and lists what it holds', () => {
    const registry = new AdapterRegistry();
    const first = adapter();
    const second = adapter({ endpoint: 'http://other' });

    registry.register(first);
    expect(registry.get('ollama')).toBe(first);
    expect(registry.getAll()).toEqual([first]);

    // Keyed by type: a second Ollama replaces the first rather than joining it.
    registry.register(second);
    expect(registry.get('ollama')).toBe(second);
    expect(registry.getAll()).toEqual([second]);
  });

  it('returns undefined for a runtime that is not registered', () => {
    expect(new AdapterRegistry().get('comfyui')).toBeUndefined();
  });
});

describe('AdapterRegistry.findModel', () => {
  it('resolves inside the named runtime', async () => {
    const registry = new AdapterRegistry();
    const model = { id: 'm1', modality: 'text' };
    registry.register(adapter({ getModels: async () => [model] }));

    expect(await registry.findModel('m1', 'ollama')).toEqual({ adapter: registry.get('ollama'), model });
  });

  it('reports nothing when the named runtime is not registered', async () => {
    expect(await new AdapterRegistry().findModel('m1', 'ollama')).toBeUndefined();
  });

  it('reports nothing when the named runtime does not own the model', async () => {
    const registry = new AdapterRegistry();
    registry.register(adapter({ getModels: async () => [{ id: 'other', modality: 'text' }] }));

    expect(await registry.findModel('m1', 'ollama')).toBeUndefined();
  });

  it('scans every adapter when no runtime was named', async () => {
    const registry = new AdapterRegistry();
    const model = { id: 'm1', modality: 'text' };
    registry.register(adapter({ getModels: async () => [{ id: 'nope', modality: 'text' }] }));
    registry.register(adapter({ type: 'comfyui', getModels: async () => [model] }));

    expect((await registry.findModel('m1'))?.model).toEqual(model);
  });

  it('skips an adapter that cannot list its models and still resolves a later one', async () => {
    // One broken runtime must not hide a model another runtime owns.
    const registry = new AdapterRegistry();
    registry.register(
      adapter({
        getModels: async () => {
          throw new Error('runtime offline');
        },
      }),
    );
    registry.register(adapter({ type: 'comfyui', getModels: async () => [{ id: 'm1', modality: 'image' }] }));

    expect((await registry.findModel('m1'))?.adapter.type).toBe('comfyui');
  });

  it('reports nothing when no adapter owns the model', async () => {
    const registry = new AdapterRegistry();
    registry.register(adapter({ getModels: async () => [{ id: 'other', modality: 'text' }] }));

    expect(await registry.findModel('absent')).toBeUndefined();
  });

  it('selects the requested modality when one file is listed under two of them', async () => {
    // The reported 3D bug: ComfyUI lists hunyuan_3d_v2.1.safetensors as both an
    // image checkpoint and an image-only 3D checkpoint. Without the modality the
    // first row wins and the 3D request is rejected.
    const registry = new AdapterRegistry();
    const image = { id: 'hunyuan_3d_v2.1.safetensors', modality: 'image' };
    const threeD = { id: 'hunyuan_3d_v2.1.safetensors', modality: '3d' };
    registry.register(
      adapter({
        type: 'comfyui',
        getSupportedModalities: () => ['image', '3d'],
        getModels: async () => [image, threeD],
      }),
    );

    expect((await registry.findModel('hunyuan_3d_v2.1.safetensors', 'comfyui', '3d'))?.model).toBe(threeD);
    expect((await registry.findModel('hunyuan_3d_v2.1.safetensors', 'comfyui', 'image'))?.model).toBe(image);
  });
});

describe('AdapterRegistry.ensureConnected', () => {
  it('does nothing when the adapter is already connected', async () => {
    const connect = vi.fn(async () => true);
    const registry = new AdapterRegistry();

    expect(await registry.ensureConnected(adapter({ isConnected: () => true, connect }))).toBe(true);
    expect(connect).not.toHaveBeenCalled();
  });

  it('connects a disconnected adapter', async () => {
    const registry = new AdapterRegistry();

    expect(await registry.ensureConnected(adapter({ isConnected: () => false }))).toBe(true);
  });

  it('reports false instead of throwing when connecting fails', async () => {
    const registry = new AdapterRegistry();
    const failing = adapter({
      isConnected: () => false,
      connect: async () => {
        throw new Error('ECONNREFUSED');
      },
    });

    expect(await registry.ensureConnected(failing)).toBe(false);
  });
});

describe('AdapterRegistry status reads', () => {
  it('connects every adapter and collects their statuses', async () => {
    const registry = new AdapterRegistry();
    registry.register(adapter());
    registry.register(adapter({ type: 'comfyui' }));

    expect((await registry.connectAll()).map((status) => status.type)).toEqual(['ollama', 'comfyui']);
  });

  it('reports a failing adapter as offline without losing the others', async () => {
    // The registry is what `/api/runtimes` reads, so one unreachable runtime must show as
    // offline rather than failing the whole list.
    const registry = new AdapterRegistry();
    registry.register(
      adapter({
        connect: async () => {
          throw new Error('ECONNREFUSED');
        },
      }),
    );
    registry.register(adapter({ type: 'comfyui' }));

    const statuses = await registry.connectAll();

    expect(statuses[0]).toMatchObject({ type: 'ollama', connected: false, models: [] });
    expect(statuses[1]).toMatchObject({ type: 'comfyui', connected: true });
  });

  it('reports a failing status probe as offline without losing the others', async () => {
    const registry = new AdapterRegistry();
    registry.register(
      adapter({
        getStatus: async () => {
          throw new Error('probe failed');
        },
      }),
    );
    registry.register(adapter({ type: 'comfyui' }));

    const statuses = await registry.getStatuses();

    expect(statuses[0]).toMatchObject({ type: 'ollama', connected: false, endpoint: 'http://localhost:11434' });
    expect(statuses[1]).toMatchObject({ type: 'comfyui', connected: true });
  });
});

describe('createAdapterRegistry', () => {
  it('registers every runtime, with the endpoints it was given', () => {
    const registry = createAdapterRegistry({
      ollamaEndpoint: 'http://ollama.test',
      comfyuiEndpoint: 'http://comfy.test',
      unslothEndpoint: 'http://unsloth.test',
      qwen3AudioEndpoint: 'http://qwen.test',
      openaiCompatibleEndpoint: 'http://lmstudio.test',
    });

    expect(
      registry
        .getAll()
        .map((entry) => entry.type)
        .sort(),
    ).toEqual([
      'comfyui',
      'llama-cpp',
      'ollama',
      'openai-compatible',
      'qwen3-asr',
      'qwen3-tts',
      'transformers',
      'unsloth',
    ]);
    expect(registry.get('ollama')?.endpoint).toBe('http://ollama.test');
    expect(registry.get('comfyui')?.endpoint).toBe('http://comfy.test');
    expect(registry.get('openai-compatible')?.endpoint).toBe('http://lmstudio.test');
  });

  it('registers the built-ins first, so a downloaded model wins over an external one', () => {
    // The ordering is load-bearing: `findModel` without a runtime takes the first match, so
    // a GGUF or ONNX model the user downloaded must resolve before Ollama or Unsloth.
    const registry = createAdapterRegistry({});

    expect(
      registry
        .getAll()
        .slice(0, 2)
        .map((entry) => entry.type),
    ).toEqual(['llama-cpp', 'transformers']);
  });
});
