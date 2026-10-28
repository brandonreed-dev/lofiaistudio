import { describe, expect, it } from 'vitest';
import { modelSizeBytes } from './modelMetadata.js';

/**
 * The size a runtime reported, or nothing.
 *
 * This module has two callers (the Models panel's "On disk" figure and the Settings panel's
 * "Models on disk"), so the rule worth pinning is the one both rely on: a runtime that
 * reported no size yields `undefined`, never `0` — a zero would be summed as a real answer
 * and would make a total of "3 of 7 reported a size" impossible to explain.
 */
describe('modelSizeBytes', () => {
  it('prefers the file size llama.cpp reads from disk', () => {
    expect(modelSizeBytes({ metadata: { fileSize: 4_000_000, size: 9_000_000 } })).toBe(4_000_000);
  });

  it('falls back to the blob size Ollama reports', () => {
    expect(modelSizeBytes({ metadata: { size: 9_000_000 } })).toBe(9_000_000);
  });

  it('ignores a zero, a negative and a non-numeric value', () => {
    // All four shapes have been seen in the wild: a metadata blob is runtime-owned JSON.
    expect(modelSizeBytes({ metadata: { fileSize: 0, size: 0 } })).toBeUndefined();
    expect(modelSizeBytes({ metadata: { fileSize: -1 } })).toBeUndefined();
    expect(modelSizeBytes({ metadata: { fileSize: '4000000' } })).toBeUndefined();
    expect(modelSizeBytes({ metadata: { size: null } })).toBeUndefined();
  });

  it('reports nothing when the runtime reported nothing', () => {
    expect(modelSizeBytes({ metadata: {} })).toBeUndefined();
    expect(modelSizeBytes({ metadata: undefined })).toBeUndefined();
  });
});
