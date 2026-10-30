import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChatMessage } from '@lofiaistudio/shared';
import { OpenAIAdapter } from './openai.js';

/**
 * Tests for the OpenAI provider.
 *
 * It was at 13.5%: the existing file covered `validateConnection` and the chat
 * round-trip, and nothing covered what this class actually adds — the catalog filter
 * (`/models` lists embeddings, moderation and audio models beside the chat ones), the
 * image endpoint, and the two audio endpoints. The fetch double is `vi.stubGlobal`, with
 * real `Response`-shaped objects: the previous version assigned `globalThis.fetch`
 * directly and handed back duck-typed `{ ok: true }` objects that were not responses.
 */

const API_KEY = 'test-openai-key';

/** A fetch response carrying `body` as JSON. */
function jsonResponse(body: unknown, status = 200, statusText = 'OK'): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText,
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
}

/** A response whose body streams `chunks`, as OpenAI's SSE endpoint does. */
function streamResponse(chunks: string[], status = 200): Response {
  const encoder = new TextEncoder();
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: 'OK',
    body: new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
        controller.close();
      },
    }),
  } as unknown as Response;
}

/** A binary response, as `/audio/speech` answers. */
function audioResponse(bytes: Uint8Array, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: 'OK',
    arrayBuffer: async () => bytes.buffer,
    text: async () => 'nope',
  } as unknown as Response;
}

function installFetch(route: (url: string, init?: RequestInit) => Response) {
  const fetchMock = vi.fn((input: unknown, init?: RequestInit) => route(String(input), init));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const MESSAGES = [{ id: 'u1', role: 'user', content: 'hi' } as ChatMessage];

describe('OpenAIAdapter tool rounds', () => {
  function installFetch(body: unknown) {
    const mock = vi.fn(async () => jsonResponse(body));
    vi.stubGlobal('fetch', mock);
    return mock;
  }

  it('inherits the tool round from the shared base, on this provider’s own endpoint', async () => {
    // The point of step 3: six providers, one implementation. A provider-specific test would only prove
    // that this adapter can be constructed — so what is asserted is the URL, the key, and the answer shape.
    const mock = installFetch({
      choices: [{ message: { tool_calls: [{ id: 'c1', function: { name: 's_board', arguments: '{}' } }] } }],
    });

    const { message } = await new OpenAIAdapter(API_KEY).chatCompleteRound(
      'gpt-4o-mini',
      [{ role: 'user', content: 'add a card' }],
      { temperature: 0 },
      [{ type: 'function', function: { name: 's_board' } }],
    );

    expect(String(mock.mock.calls[0]?.[0])).toBe('https://api.openai.com/v1/chat/completions');
    expect((mock.mock.calls[0]?.[1]?.headers as Record<string, string>).Authorization).toBe(`Bearer ${API_KEY}`);
    expect(message.toolCalls).toEqual([{ id: 'c1', name: 's_board', arguments: '{}' }]);
  });
});

describe('OpenAIAdapter chat', () => {
  it('sends the bearer token and the JSON content type', async () => {
    const fetchMock = installFetch(() => jsonResponse({ choices: [{ message: { content: 'hello' } }] }));

    expect(await new OpenAIAdapter(API_KEY).chat('gpt-test', MESSAGES, {})).toBe('hello');

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(String(url)).toContain('/chat/completions');
    expect(init?.method).toBe('POST');
    expect(init?.headers).toMatchObject({
      'Content-Type': 'application/json',
      Authorization: `Bearer ${API_KEY}`,
    });
  });

  it('reports the usage block from a non-streaming reply', async () => {
    installFetch(() =>
      jsonResponse({
        choices: [{ message: { content: 'hello' } }],
        usage: { prompt_tokens: 11, completion_tokens: 4, total_tokens: 15 },
      }),
    );
    const reported: unknown[] = [];

    await new OpenAIAdapter(API_KEY).chat('gpt-test', MESSAGES, {}, undefined, (usage) => reported.push(usage));

    expect(reported).toEqual([{ prompt: 11, completion: 4, total: 15 }]);
  });

  it('asks for usage while streaming and reads the final usage frame', async () => {
    const fetchMock = installFetch(() =>
      streamResponse([
        'data: {"choices":[{"delta":{"content":"hi"}}]}\n\n',
        'data: {"choices":[],"usage":{"prompt_tokens":5,"completion_tokens":2,"total_tokens":7}}\n\n',
        'data: [DONE]\n\n',
      ]),
    );
    const reported: unknown[] = [];

    const text = await new OpenAIAdapter(API_KEY).chat(
      'gpt-test',
      MESSAGES,
      {},
      () => {},
      (usage) => reported.push(usage),
    );

    expect(text).toBe('hi');
    expect(reported).toEqual([{ prompt: 5, completion: 2, total: 7 }]);
    // A streaming request has to ask for the usage frame explicitly.
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as {
      stream_options?: { include_usage?: boolean };
    };
    expect(body.stream_options).toEqual({ include_usage: true });
  });
});

describe('OpenAIAdapter connection and catalog', () => {
  it('accepts a connection when /models answers', async () => {
    const fetchMock = installFetch(() => jsonResponse({ data: [] }));

    expect(await new OpenAIAdapter(API_KEY).validateConnection()).toBe(true);
    // A GET has no body to describe, so no Content-Type is sent.
    expect(fetchMock.mock.calls[0]?.[1]?.headers).toEqual({ Authorization: `Bearer ${API_KEY}` });
  });

  it('reports a failed connection rather than throwing', async () => {
    installFetch(() => jsonResponse({}, 401, 'Unauthorized'));

    expect(await new OpenAIAdapter(API_KEY).validateConnection()).toBe(false);
  });

  it('reports a transport failure as a failed connection', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('ENOTFOUND'))),
    );

    expect(await new OpenAIAdapter(API_KEY).validateConnection()).toBe(false);
  });

  it('offers only the catalog ids that can chat', async () => {
    // OpenAI's `/models` lists embeddings, moderation and audio models alongside chat
    // completions; the picker must not offer a model that cannot answer.
    installFetch(() =>
      jsonResponse({
        data: [
          { id: 'gpt-4o' },
          { id: 'text-embedding-3-small' },
          { id: 'whisper-1' },
          { id: 'tts-1' },
          { id: 'dall-e-3' },
          { id: 'omni-moderation-latest' },
          { id: 'gpt-4o-realtime-preview' },
          { id: 'gpt-image-1' },
          { id: 'gpt-4o-search-preview' },
          { id: 'gpt-4o-mini' },
        ],
      }),
    );

    expect((await new OpenAIAdapter(API_KEY).listModels()).map((model) => model.id)).toEqual(['gpt-4o', 'gpt-4o-mini']);
  });

  it('carries the provider id and sorts by id', async () => {
    installFetch(() => jsonResponse({ data: [{ id: 'gpt-b' }, { id: 'gpt-a' }] }));

    expect(await new OpenAIAdapter(API_KEY).listModels()).toEqual([
      { id: 'gpt-a', name: 'gpt-a', provider: 'openai', modality: 'text' },
      { id: 'gpt-b', name: 'gpt-b', provider: 'openai', modality: 'text' },
    ]);
  });

  it('strips a trailing slash from a caller-supplied base URL', async () => {
    const fetchMock = installFetch(() => jsonResponse({ data: [] }));

    await new OpenAIAdapter(API_KEY, 'https://api.openai.com/v1/').listModels();

    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('https://api.openai.com/v1/models');
  });
});

