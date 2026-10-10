import type { ProviderDescriptor } from '@lofiaistudio/shared';

/**
 * Per-runtime parameter surface for the chat panel.
 *
 * The provider dropdown decides which sampling controls make sense: llama.cpp
 * and Ollama speak llama.cpp-style knobs (top-k, repeat penalty), Unsloth adds
 * the min-p extension, and cloud APIs only honour the OpenAI-standard subset.
 * Fields are purely presentational — values live in `chatStore.parameters`
 * and are forwarded wholesale by the server.
 */

export interface TextParamField {
  key: 'temperature' | 'topP' | 'topK' | 'repeatPenalty' | 'minP' | 'maxTokens' | 'seed';
  label: string;
  control: 'slider' | 'number';
  min?: number;
  max?: number;
  step?: number;
  /**
   * Value shown when the stored params leave the field unset. `undefined`
   * renders an empty input (used for seed, where blank = random).
   */
  fallback?: number;
  hint?: string;
}

const TEMPERATURE: TextParamField = {
  key: 'temperature',
  label: 'Temperature',
  control: 'slider',
  min: 0,
  max: 2,
  step: 0.1,
  fallback: 0.7,
};
const TOP_P: TextParamField = {
  key: 'topP',
  label: 'Top P',
  control: 'slider',
  min: 0,
  max: 1,
  step: 0.05,
  fallback: 0.9,
};
const TOP_K: TextParamField = {
  key: 'topK',
  label: 'Top K',
  control: 'slider',
  min: 0,
  max: 100,
  step: 1,
  fallback: 40,
  hint: 'top_k — llama.cpp-style sampler extension',
};
const MIN_P: TextParamField = {
  key: 'minP',
  label: 'Min P',
  control: 'slider',
  min: 0,
  max: 1,
  step: 0.01,
  fallback: 0.05,
  hint: 'min_p — supported by Unsloth / llama-server',
};
const REPEAT_PENALTY: TextParamField = {
  key: 'repeatPenalty',
  label: 'Repeat Penalty',
  control: 'slider',
  min: 1,
  max: 2,
  step: 0.05,
  fallback: 1.1,
};
const MAX_TOKENS: TextParamField = {
  key: 'maxTokens',
  label: 'Max Tokens',
  control: 'number',
  min: 1,
  max: 200000,
  fallback: 2048,
};
const SEED: TextParamField = {
  key: 'seed',
  label: 'Seed',
  control: 'number',
  min: 0,
  max: 2147483647,
  hint: 'Blank = random',
};

/** Local runtimes that speak the llama.cpp sampling dialect. */
const LLAMA_CPP_STYLE = new Set(['llama-cpp', 'ollama']);

/**
 * The controls to show for the currently selected provider. Cloud providers
 * (and an unset provider) get the portable OpenAI subset.
 */
export function textParamSchema(provider: ProviderDescriptor | null): TextParamField[] {
  if (!provider || provider.kind === 'cloud') {
    return [TEMPERATURE, TOP_P, MAX_TOKENS];
  }

  if (provider.id === 'unsloth') {
    return [TEMPERATURE, TOP_P, TOP_K, MIN_P, REPEAT_PENALTY, MAX_TOKENS, SEED];
  }

  if (LLAMA_CPP_STYLE.has(provider.id)) {
    return [TEMPERATURE, TOP_P, TOP_K, REPEAT_PENALTY, MAX_TOKENS, SEED];
  }

  return [TEMPERATURE, TOP_P, MAX_TOKENS];
}
