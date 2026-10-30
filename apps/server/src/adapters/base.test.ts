import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Modality, Model, RuntimeStatus } from '@lofiaistudio/shared';
import {
  BaseRuntimeAdapter,
  asChatCapable,
  asEmbedCapable,
  asToolCapable,
  type RuntimeAdapter,
  type RuntimeModelStatusEvent,
} from './base.js';

/**
 * Tests for the base adapter contract.
 *
 * It was at 20%: every adapter extends this class, so its helpers are exercised
 * indirectly a hundred times over, and what nothing tested was the contract itself —
 * the status-listener fan-out, `fetchJson`'s header merge and error, and
 * `streamResponse`'s SSE framing (including a JSON object split across two chunks,
 * which is the case the per-adapter loops it replaced used to drop).
 */

/** Concrete subclass, since `BaseRuntimeAdapter` is abstract. */
class TestAdapter extends BaseRuntimeAdapter {
  readonly type = 'ollama' as const;

  async connect(): Promise<boolean> {
    this._connected = true;
    return true;
  }
  async disconnect(): Promise<void> {
    this._connected = false;
  }
  async getStatus(): Promise<RuntimeStatus> {
    return { type: this.type, connected: this._connected, endpoint: this._endpoint, models: this._models };
  }
  async getModels(): Promise<Model[]> {
    return this._models;
  }
  async loadModel(): Promise<boolean> {
    return true;
  }
  async unloadModel(): Promise<boolean> {
    return true;
  }
  getSupportedModalities(): Modality[] {
    return ['text'];
  }

  /** Re-expose the protected helpers, so the contract can be asserted directly. */
  emit(event: RuntimeModelStatusEvent): void {
    this.emitModelStatus(event);
  }
  async get<T>(path: string, options?: RequestInit): Promise<T> {
    return this.fetchJson<T>(path, options);
  }
  stream(path: string, body: unknown): AsyncGenerator<string> {
    return this.streamResponse(path, body);
  }
}

/** A fetch response carrying `body` as JSON. */
function jsonResponse(body: unknown, status = 200, statusText = 'OK'): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText,
    json: async () => body,
  } as unknown as Response;
}

/** A fetch response whose body streams `chunks`, as an SSE endpoint does. */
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

function installFetch(route: (url: string, init?: RequestInit) => Response) {
  const fetchMock = vi.fn((input: unknown, init?: RequestInit) => route(String(input), init));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('capability narrowing', () => {
  it('recognises an adapter that can chat', () => {
    const chatting = { chat: async () => 'hi' } as unknown as RuntimeAdapter;
    expect(asChatCapable(chatting)).toBe(chatting);
  });

  it('reports nothing for an adapter that cannot chat', () => {
    expect(asChatCapable({ type: 'comfyui' } as unknown as RuntimeAdapter)).toBeUndefined();
  });

  it('recognises an adapter that can embed, and one that cannot', () => {
    const embedding = { embedTexts: async () => [[1]] } as unknown as RuntimeAdapter;

    expect(asEmbedCapable(embedding)).toBe(embedding);
    expect(asEmbedCapable({ type: 'ollama' } as unknown as RuntimeAdapter)).toBeUndefined();
  });
});

describe('BaseRuntimeAdapter identity and lifecycle', () => {
  it('reports its endpoint and re-points without a restart', () => {
    const adapter = new TestAdapter('http://localhost:11434');

    expect(adapter.endpoint).toBe('http://localhost:11434');

    adapter.setEndpoint('http://127.0.0.1:11434');
    expect(adapter.endpoint).toBe('http://127.0.0.1:11434');
  });

  it('starts disconnected and follows connect/disconnect', async () => {
    const adapter = new TestAdapter('http://localhost:11434');

    expect(adapter.isConnected()).toBe(false);
    await adapter.connect();
    expect(adapter.isConnected()).toBe(true);
    await adapter.disconnect();
    expect(adapter.isConnected()).toBe(false);
  });
});

describe('model-status listeners', () => {
  it('notifies every subscriber and stops after unsubscribing', () => {
    const adapter = new TestAdapter('http://localhost:11434');
    const first = vi.fn();
    const second = vi.fn();

    const unsubscribe = adapter.onModelStatus(first);
    adapter.onModelStatus(second);
    adapter.emit({ runtime: 'ollama', modelId: 'm', state: 'loading' });

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);

    unsubscribe();
    adapter.emit({ runtime: 'ollama', modelId: 'm', state: 'loaded' });

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(2);
  });

  it('contains a throwing listener so a load is never broken by one', () => {
    // The WebSocket broadcast is a listener; a socket failing mid-send must not fail the
    // model load that triggered the event.
    const adapter = new TestAdapter('http://localhost:11434');
    const good = vi.fn();

    adapter.onModelStatus(() => {
      throw new Error('socket closed');
    });
    adapter.onModelStatus(good);

    expect(() => adapter.emit({ runtime: 'ollama', modelId: 'm', state: 'error', message: 'boom' })).not.toThrow();
    expect(good).toHaveBeenCalledTimes(1);
  });
});

