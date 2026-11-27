import { describe, expect, it } from 'vitest';
import { CLOUD_PROVIDER_FALLBACK_MODELS, CLOUD_PROVIDERS, isCloudProvider } from './index.js';

/**
 * The barrel is otherwise re-exports, so this file covers the one piece of behaviour it
 * owns: the provider guard.
 *
 * The guard exists because `node.config.cloudProvider` comes out of an untyped JSON blob.
 * A provider id that is not in the catalogue must resolve to `undefined` — not to a registry
 * miss that looks like a supported provider — and that decision should be one function
 * rather than an `as any` at every call site.
 */
describe('isCloudProvider', () => {
  it('accepts every id in the catalogue', () => {
    for (const id of Object.keys(CLOUD_PROVIDERS)) {
      expect(isCloudProvider(id)).toBe(true);
    }
  });

  it('refuses an unknown id, a non-string, and a prototype key', () => {
    expect(isCloudProvider('not-a-provider')).toBe(false);
    expect(isCloudProvider(undefined)).toBe(false);
    expect(isCloudProvider(42)).toBe(false);
    expect(isCloudProvider({})).toBe(false);
    // `hasOwnProperty` rather than `in`: `toString` is on the prototype, not the catalogue.
    expect(isCloudProvider('toString')).toBe(false);
  });
});

/**
 * The catalogue's own consistency rules.
 *
 * A row claims an adapter (`implemented`), a base URL, and a set of modalities. Each claim is
 * read by the panel or the server, so a row that contradicts itself is a control that lies:
 * "no adapter yet" alongside a key field, a provider with no base URL to override, or an
 * unimplemented provider advertising modalities it can never produce.
 */
describe('CLOUD_PROVIDERS', () => {
  it('gives every row an id that matches its key, and a base URL', () => {
    for (const [key, provider] of Object.entries(CLOUD_PROVIDERS)) {
      expect(provider.id).toBe(key);
      expect(provider.baseUrl).toMatch(/^https:\/\//);
      expect(provider.baseUrl.endsWith('/')).toBe(false);
    }
  });

  it('advertises no modality for a provider that has no adapter', () => {
    const unimplemented = Object.values(CLOUD_PROVIDERS).filter((provider) => !provider.implemented);

    // The catalogue currently ships only implemented providers (Replicate and Fal.ai were
    // retired), so this is an invariant over whatever remains rather than a count.
    for (const provider of unimplemented) {
      expect(provider.supportedModalities).toEqual([]);
      // The panel shows this text instead of a key field, so it has to exist.
      expect(provider.note).toMatch(/adapter/i);
    }
  });

  it('advertises at least one modality for every provider that has an adapter', () => {
    for (const provider of Object.values(CLOUD_PROVIDERS)) {
      if (provider.implemented) expect(provider.supportedModalities.length).toBeGreaterThan(0);
    }
  });

  it('ships no fallback model list for a provider that has no adapter', () => {
    // A curated list for a provider that cannot generate would populate a picker that leads
    // to an error.
    for (const id of Object.keys(CLOUD_PROVIDER_FALLBACK_MODELS)) {
      expect(CLOUD_PROVIDERS[id as keyof typeof CLOUD_PROVIDERS].implemented).toBe(true);
    }
  });
});
