import { describe, expect, it } from 'vitest';
import { asToolCapable } from './base.js';
import { LlamaCppAdapter } from './llamaCpp.js';
import { OllamaAdapter } from './ollama.js';
import { OpenAICompatibleAdapter } from './openaiCompatible.js';
import { UnslothAdapter } from './unsloth.js';
import { AnthropicAdapter } from './cloud/anthropic.js';
import { ClineAdapter } from './cloud/cline.js';
import { DeepseekAdapter } from './cloud/deepseek.js';
import { ElevenLabsAdapter } from './cloud/elevenLabs.js';
import { OpenAIAdapter } from './cloud/openai.js';
import { OpenCodeAdapter } from './cloud/opencode.js';
import { OpenRouterAdapter } from './cloud/openrouter.js';
import { StabilityAiAdapter } from './cloud/stabilityAi.js';
import { TogetherAiAdapter } from './cloud/togetherAi.js';

/**
 * Who can run an agent's tools, pinned as a table.
 *
 * This is the claim Phase 4 makes, and the one a future adapter can quietly falsify: `allowTools` is
 * `asToolCapable(adapter) !== undefined`, so a class that loses `chatCompleteRound` turns every agent
 * skill into a no-op *silently* — `toolsEnabled` would just read `false` and the panel would say so
 * without anyone noticing it had changed.
 *
 * Checked on the **prototype** rather than by constructing: several adapters read config or probe their
 * runtime in a constructor, and this question has nothing to do with that. What matters is whether the
 * class implements the contract at all.
 */

/** True when a class implements `ToolCapableAdapter`. */
function toolCapable(ctor: { prototype: object }): boolean {
  return asToolCapable(ctor.prototype) !== undefined;
}

describe('tool capability across the adapters', () => {
  it('is implemented by every runtime an agent can run on', () => {
    expect(toolCapable(OllamaAdapter)).toBe(true);
    // LM Studio, `llama.cpp --server`, vLLM — the reason the OpenAI half was extracted once.
    expect(toolCapable(OpenAICompatibleAdapter)).toBe(true);
    expect(toolCapable(UnslothAdapter)).toBe(true);
  });

  it('is inherited by all six OpenAI-compatible cloud providers', () => {
    for (const ctor of [
      OpenAIAdapter,
      DeepseekAdapter,
      OpenRouterAdapter,
      ClineAdapter,
      OpenCodeAdapter,
      TogetherAiAdapter,
    ]) {
      expect(toolCapable(ctor)).toBe(true);
    }
  });

  it('is implemented by Anthropic through its own tool_use/tool_result translation', () => {
    // `AnthropicAdapter.chatCompleteRound` translates the neutral round into ContentBlocks; it is
    // no longer one of the wire formats that cannot answer a tool round.
    expect(toolCapable(AnthropicAdapter)).toBe(true);
  });

  it('is absent where the wire format differs, so the panel can say "no tools" instead of failing', () => {
    expect(toolCapable(ElevenLabsAdapter)).toBe(false);
    expect(toolCapable(StabilityAiAdapter)).toBe(false);
  });

  it('is absent in the in-process runtime, where a tool round is a grammar problem', () => {
    // Phase 4 step 5, deliberately last: node-llama-cpp needs a JSON-schema grammar and a parser for what
    // the model emits. Until that exists, returning `false` is the honest answer — an agent there answers
    // without its skills, which `toolsEnabled: false` records.
    expect(toolCapable(LlamaCppAdapter)).toBe(false);
  });
});