describe('OpenAIAdapter images', () => {
  it('posts the prompt, size and count, and maps the urls', async () => {
    const fetchMock = installFetch(() => jsonResponse({ data: [{ url: 'https://img/1.png' }] }));

    const result = await new OpenAIAdapter(API_KEY).textToImage('dall-e-3', 'a fox', null, {
      width: 512,
      height: 512,
      batchSize: 2,
    } as never);

    expect(result).toEqual({ images: ['https://img/1.png'], seeds: [] });
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(String(url)).toBe('https://api.openai.com/v1/images/generations');
    expect(JSON.parse(String(init?.body))).toEqual({
      model: 'dall-e-3',
      prompt: 'a fox',
      n: 2,
      size: '512x512',
    });
  });

  it('falls back to the documented defaults', async () => {
    // An empty model id becomes `dall-e-3`, and no size becomes 1024x1024.
    const fetchMock = installFetch(() => jsonResponse({ data: [] }));

    await new OpenAIAdapter(API_KEY).textToImage('', 'a fox', null, {} as never);

    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
      model: 'dall-e-3',
      prompt: 'a fox',
      n: 1,
      size: '1024x1024',
    });
  });

  it('sends a negative prompt only when there is one', async () => {
    const fetchMock = installFetch(() => jsonResponse({ data: [] }));

    await new OpenAIAdapter(API_KEY).textToImage('dall-e-3', 'a fox', 'blurry', {} as never);

    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toMatchObject({ negative_prompt: 'blurry' });
  });

  it('accepts inline base64 and tolerates an entry with neither', async () => {
    // The endpoint can answer `b64_json` instead of a URL, and a malformed entry must not
    // become the string "undefined".
    installFetch(() => jsonResponse({ data: [{ b64_json: 'AA==' }, {}] }));

    expect((await new OpenAIAdapter(API_KEY).textToImage('dall-e-3', 'a fox', null, {} as never)).images).toEqual([
      'AA==',
      '',
    ]);
  });

  it('reports the API error body rather than a bare status', async () => {
    installFetch(() => jsonResponse('billing hard limit reached', 429, 'Too Many Requests'));

    await expect(new OpenAIAdapter(API_KEY).textToImage('dall-e-3', 'a fox', null, {} as never)).rejects.toThrow(
      'OpenAI Image API error (429)',
    );
  });

  it('answers with no images when the reply carries no data array', async () => {
    installFetch(() => jsonResponse({ created: 1 }));

    expect(await new OpenAIAdapter(API_KEY).textToImage('dall-e-3', 'a fox', null, {} as never)).toEqual({
      images: [],
      seeds: [],
    });
  });
});

