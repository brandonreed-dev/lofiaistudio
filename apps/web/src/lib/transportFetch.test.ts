import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { webSocketUrl } from './services/wsUrl';
import { getTransportToken } from './transportToken';
import { installTransportFetch } from './transportFetch';

/**
 * Client side of the transport token.
 *
 * The server refuses `/api` requests without the launcher's token, and the app has
 * a dozen-plus direct `fetch('/api/...')` call sites outside `lib/api.ts` — so the
 * interceptor installed at startup is what keeps them all working. These tests pin
 * where the token does and does not go: same-origin API calls only.
 */
const originalFetch = vi.fn(async () => new Response('{}', { status: 200 }));

beforeEach(() => {
  installMemoryStorage();
  vi.stubGlobal('fetch', originalFetch);
  installTransportFetch();
});

afterEach(() => {
  vi.unstubAllGlobals();
  originalFetch.mockClear();
  delete (window as { __LOFI_TRANSPORT_TOKEN__?: string }).__LOFI_TRANSPORT_TOKEN__;
});

/** Headers of the most recent underlying fetch call. */
function lastHeaders(): Headers {
  const init = originalFetch.mock.calls.at(-1)?.[1] as RequestInit | undefined;
  return new Headers(init?.headers);
}

describe('transport token in the browser', () => {
  it('reads a runtime-injected token (Electron) before the build-time one', () => {
    (window as { __LOFI_TRANSPORT_TOKEN__?: string }).__LOFI_TRANSPORT_TOKEN__ = 'runtime-token';
    expect(getTransportToken()).toBe('runtime-token');
  });

  /**
   * The token reaches the browser through `import.meta.env`, not a Vite `define`d
   * global: `define` does not substitute an identifier the module itself declares,
   * which is how the browser once ended up sending no token at all and every panel
   * failed with "Missing or invalid launch token". This pins the mechanism.
   */
  it('falls back to the Vite-inlined VITE_LOFI_TRANSPORT_TOKEN', () => {
    vi.stubEnv('VITE_LOFI_TRANSPORT_TOKEN', 'build-token');
    try {
      expect(getTransportToken()).toBe('build-token');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('returns null when neither source is configured', () => {
    expect(getTransportToken()).toBeNull();
  });

  it('adds the token to same-origin API requests', async () => {
    (window as { __LOFI_TRANSPORT_TOKEN__?: string }).__LOFI_TRANSPORT_TOKEN__ = 'runtime-token';

    await window.fetch('/api/settings');
    expect(lastHeaders().get('X-LoFi-Studio-Token')).toBe('runtime-token');

    await window.fetch(`${window.location.origin}/api/settings`);
    expect(lastHeaders().get('X-LoFi-Studio-Token')).toBe('runtime-token');
  });

  it('leaves other requests alone', async () => {
    (window as { __LOFI_TRANSPORT_TOKEN__?: string }).__LOFI_TRANSPORT_TOKEN__ = 'runtime-token';

    await window.fetch('https://example.com/api/settings');
    expect(lastHeaders().has('X-LoFi-Studio-Token')).toBe(false);

    await window.fetch('/assets/logo.svg');
    expect(lastHeaders().has('X-LoFi-Studio-Token')).toBe(false);
  });

  it('sends nothing when no token is configured', async () => {
    await window.fetch('/api/settings');
    expect(lastHeaders().has('X-LoFi-Studio-Token')).toBe(false);
  });
});

describe('webSocketUrl', () => {
  it('carries the launch token, and the session token only when auth is on', () => {
    expect(webSocketUrl()).toBe('ws://localhost:3000/ws');

    (window as { __LOFI_TRANSPORT_TOKEN__?: string }).__LOFI_TRANSPORT_TOKEN__ = 'runtime-token';
    expect(webSocketUrl()).toBe('ws://localhost:3000/ws?launchToken=runtime-token');

    window.localStorage.setItem('localai-auth-token', 'session-token');
    expect(webSocketUrl()).toBe('ws://localhost:3000/ws?token=session-token&launchToken=runtime-token');
  });
});
