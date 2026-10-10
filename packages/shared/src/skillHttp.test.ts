import { describe, expect, it } from 'vitest';
import { applyHttpEndpointTemplate, mergeHttpSkillParams } from './skillHttp.js';

/**
 * Characterization tests for the HTTP-skill helpers.
 *
 * Both were reached only from the server's skill runner, so nothing pinned them
 * before. `applyHttpEndpointTemplate` is the one that matters: it is the only
 * thing standing between a `{placeholder}` in an endpoint template and a request
 * sent to the wrong URL.
 */
describe('mergeHttpSkillParams', () => {
  it('applies the layers in order: defaults, then node input, then workflow input', () => {
    expect(mergeHttpSkillParams({ a: 1, b: 1, c: 1 }, { b: 2, c: 2 }, { c: 3 })).toEqual({ a: 1, b: 2, c: 3 });
  });

  it('treats a missing layer as empty rather than throwing', () => {
    expect(mergeHttpSkillParams(undefined, undefined, undefined)).toEqual({});
    expect(mergeHttpSkillParams({ a: 1 }, undefined, { b: 2 })).toEqual({ a: 1, b: 2 });
  });

  it('lets a later layer overwrite with undefined rather than skipping it', () => {
    // It is a spread, not a merge-with-skip, so an explicit `undefined` wins. That
    // is worth pinning: callers build these layers from optional form fields, so
    // the difference between "absent" and "explicitly cleared" is observable.
    expect(mergeHttpSkillParams({ a: 1 }, { a: undefined })).toEqual({ a: undefined });
  });
});

describe('applyHttpEndpointTemplate', () => {
  it('substitutes every placeholder and URL-encodes the value', () => {
    expect(
      applyHttpEndpointTemplate('https://api.example.com/{tenant}/items/{id}', { tenant: 'acme co', id: 42 }),
    ).toEqual({ url: 'https://api.example.com/acme%20co/items/42' });
  });

  it('reports all missing placeholders at once, not just the first', () => {
    const result = applyHttpEndpointTemplate('/{a}/{b}/{c}', { b: 'ok' });

    expect(result.url).toBe('/{a}/ok/{c}');
    expect(result.error).toBe('Missing template parameters: a, c');
  });

  it('treats null the same as missing', () => {
    expect(applyHttpEndpointTemplate('/{a}', { a: null }).error).toBe('Missing template parameters: a');
  });

  it('leaves an endpoint with no placeholders untouched', () => {
    expect(applyHttpEndpointTemplate('https://example.com/fixed', { unused: 1 })).toEqual({
      url: 'https://example.com/fixed',
    });
  });

  it('ignores braces that are not a valid placeholder', () => {
    // The pattern only accepts `[a-zA-Z0-9_]+`, so these are left as literal text
    // rather than being reported as missing parameters.
    expect(applyHttpEndpointTemplate('/{a-b}/{ }', {})).toEqual({ url: '/{a-b}/{ }' });
  });

  it('escapes braces coming from a value instead of treating them as placeholders', () => {
    // Note: the trailing `Unresolved placeholders in URL` guard looks unreachable.
    // `encodeURIComponent` escapes `{` and `}`, and anything left unresolved is
    // already reported by the missing-parameters guard above, so no input appears
    // to reach it. Left in place rather than removed -- it is cheap, and removing
    // it would be a behaviour change on the strength of an argument, not a test.
    expect(applyHttpEndpointTemplate('/{a}', { a: '{b}' })).toEqual({ url: '/%7Bb%7D' });
  });
});