describe('OpenAIAdapter audio', () => {
  it('posts a multipart transcription with the language', async () => {
    const fetchMock = installFetch(() => jsonResponse({ text: 'hello there' }));

    const result = await new OpenAIAdapter(API_KEY).transcribe('whisper-1', 'data:audio/wav;base64,UklGRg==', {
      language: 'en',
    });

    expect(result).toEqual({ text: 'hello there' });
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(String(url)).toBe('https://api.openai.com/v1/audio/transcriptions');
    // No Content-Type: the runtime sets the multipart boundary itself.
    expect(init?.headers).toEqual({ Authorization: `Bearer ${API_KEY}` });
    const form = init?.body as FormData;
    expect(form.get('model')).toBe('whisper-1');
    expect(form.get('language')).toBe('en');
    expect(form.get('file')).toBeInstanceOf(Blob);
  });

  it('omits the language when it is auto or absent, and uses translations when asked', async () => {
    const fetchMock = installFetch(() => jsonResponse({ text: 'translated' }));

    await new OpenAIAdapter(API_KEY).transcribe('', 'UklGRg==', { language: 'auto', translate: true });

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(String(url)).toBe('https://api.openai.com/v1/audio/translations');
    const form = init?.body as FormData;
    // An empty model id becomes `whisper-1`.
    expect(form.get('model')).toBe('whisper-1');
    expect(form.get('language')).toBeNull();
  });

  it('returns an empty transcript rather than undefined', async () => {
    installFetch(() => jsonResponse({}));

    expect(await new OpenAIAdapter(API_KEY).transcribe('whisper-1', 'UklGRg==', {})).toEqual({ text: '' });
  });

  it('reports a transcription failure with its status', async () => {
    installFetch(() => jsonResponse('bad audio', 400, 'Bad Request'));

    await expect(new OpenAIAdapter(API_KEY).transcribe('whisper-1', 'UklGRg==', {})).rejects.toThrow(
      'OpenAI Audio API error (400)',
    );
  });

  it('returns speech as a data URL in the requested format', async () => {
    const fetchMock = installFetch(() => audioResponse(new Uint8Array([1, 2, 3])));

    const result = await new OpenAIAdapter(API_KEY).synthesize('tts-1', 'hello', {
      outputFormat: 'mp3',
      voice: 'nova',
      speed: 1.5,
    });

    expect(result.audioData).toBe(`data:audio/mp3;base64,${Buffer.from([1, 2, 3]).toString('base64')}`);
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as Record<string, unknown>;
    expect(body).toEqual({ model: 'tts-1', input: 'hello', voice: 'nova', response_format: 'mp3', speed: 1.5 });
  });

  it('falls back to wav for an unsupported format, and to alloy at speed 1', async () => {
    const fetchMock = installFetch(() => audioResponse(new Uint8Array([0])));

    const result = await new OpenAIAdapter(API_KEY).synthesize('', 'hello', { outputFormat: 'ogg' });

    expect(result.audioData).toContain('data:audio/wav;base64,');
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
      model: 'tts-1',
      input: 'hello',
      voice: 'alloy',
      response_format: 'wav',
      speed: 1,
    });
  });

  it('reports a speech failure with its status', async () => {
    installFetch(() => jsonResponse('voice not found', 404, 'Not Found'));

    await expect(new OpenAIAdapter(API_KEY).synthesize('tts-1', 'hi', {})).rejects.toThrow(
      'OpenAI Speech API error (404)',
    );
  });
});
