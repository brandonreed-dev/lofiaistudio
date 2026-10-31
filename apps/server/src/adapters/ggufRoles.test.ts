import { describe, expect, it } from 'vitest';
import { classifyGguf, matchesParent } from './ggufRoles.js';

/**
 * The classifier, tested against a real models directory.
 *
 * Every case below is a file that was actually on disk in `~/.lofiaistudio/models/text`, with the
 * `general.architecture` read out of its own header — including the three that should never have been
 * offered as chat models (an embedding model, a video diffusion model and an image one) and the
 * attachments that were being dropped without a word (a projector, three MTP draft heads).
 *
 * A folder like that is the only honest fixture for this rule: the interesting inputs are the ones nobody
 * would invent.
 */

/** One header, as `parseGgufFacts` reports it. */
function facts(fileName: string, architecture: string | undefined, hasLanguageModelKeys = true) {
  return { fileName, architecture, hasLanguageModelKeys };
}

describe('classifyGguf — chat models', () => {
  it('reads every language model in the folder as chat', () => {
    for (const [file, arch] of [
      ['Granite4.2-8B.gguf', 'granite'],
      ['Qwen2.5-0.5B-Instruct-IQ2_M.gguf', 'qwen2'],
      ['Qwen3.5-4b.gguf', 'qwen35'],
      ['Qwen3.8-9B-Q4_K_M.gguf', 'qwen35'],
      ['Tev1-08B-Q8.gguf', 'qwen35'],
      ['Ornith1.5-9B-BF16.gguf', 'qwen35'],
      ['gemma-4-E2B-it-qat-UD-Q4_K_XL.gguf', 'gemma4'],
      ['gemma4-v2-Q4_K_M.gguf', 'gemma4'],
      // New architectures are chat models too — whether the *engine* can load them is a separate question,
      // answered at load time (`llamaCpp`), not by this table.
      ['LFM3-1.7B-Q8_0.gguf', 'lfm3'],
      ['LFM3-Omni-2B-Q4_K_M.gguf', 'lfm3'],
      ['d1-Omni-2B-Q8_0.gguf', 'lfm3'],
    ] as const) {
      expect(classifyGguf(facts(file, arch)).role, file).toBe('chat');
    }
  });
});

describe('classifyGguf — embeddings', () => {
  it('recognises an embedding model by its encoder architecture', () => {
    const verdict = classifyGguf(facts('embeddinggemma-2-Q8_0.gguf', 'gemma-embedding2'));

    expect(verdict.role).toBe('embedding');
    expect(verdict.reason).toContain('vector index');
  });

  it('covers the encoder families llama.cpp ships', () => {
    for (const arch of ['bert', 'nomic-bert', 'jina-bert-v3', 'modern-bert', 'eurobert', 'llama-embed']) {
      expect(classifyGguf(facts('x.gguf', arch)).role, arch).toBe('embedding');
    }
  });
});

describe('classifyGguf — attachments', () => {
  it('recognises a projector, and names the model it belongs to', () => {
    const verdict = classifyGguf(facts('mmproj-Qwythos-9B-v2-BF16.gguf', 'clip'));

    expect(verdict.role).toBe('projector');
    expect(verdict.parentHint).toBe('Qwythos-9B-v2-BF16');
    expect(verdict.reason).toMatch(/--mmproj/);
  });

  it('recognises the projector by name when the header is unreadable', () => {
    expect(classifyGguf(facts('mmproj-Some-Model.gguf', undefined)).role).toBe('projector');
  });

  it('recognises a draft head by its assistant architecture and by its name', () => {
    const byArch = classifyGguf(facts('mtp-gemma-4-E2B-it-Q4_0.gguf', 'gemma4-assistant'));
    expect(byArch.role).toBe('draft');
    expect(byArch.parentHint).toBe('gemma-4-E2B-it-Q4_0');

    expect(classifyGguf(facts('mtp-thing.gguf', undefined)).role).toBe('draft');
  });

  it('beats the chat rule, which a draft head would otherwise satisfy', () => {
    // An MTP file has a context length and a block count like any decoder — only the arch/name tell them apart.
    expect(classifyGguf(facts('mtp-x.gguf', 'gemma4-assistant', true)).role).toBe('draft');
  });
});

describe('classifyGguf — files that only borrowed the container', () => {
  it('reports a diffusion model as unknown, naming why', () => {
    const video = classifyGguf(facts('Wan2.2-TI2V-5B-Q4_K_M.gguf', 'wan', false));

    expect(video.role).toBe('unknown');
    expect(video.reason).toContain('wan');
    expect(video.reason).toContain('video');
  });

  it('reports a file with no architecture at all as unknown, without inventing one', () => {
    const image = classifyGguf(facts('qwen-image-2.1-Q4_K_M.gguf', undefined, false));

    expect(image.role).toBe('unknown');
    expect(image.reason).toContain('No general.architecture');
  });
});

describe('classifyGguf — an unreadable header', () => {
  it('says the header could not be read instead of guessing a role', () => {
    const partial = classifyGguf({ fileName: 'Half-Downloaded.gguf', parsed: false });

    expect(partial.role).toBe('unknown');
    expect(partial.reason).toContain('could not be read');
  });
});

describe('matchesParent', () => {
  it('pairs an mmproj with the weights it belongs to, quantisation aside', () => {
    expect(matchesParent('gemma-4-E4B-it-Q4_0', 'gemma-4-E4B-it-qat-UD-Q4_K_XL.gguf')).toBe(true);
    expect(matchesParent('Qwythos-9B-v2-BF16', 'Qwythos-9B-v2-BF16.gguf')).toBe(true);
  });

  it('does not pair a projector with an unrelated model', () => {
    expect(matchesParent('Qwythos-9B-v2-BF16', 'Qwen3.5-9b.gguf')).toBe(false);
    expect(matchesParent('a', 'a.gguf')).toBe(false);
  });
});
