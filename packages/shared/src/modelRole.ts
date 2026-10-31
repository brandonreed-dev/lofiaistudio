import type { Model } from './types/models.js';

/**
 * What a model file is **for**, when the runtime classified it.
 *
 * A GGUF folder collects more than chat models: an embedding model, a multimodal projector, MTP draft
 * heads, and — on one real install — two diffusion models saved by another tool. `llama-cpp` reads each
 * file's `general.architecture` and reports `type: 'embedding'` for the encoder families, so the one list
 * can serve two consumers with opposite needs: a conversation must not offer an embedder, and the vector
 * index must offer nothing else.
 *
 * Runtimes that do not classify (Ollama, an OpenAI-compatible server) report no `type` at all; their
 * models keep behaving exactly as before, because `undefined` is not `'embedding'`.
 */
export type ModelRole = 'chat' | 'embedding';

/** The role a runtime reported for a model, or `undefined` when it does not classify. */
export function modelRole(model: Pick<Model, 'type'>): ModelRole | undefined {
  return model.type === 'embedding' ? 'embedding' : model.type === 'chat' ? 'chat' : undefined;
}

/**
 * True for a model a conversation can be held with.
 *
 * An embedder has no causal head: asking it to answer produces nothing useful, which is why a picker
 * filters on this rather than on `modality`, which both kinds share.
 */
export function isChatModel(model: Pick<Model, 'type'>): boolean {
  return modelRole(model) !== 'embedding';
}

/** True for a model that can produce embeddings. */
export function isEmbeddingModel(model: Pick<Model, 'type'>): boolean {
  return modelRole(model) === 'embedding';
}
