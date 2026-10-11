import { describe, expect, it } from 'vitest';
import { CLOUD_PRICING, estimateImageCost, estimateTextCost, estimateWorkflowCost } from './costEstimates.js';

/**
 * Tests for the cloud cost estimator.
 *
 * It was at 3.1% — 61 of 121 lines uncovered, and the only caller is the workflow
 * runner's `model.*` node handling. Every function here is pure, so this is all
 * arithmetic worth pinning: the numbers are user-visible (they show up as a cost
 * estimate on a run) and a wrong constant is invisible until someone is billed.
 *
 * The estimates are deliberately rough, so the tests assert the *shape* of the
 * calculation against `CLOUD_PRICING` rather than hard-coding dollar figures — a
 * price update should not fail these tests, but a broken formula should.
 */

describe('estimateTextCost', () => {
  it('charges input and output tokens at their separate rates', () => {
    const { inputPer1k, outputPer1k } = CLOUD_PRICING.openai.text['gpt-4o'];

    const cost = estimateTextCost('openai', 'gpt-4o', 2000, 1000);

    expect(cost).toBeCloseTo((2000 / 1000) * inputPer1k + (1000 / 1000) * outputPer1k, 10);
  });

  it('charges nothing for zero tokens', () => {
    expect(estimateTextCost('openai', 'gpt-4o', 0, 0)).toBe(0);
  });

  it('returns 0 for a provider that is not priced', () => {
    // Local runtimes have no per-token cost, and the caller passes them through here.
    expect(estimateTextCost('ollama', 'qwen2.5:7b', 1000, 1000)).toBe(0);
  });

  it('returns 0 for a model the provider does not list', () => {
    expect(estimateTextCost('openai', 'gpt-9-ultra', 1000, 1000)).toBe(0);
  });

  it('prices every provider in the table', () => {
    // A provider entry with no `text` block would silently estimate 0 for every
    // model it lists, which reads as "free" rather than "unknown".
    for (const [provider, pricing] of Object.entries(CLOUD_PRICING)) {
      const firstModel = Object.keys(pricing.text)[0];
      expect(firstModel, `${provider} has no text models`).toBeDefined();
      expect(estimateTextCost(provider, firstModel!, 1000, 0)).toBeGreaterThan(0);
    }
  });
});

describe('estimateImageCost', () => {
  it('charges the HD rate at the 1024px boundary', () => {
    const { perImageHD } = CLOUD_PRICING.openai.image!['dall-e-3'];

    // Either dimension at or above 1024 counts as HD.
    expect(estimateImageCost('openai', 'dall-e-3', 1024, 512)).toBeCloseTo(perImageHD!, 10);
    expect(estimateImageCost('openai', 'dall-e-3', 512, 1024)).toBeCloseTo(perImageHD!, 10);
  });

  it('charges the standard rate below the boundary', () => {
    const { perImage } = CLOUD_PRICING.openai.image!['dall-e-3'];

    expect(estimateImageCost('openai', 'dall-e-3', 1023, 1023)).toBeCloseTo(perImage, 10);
  });

  it('stays on the standard rate for a model that has no HD tier', () => {
    // dall-e-2 is priced with `perImage` only, so a large request must not fall
    // through to `undefined` and produce NaN.
    const { perImage } = CLOUD_PRICING.openai.image!['dall-e-2'];

    expect(estimateImageCost('openai', 'dall-e-2', 2048, 2048)).toBeCloseTo(perImage, 10);
  });

  it('multiplies by the image count, and defaults to one', () => {
    const { perImageHD } = CLOUD_PRICING.openai.image!['dall-e-3'];

    expect(estimateImageCost('openai', 'dall-e-3', 1024, 1024, 3)).toBeCloseTo(perImageHD! * 3, 10);
    expect(estimateImageCost('openai', 'dall-e-3', 1024, 1024)).toBe(
      estimateImageCost('openai', 'dall-e-3', 1024, 1024, 1),
    );
  });

  it('returns 0 for an unpriced provider or model', () => {
    expect(estimateImageCost('ollama', 'dall-e-3', 1024, 1024)).toBe(0);
    expect(estimateImageCost('openai', 'not-a-model', 1024, 1024)).toBe(0);
  });

  it('returns 0 for a provider with no image pricing', () => {
    // Anthropic lists text models only.
    expect(CLOUD_PRICING.anthropic.image).toBeUndefined();
    expect(estimateImageCost('anthropic', 'claude-3-5-sonnet-20241022', 1024, 1024)).toBe(0);
  });
});

describe('estimateWorkflowCost', () => {
  it('returns null without both a provider and a model', () => {
    // A local or unconfigured node has nothing to estimate against.
    expect(estimateWorkflowCost(undefined, 'gpt-4o', 'model.text')).toBeNull();
    expect(estimateWorkflowCost('openai', undefined, 'model.text')).toBeNull();
    expect(estimateWorkflowCost(undefined, undefined, 'model.text')).toBeNull();
  });

  it('estimates a text node from its output length', () => {
    const { inputPer1k, outputPer1k } = CLOUD_PRICING.openai.text['gpt-4o'];
    // 400 characters is treated as ~100 output tokens, plus a flat 100-token input.
    const cost = estimateWorkflowCost('openai', 'gpt-4o', 'model.text', { text: 'x'.repeat(400) });

    expect(cost).toMatchObject({ provider: 'openai', currency: 'USD' });
    expect(cost?.estimatedCost).toBeCloseTo((100 / 1000) * inputPer1k + (100 / 1000) * outputPer1k, 10);
  });

  it('returns null for a text node with no text output', () => {
    expect(estimateWorkflowCost('openai', 'gpt-4o', 'model.text', {})).toBeNull();
  });

  it('estimates an image node per returned image', () => {
    const { perImageHD } = CLOUD_PRICING.openai.image!['dall-e-3'];

    // Workflow images are costed at 1024x1024, i.e. the HD tier.
    const cost = estimateWorkflowCost('openai', 'dall-e-3', 'model.image', {
      images: ['a.png', 'b.png'],
    });

    expect(cost?.estimatedCost).toBeCloseTo(perImageHD! * 2, 10);
  });

  it('treats a non-array images output as a single image', () => {
    const { perImageHD } = CLOUD_PRICING.openai.image!['dall-e-3'];

    const cost = estimateWorkflowCost('openai', 'dall-e-3', 'model.image', { images: 'a.png' });

    expect(cost?.estimatedCost).toBeCloseTo(perImageHD!, 10);
  });

  it('returns null for a node type it does not price', () => {
    expect(estimateWorkflowCost('openai', 'gpt-4o', 'model.video', { videos: ['a.mp4'] })).toBeNull();
    expect(estimateWorkflowCost('openai', 'gpt-4o', 'prompt.text', { text: 'hi' })).toBeNull();
  });

  it('returns null when the node produced no output at all', () => {
    expect(estimateWorkflowCost('openai', 'gpt-4o', 'model.image')).toBeNull();
  });

  it('reports a zero cost for a local provider rather than null', () => {
    // The provider and model are both set, so this is a real (free) estimate rather
    // than "nothing to estimate" -- the UI shows $0.00 instead of hiding the row.
    const cost = estimateWorkflowCost('ollama', 'qwen2.5:7b', 'model.text', { text: 'hello' });

    expect(cost).toMatchObject({ provider: 'ollama', estimatedCost: 0, currency: 'USD' });
  });
});
