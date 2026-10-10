import { afterEach, describe, expect, it, vi } from 'vitest';
import { assertFetchableUrl, BlockedTargetError, isBlockedAddress, safeFetch } from './ssrfGuard.js';

/**
 * SSRF guard for outbound skill requests.
 *
 * A skill endpoint can arrive inside a shared workflow, so "fetch whatever URL the
 * definition names" is a way to reach the machine's own services and the cloud
 * metadata endpoint. These tests pin the address rules, the per-hop redirect check,
 * and the self-origin allowance that keeps `/api/...` skills working.
 */
const ORIGINAL_ENV = { ...process.env };

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
  vi.unstubAllGlobals();
});

/** A public address, used so no test needs real DNS. */
const PUBLIC = 'https://93.184.216.34';

describe('isBlockedAddress', () => {
  it('blocks loopback, private, link-local, metadata and CGNAT addresses', () => {
    const blocked = [
      '127.0.0.1',
      '127.1.2.3',
      '10.0.0.5',
      '172.16.0.1',
      '172.31.255.255',
      '192.168.1.1',
      '169.254.169.254',
      '100.64.0.1',
      '0.0.0.0',
      '224.0.0.1',
      '255.255.255.255',
    ];
    for (const address of blocked) {
      expect(isBlockedAddress(address), address).toBe(true);
    }
  });

  it('blocks IPv6 loopback, unique-local, link-local and IPv4-embedding forms', () => {
    const blocked = [
      '::1',
      '::',
      'fc00::1',
      'fd12:3456::1',
      'fe80::1',
      'ff02::1',
      '::ffff:127.0.0.1',
      '::ffff:169.254.169.254',
      '64:ff9b::7f00:1',
      '2002:7f00:1::',
    ];
    for (const address of blocked) {
      expect(isBlockedAddress(address), address).toBe(true);
    }
  });

  it('allows public addresses', () => {
    const allowed = ['8.8.8.8', '1.1.1.1', '93.184.216.34', '172.32.0.1', '192.169.0.1', '2606:4700:4700::1111'];
    for (const address of allowed) {
      expect(isBlockedAddress(address), address).toBe(false);
    }
  });

  it('treats anything that is not an IP literal as off limits', () => {
    expect(isBlockedAddress('example.com')).toBe(true);
  });
});

describe('assertFetchableUrl', () => {
  it('rejects non-http(s) schemes and values that are not URLs', async () => {
    await expect(assertFetchableUrl('file:///etc/passwd')).rejects.toBeInstanceOf(BlockedTargetError);
    await expect(assertFetchableUrl('ftp://93.184.216.34/x')).rejects.toBeInstanceOf(BlockedTargetError);
    await expect(assertFetchableUrl('not a url')).rejects.toBeInstanceOf(BlockedTargetError);
  });

  it('rejects loopback, private and metadata literals', async () => {
    for (const url of [
      'http://127.0.0.1:6379/',
      'http://10.0.0.5/',
      'http://192.168.1.10/admin',
      'http://[::1]:3001/api/x',
    ]) {
      await expect(assertFetchableUrl(url), url).rejects.toBeInstanceOf(BlockedTargetError);
    }
    await expect(assertFetchableUrl('http://169.254.169.254/latest/meta-data/')).rejects.toThrow(
      /private, loopback or link-local/,
    );
  });

  it('rejects a hostname that resolves to loopback', async () => {
    await expect(assertFetchableUrl('http://localhost:9999/x')).rejects.toBeInstanceOf(BlockedTargetError);
  });

  it('allows a public address', async () => {
    await expect(assertFetchableUrl(`${PUBLIC}/data`)).resolves.toBeInstanceOf(URL);
  });

  it('allows the app own origin, which is how /api skills work', async () => {
    process.env.LOFIAI_API_SELF_ORIGIN = 'http://127.0.0.1:4321';
    await expect(assertFetchableUrl('http://127.0.0.1:4321/api/models')).resolves.toBeInstanceOf(URL);
    // Still refused for any other loopback port.
    await expect(assertFetchableUrl('http://127.0.0.1:6379/')).rejects.toBeInstanceOf(BlockedTargetError);
  });
});

describe('safeFetch', () => {
  it('returns a normal response, asking fetch not to follow redirects itself', async () => {
    const fetchMock = vi.fn(async () => new Response('ok', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const response = await safeFetch(`${PUBLIC}/data`, { method: 'GET' });
    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledWith(expect.any(URL), expect.objectContaining({ redirect: 'manual' }));
  });

  it('follows a redirect to another public address', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: `${PUBLIC}/next` } }))
      .mockResolvedValueOnce(new Response('done', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const response = await safeFetch(`${PUBLIC}/start`);
    expect(await response.text()).toBe('done');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('refuses a redirect into the metadata address', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/latest/meta-data/' } }),
      );
    vi.stubGlobal('fetch', fetchMock);

    await expect(safeFetch(`${PUBLIC}/start`)).rejects.toBeInstanceOf(BlockedTargetError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('gives up on a redirect loop instead of following it forever', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(null, { status: 302, headers: { location: `${PUBLIC}/loop` } }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(safeFetch(`${PUBLIC}/loop`)).rejects.toThrow(/Too many redirects/);
  });

  it('carries the launch token when the target is this app API', async () => {
    process.env.LOFIAI_API_SELF_ORIGIN = 'http://127.0.0.1:4321';
    process.env.LOFIAISTUDIO_LAUNCH_TOKEN = 'the-token';
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await safeFetch('http://127.0.0.1:4321/api/models');
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect((init.headers as Record<string, string>)['x-lofi-studio-token']).toBe('the-token');
  });

  it('does not send the token to a third-party host', async () => {
    process.env.LOFIAISTUDIO_LAUNCH_TOKEN = 'the-token';
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await safeFetch(`${PUBLIC}/api/models`);
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect((init.headers as Record<string, string>)['x-lofi-studio-token']).toBeUndefined();
  });
});