describe('fetchJson', () => {
  it('joins the endpoint and the path, and sends JSON', async () => {
    const fetchMock = installFetch(() => jsonResponse({ ok: true }));

    expect(await new TestAdapter('http://localhost:11434').get('/api/tags')).toEqual({ ok: true });
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('http://localhost:11434/api/tags');
    expect(fetchMock.mock.calls[0]?.[1]?.headers).toMatchObject({ 'Content-Type': 'application/json' });
  });

  it("keeps the caller's headers over the JSON default", async () => {
    const fetchMock = installFetch(() => jsonResponse({}));

    await new TestAdapter('http://localhost:11434').get('/v1/models', { headers: { Authorization: 'Bearer sk-x' } });

    expect(fetchMock.mock.calls[0]?.[1]?.headers).toEqual({
      'Content-Type': 'application/json',
      Authorization: 'Bearer sk-x',
    });
  });

  it('throws the HTTP status rather than returning a partial body', async () => {
    installFetch(() => jsonResponse({}, 503, 'Service Unavailable'));

    await expect(new TestAdapter('http://localhost:11434').get('/api/tags')).rejects.toThrow(
      'HTTP 503: Service Unavailable',
    );
  });
});

describe('streamResponse', () => {
  async function collect(generator: AsyncGenerator<string>): Promise<string[]> {
    const tokens: string[] = [];
    for await (const token of generator) tokens.push(token);
    return tokens;
  }

  it('yields the content of each `data:` line and stops at [DONE]', async () => {
    installFetch(() =>
      streamResponse([
        'data: {"message":{"content":"Hel"}}\n',
        'data: {"message":{"content":"lo"}}\n',
        'data: [DONE]\n',
        'data: {"message":{"content":"never"}}\n',
      ]),
    );

    expect(await collect(new TestAdapter('http://x').stream('/api/chat', {}))).toEqual(['Hel', 'lo']);
  });

  it('reassembles a JSON object split across two chunks', async () => {
    // The failure mode this replaces: a per-adapter loop that dropped a partial line.
    installFetch(() => streamResponse(['data: {"message":{"cont', 'ent":"split"}}\n']));

    expect(await collect(new TestAdapter('http://x').stream('/api/chat', {}))).toEqual(['split']);
  });

  it('skips blank lines, non-`data:` lines and unparseable JSON', async () => {
    installFetch(() =>
      streamResponse(['\n', 'event: ping\n', 'data: {not json\n', 'data: {"message":{"content":"ok"}}\n']),
    );

    expect(await collect(new TestAdapter('http://x').stream('/api/chat', {}))).toEqual(['ok']);
  });

  it('skips a `data:` line that carries no content', async () => {
    installFetch(() => streamResponse(['data: {"done":false}\n', 'data: {"message":{"content":"x"}}\n']));

    expect(await collect(new TestAdapter('http://x').stream('/api/chat', {}))).toEqual(['x']);
  });

  it('posts the body as JSON', async () => {
    const fetchMock = installFetch(() => streamResponse([]));

    await collect(new TestAdapter('http://x').stream('/api/chat', { model: 'm' }));

    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe('POST');
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({ model: 'm' });
  });

  it('throws the HTTP status before reading the body', async () => {
    installFetch(() => streamResponse([], 500));

    await expect(collect(new TestAdapter('http://x').stream('/api/chat', {}))).rejects.toThrow('HTTP 500');
  });

  it('throws when the response carries no body at all', async () => {
    installFetch(() => ({ ok: true, status: 200, statusText: 'OK' }) as unknown as Response);

    await expect(collect(new TestAdapter('http://x').stream('/api/chat', {}))).rejects.toThrow('No response body');
  });
});

describe('asToolCapable', () => {
  it('returns the adapter when it can answer a tool round', () => {
    const adapter = { chatCompleteRound: async () => ({ message: { role: 'assistant' as const } }) };

    expect(asToolCapable(adapter)).toBe(adapter);
  });

  it('returns undefined for an adapter that cannot', () => {
    // The three shapes a caller actually holds: nothing, a chat adapter without the contract, and a
    // `chatCompleteRound` that is not a function (a mis-shaped test double).
    expect(asToolCapable(undefined)).toBeUndefined();
    expect(asToolCapable(null)).toBeUndefined();
    expect(asToolCapable({})).toBeUndefined();
    expect(asToolCapable({ chatCompleteRound: 'nope' })).toBeUndefined();
  });
});
