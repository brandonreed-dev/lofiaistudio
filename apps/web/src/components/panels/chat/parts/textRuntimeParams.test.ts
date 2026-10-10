import { describe, expect, it } from 'vitest';
import { textParamSchema } from './textRuntimeParams';
import type { ProviderDescriptor } from '@lofiaistudio/shared';

function localProvider(id: string): ProviderDescriptor {
  return {
    id: id as ProviderDescriptor['id'],
    kind: 'local',
    name: id,
    supportedModalities: ['text'],
    connected: true,
  };
}

function cloudProvider(id: string): ProviderDescriptor {
  return {
    id: id as ProviderDescriptor['id'],
    kind: 'cloud',
    name: id,
    supportedModalities: ['text'],
    connected: true,
  };
}

const keysFor = (provider: ProviderDescriptor | null): string[] => textParamSchema(provider).map((field) => field.key);

/**
 * The chat panel renders one set of controls per provider, so these pin which
 * runtimes expose the llama.cpp-style knobs and which are limited to the
 * OpenAI subset.
 */
describe('textParamSchema', () => {
  it('gives llama.cpp and Ollama the llama.cpp sampler set', () => {
    for (const id of ['llama-cpp', 'ollama']) {
      expect(keysFor(localProvider(id))).toEqual(['temperature', 'topP', 'topK', 'repeatPenalty', 'maxTokens', 'seed']);
    }
  });

  it('adds the min-p extension only for Unsloth', () => {
    expect(keysFor(localProvider('unsloth'))).toEqual([
      'temperature',
      'topP',
      'topK',
      'minP',
      'repeatPenalty',
      'maxTokens',
      'seed',
    ]);
    expect(keysFor(localProvider('llama-cpp'))).not.toContain('minP');
  });

  it('limits cloud providers to the OpenAI subset', () => {
    expect(keysFor(cloudProvider('openai'))).toEqual(['temperature', 'topP', 'maxTokens']);
  });

  it('falls back to the portable subset when no provider is selected', () => {
    expect(keysFor(null)).toEqual(['temperature', 'topP', 'maxTokens']);
  });

  it('gives sliders a range and number fields a fallback or placeholder', () => {
    for (const field of textParamSchema(localProvider('unsloth'))) {
      if (field.control === 'slider') {
        expect(typeof field.min).toBe('number');
        expect(typeof field.max).toBe('number');
        expect(typeof field.step).toBe('number');
        expect(field.fallback).toBeTypeOf('number');
      } else {
        // Seed relies on an empty input (blank = random), the rest have defaults.
        expect(field.fallback !== undefined || field.key === 'seed').toBe(true);
      }
    }
  });
});
