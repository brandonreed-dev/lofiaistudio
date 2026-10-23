import type { Model } from './types/models.js';

/**
 * What a runtime reported about a model's own metadata.
 *
 * `modelSizeBytes` used to live in the web app's `panels/models/modelPanelHelpers.ts`. It
 * moved here when a **second** caller appeared — the Settings panel's "Models on disk"
 * figure, which must sum the same bytes the Models panel shows — so that one panel never has
 * to import another panel's internals (the `workflowFormat` precedent; `modelPanelHelpers`
 * re-exports it, so its own call sites are unchanged).
 */

/**
 * The model's size on disk, when the runtime reported one.
 *
 * llama.cpp reads the file (`metadata.fileSize`); Ollama reports the blob size
 * (`metadata.size`). transformers.js and ComfyUI report neither, so those rows show
 * "—" rather than a guess — and a total that covers three of seven models says so.
 */
export function modelSizeBytes(model: Pick<Model, 'metadata'>): number | undefined {
  const metadata = model.metadata ?? {};
  const fileSize = metadata.fileSize;
  if (typeof fileSize === 'number' && fileSize > 0) return fileSize;
  const size = metadata.size;
  if (typeof size === 'number' && size > 0) return size;
  return undefined;
}
