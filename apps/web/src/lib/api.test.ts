import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ApiError, api } from './api';
import { apiFail, apiOk, http, server, installMsw } from '@/test/msw';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { clearStudioOrigin, setStudioOrigin } from './studioOrigin';

/**
 * `api()` is the envelope decoder, so these run against the real wire contract: a
 * handler returns exactly what the server returns, and the client parses it for real.
 */
installMsw();

beforeEach(() => {
  // jsdom's localStorage is a non-functional stub in this environment; the origin lives
  // there, so the memory store is what makes the cross-origin test meaningful.
  installMemoryStorage();
  clearStudioOrigin();
});

afterEach(() => {
  clearStudioOrigin();
});

describe('api', () => {
  it('unwraps successful API responses', async () => {
    server.use(http.get('/api/example', () => apiOk({ ok: true })));

    await expect(api('/api/example')).resolves.toEqual({ ok: true });
  });

  it('throws ApiError for failed API responses', async () => {
    server.use(http.get('/api/example', () => apiFail('nope', 400)));

    await expect(api('/api/example')).rejects.toMatchObject<ApiError>({
      name: 'ApiError',
      message: 'nope',
      status: 400,
    });
  });

  it('throws on a 200 that still carries a failure envelope', async () => {
    server.use(http.get('/api/example', () => apiFail('not allowed', 200)));

    await expect(api('/api/example')).rejects.toMatchObject<ApiError>({
      message: 'not allowed',
      status: 200,
    });
  });

  it('sends the request through the given init', async () => {
    let method = '';
    let body = '';
    server.use(
      http.post('/api/example', async ({ request }) => {
        method = request.method;
        body = await request.text();
        return apiOk({ created: true });
      }),
    );

    await expect(api('/api/example', { method: 'POST', body: JSON.stringify({ a: 1 }) })).resolves.toEqual({
      created: true,
    });
    expect(method).toBe('POST');
    expect(body).toBe('{"a":1}');
  });

  it('aims a request at the configured Studio origin', async () => {
    setStudioOrigin('http://192.168.1.20:3001');
    server.use(
      http.get('*/api/example', ({ request }) => {
        expect(request.url).toBe('http://192.168.1.20:3001/api/example');
        return apiOk({ scoped: true });
      }),
    );

    await expect(api('/api/example')).resolves.toEqual({ scoped: true });
  });

  it('lets the browser set the multipart boundary for a FormData body', async () => {
    let contentType: string | null = null;
    let method = '';
    server.use(
      http.post('/api/example', ({ request }) => {
        contentType = request.headers.get('content-type');
        method = request.method;
        return apiOk({ uploaded: true });
      }),
    );

    const form = new FormData();
    form.append('file', new Blob(['bytes'], { type: 'image/png' }), 'a-red-fox.png');

    await expect(api('/api/example', { method: 'POST', body: form })).resolves.toEqual({ uploaded: true });
    expect(method).toBe('POST');
    // A hand-set `application/json` would make the server reject the multipart
    // body, so the boundary the browser chose is what must arrive. (The body
    // itself is not parsed here: MSW's multipart decoding is not what this test
    // is about.)
    expect(contentType).toMatch(/^multipart\/form-data; boundary=/);
  });
});
