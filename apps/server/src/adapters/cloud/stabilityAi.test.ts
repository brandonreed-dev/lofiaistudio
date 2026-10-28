import { afterEach, describe, expect, it, vi } from 'vitest';
import { StabilityAiAdapter } from './stabilityAi.js';

/**
 * Stability AI — the image half of the cloud catalogue.
 *
 * The pieces worth pinning are the ones that differ from every chat adapter: the v2beta path the
 * model id selects, the `multipart/form-data` body with `Accept: application/json` (which is how
 * the seed comes back), and the refusal to pretend it can generate text.
 */
let fetchMock: ReturnType<typeof vi.fn>;

function stubFetch(response: Response | (() => Response)) {
  fetchMock = vi.fn(async () => (typeof response === 'function' ? response() : response));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

/** The `FormData` handed to `fetch`. */
function formOf(call: number): FormData {
  return fetchMock.mock.calls[call]?.[1]?.body as FormData;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('StabilityAiAdapter', () => {
  it('declares image only and names itself', () => {
    const adapter = new StabilityAiAdapter('sk-stab');

    expect(adapter.provider).toBe('stability-ai');
    expect(adapter.name).toBe('Stability AI');
    expect(adapter.supportedModalities).toEqual(['image']);
  });

  it('returns a data URL and the seed that produced it', async () => {
    stubFetch(jsonResponse({ image: 'aGk=', seed: 42 }));

    const result = await new StabilityAiAdapter('sk-stab').textToImage('', 'a lighthouse', null, {});

    expect(result.images).toEqual(['data:image/png;base64,aGk=']);
    expect(result.seeds).toEqual([42]);
  });

  it('posts multipart form data to the core service for an unknown model id', async () => {
    const fetch = stubFetch(jsonResponse({ image: 'aGk=', seed: 1 }));

    await new StabilityAiAdapter('sk-stab').textToImage('', 'a lighthouse', null, {});

    expect(fetch.mock.calls[0]?.[0]).toBe('https://api.stability.ai/v2beta/stable-image/generate/core');
    const [, init] = fetch.mock.calls[0] as [string, RequestInit];
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk-stab');
    // JSON mode is what returns the seed alongside the image.
    expect((init.headers as Record<string, string>).Accept).toBe('application/json');
    expect(formOf(0).get('prompt')).toBe('a lighthouse');
    expect(formOf(0).get('output_format')).toBe('png');
  });

  it('picks the service the model id names, because they cost different credits', async () => {
    const fetch = stubFetch(() => jsonResponse({ image: 'aGk=', seed: 1 }));
    const adapter = new StabilityAiAdapter('sk-stab');

    await adapter.textToImage('stable-image-ultra', 'x', null, {});
    await adapter.textToImage('sd3', 'x', null, {});
    await adapter.textToImage('core', 'x', null, {});

    expect(fetch.mock.calls.map((call) => call[0])).toEqual([
      'https://api.stability.ai/v2beta/stable-image/generate/ultra',
      'https://api.stability.ai/v2beta/stable-image/generate/sd3',
      'https://api.stability.ai/v2beta/stable-image/generate/core',
    ]);
  });

  it('turns a width/height pair into an aspect ratio and passes a seed through', async () => {
    stubFetch(jsonResponse({ image: 'aGk=', seed: 7 }));

    await new StabilityAiAdapter('sk-stab').textToImage('core', 'x', 'blurry', {
      width: 768,
      height: 1344,
      seed: 99,
    });

    const form = formOf(0);
    expect(form.get('aspect_ratio')).toBe('768:1344');
    expect(form.get('seed')).toBe('99');
    expect(form.get('negative_prompt')).toBe('blurry');
  });

  it('omits the aspect ratio when the panel gave no size', async () => {
    stubFetch(jsonResponse({ image: 'aGk=', seed: 1 }));

    await new StabilityAiAdapter('sk-stab').textToImage('core', 'x', null, {});

    expect(formOf(0).get('aspect_ratio')).toBeNull();
    expect(formOf(0).get('negative_prompt')).toBeNull();
  });

  it('fails with the provider message, and refuses an empty image', async () => {
    stubFetch(new Response('content moderated', { status: 403 }));
    await expect(new StabilityAiAdapter('sk-stab').textToImage('core', 'x', null, {})).rejects.toThrow(
      /Stability AI error \(403\): content moderated/,
    );

    stubFetch(jsonResponse({ seed: 1 }));
    await expect(new StabilityAiAdapter('sk-stab').textToImage('core', 'x', null, {})).rejects.toThrow(
      /returned no image/,
    );
  });

  it('validates against the account endpoint', async () => {
    stubFetch(new Response('{}', { status: 200 }));
    expect(await new StabilityAiAdapter('sk-stab').validateConnection()).toBe(true);

    stubFetch(new Response('nope', { status: 401 }));
    expect(await new StabilityAiAdapter('sk-stab').validateConnection()).toBe(false);

    stubFetch(() => {
      throw new TypeError('fetch failed');
    });
    expect(await new StabilityAiAdapter('sk-stab').validateConnection()).toBe(false);
  });

  it('refuses text generation in words rather than returning an empty string', async () => {
    const adapter = new StabilityAiAdapter('sk-stab');

    await expect(adapter.chat()).rejects.toThrow(/does not support text generation/);
    await expect(adapter.complete()).rejects.toThrow(/does not support text generation/);
  });
});
