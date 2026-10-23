import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_RUNTIME_ENDPOINTS } from '@lofiaistudio/shared';
import { applyRuntimeEndpoints, endpointForRuntime, endpointForService, resolveRuntimeEndpoints } from './endpoints.js';

/**
 * Where a runtime endpoint comes from.
 *
 * This module exists because the stored endpoints used to be read by **nothing**: the
 * adapter registry was built from environment variables alone, so an endpoint edited in
 * Settings was a stored intention. What is pinned here is the precedence (env → stored →
 * default) and the fact that one rule now feeds both the adapters and the supervisor.
 */

describe('resolveRuntimeEndpoints', () => {
  it('prefers the environment, then the stored record, then the shared default', () => {
    const stored = { ollama: 'http://stored:11434', comfyui: 'http://stored:8188' };

    expect(resolveRuntimeEndpoints({ ollama: 'http://env:11434' }, stored).ollama).toBe('http://env:11434');
    expect(resolveRuntimeEndpoints({}, stored).comfyui).toBe('http://stored:8188');
    expect(resolveRuntimeEndpoints({}, undefined).ollama).toBe(DEFAULT_RUNTIME_ENDPOINTS.ollama);
  });

  it('treats a blank value as unset rather than as an endpoint', () => {
    expect(resolveRuntimeEndpoints({ ollama: '   ' }, { ollama: '' }).ollama).toBe(DEFAULT_RUNTIME_ENDPOINTS.ollama);
  });

  it('trims what it stores', () => {
    expect(resolveRuntimeEndpoints({}, { comfyui: '  http://box:8188  ' }).comfyui).toBe('http://box:8188');
  });

  it('leaves an absent secret absent rather than empty', () => {
    // A keyless install is not an install with an empty key.
    expect(resolveRuntimeEndpoints({}, undefined)).not.toHaveProperty('unslothApiKey');
    expect(resolveRuntimeEndpoints({}, { unslothApiKey: 'sk-unsloth-1' }).unslothApiKey).toBe('sk-unsloth-1');
  });
});

describe('endpointForService / endpointForRuntime', () => {
  it('resolves the qwen3 pair to one endpoint, because they are one process', () => {
    const endpoints = resolveRuntimeEndpoints({}, { qwen3Audio: 'http://audio:8001' });

    expect(endpointForRuntime(endpoints, 'qwen3-asr')).toBe('http://audio:8001');
    expect(endpointForRuntime(endpoints, 'qwen3-tts')).toBe('http://audio:8001');
    expect(endpointForService(endpoints, 'qwen3-audio')).toBe('http://audio:8001');
  });

  it('answers undefined for a runtime that has no endpoint', () => {
    const endpoints = resolveRuntimeEndpoints({}, undefined);

    expect(endpointForRuntime(endpoints, 'llama-cpp')).toBeUndefined();
    expect(endpointForService(endpoints, 'transformers')).toBeUndefined();
  });
});

describe('applyRuntimeEndpoints', () => {
  it('re-points the adapters whose URL changed, and leaves the rest alone', () => {
    const ollama = vi.fn();
    const comfyui = vi.fn();
    const registry = {
      getAll: () => [
        { type: 'ollama', endpoint: 'http://old:11434', setEndpoint: ollama },
        { type: 'comfyui', endpoint: 'http://localhost:8188', setEndpoint: comfyui },
      ],
    };

    applyRuntimeEndpoints(registry as never, resolveRuntimeEndpoints({}, { ollama: 'http://new:11434' }));

    expect(ollama).toHaveBeenCalledWith('http://new:11434');
    // comfyui resolved to its own default, which is what it already had.
    expect(comfyui).not.toHaveBeenCalled();
  });

  it('survives a registry double with neither getAll nor setEndpoint', () => {
    // The suites that build a minimal adapter double must keep working: this runs on the
    // status read, which every panel performs.
    expect(() => applyRuntimeEndpoints({} as never, resolveRuntimeEndpoints({}, undefined))).not.toThrow();
    expect(() =>
      applyRuntimeEndpoints({ getAll: () => [{ type: 'ollama', endpoint: 'x' }] } as never, {
        ollama: 'y',
      }),
    ).not.toThrow();
  });
});
