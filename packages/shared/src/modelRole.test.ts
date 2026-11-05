import { describe, expect, it } from 'vitest';
import type { Model } from './types/models.js';
import { isChatModel, isEmbeddingModel, modelRole } from './modelRole.js';

/**
 * The model role rule.
 *
 * One list serves two pickers with opposite needs: a conversation must never offer an embedder, and a
 * vector index must offer nothing else. The role is therefore *reported* by the runtime
 * (`llama-cpp` reads it from the file's header) and never guessed from the name — so `undefined`,
 * which is what Ollama and an OpenAI-compatible server report, has to keep behaving as it always did.
 */

const model = (type?: Model['type']): Pick<Model, 'type'> => (type === undefined ? {} : { type });

describe('modelRole', () => {
  it('names the two roles a runtime reports', () => {
    expect(modelRole(model('embedding'))).toBe('embedding');
    expect(modelRole(model('chat'))).toBe('chat');
  });

  it('is undefined for a runtime that does not classify', () => {
    // Ollama and the OpenAI-compatible server report no `type`, and that is not an embedder.
    expect(modelRole(model(undefined))).toBeUndefined();
    expect(modelRole({ type: undefined })).toBeUndefined();
  });
});

describe('isChatModel / isEmbeddingModel', () => {
  it('are opposites, and an unclassified model counts as chat', () => {
    expect(isChatModel(model('chat'))).toBe(true);
    expect(isEmbeddingModel(model('chat'))).toBe(false);

    expect(isChatModel(model('embedding'))).toBe(false);
    expect(isEmbeddingModel(model('embedding'))).toBe(true);

    // The pair that keeps every existing picker working: no `type` means "behave as before".
    expect(isChatModel(model(undefined))).toBe(true);
    expect(isEmbeddingModel(model(undefined))).toBe(false);
  });
});
