import { describe, expect, it } from 'vitest';
import {
  isStudioApiUrl,
  parseStudioUrl,
  studioApiUrl,
  studioFetchUrl,
  studioMediaCrossOrigin,
  studioMediaProps,
  studioMediaUrl,
  studioWebSocketUrl,
} from './studioUrl';

/**
 * The shell's address rules.
 *
 * These are the difference between "the PWA still works" and "the packaged app talks to
 * the user's computer": every rule is a no-op with no origin, and a normalised absolute
 * target with one. The port rule (3001 for plain HTTP, 443 for HTTPS) is the one that is
 * easy to get subtly wrong.
 */
describe('parseStudioUrl', () => {
  it('accepts a bare host and adds the Studio LAN port', () => {
    expect(parseStudioUrl('192.168.1.20')).toEqual({ ok: true, origin: 'http://192.168.1.20:3001' });
    expect(parseStudioUrl('192.168.1.20:3001')).toEqual({ ok: true, origin: 'http://192.168.1.20:3001' });
  });

  it('adds 3001 to an http address that has no port', () => {
    expect(parseStudioUrl('http://studio.local')).toEqual({ ok: true, origin: 'http://studio.local:3001' });
    expect(parseStudioUrl('http://studio.local/')).toEqual({ ok: true, origin: 'http://studio.local:3001' });
  });

  it('does not add 3001 to https, an explicit port, or an explicit :80', () => {
    expect(parseStudioUrl('https://studio.tailnet.ts.net')).toEqual({
      ok: true,
      origin: 'https://studio.tailnet.ts.net',
    });
    expect(parseStudioUrl('https://studio.tailnet.ts.net:8443')).toEqual({
      ok: true,
      origin: 'https://studio.tailnet.ts.net:8443',
    });
    expect(parseStudioUrl('http://studio.local:80')).toEqual({ ok: true, origin: 'http://studio.local' });
  });

  it('normalises case and keeps an IPv6 host', () => {
    expect(parseStudioUrl('HTTPS://Studio.Local')).toEqual({ ok: true, origin: 'https://studio.local' });
    expect(parseStudioUrl('http://[::1]')).toEqual({ ok: true, origin: 'http://[::1]:3001' });
  });

  it('refuses what it cannot aim every request at', () => {
    expect(parseStudioUrl('')).toMatchObject({ ok: false });
    expect(parseStudioUrl('ftp://studio.local')).toMatchObject({ ok: false });
    expect(parseStudioUrl('http://studio.local/studio')).toMatchObject({ ok: false });
    expect(parseStudioUrl('http://studio.local?x=1')).toMatchObject({ ok: false });
    expect(parseStudioUrl('http://studio.local#x')).toMatchObject({ ok: false });
    expect(parseStudioUrl('http://user:pass@studio.local')).toMatchObject({ ok: false });
    expect(parseStudioUrl('not a url')).toMatchObject({ ok: false });
  });
});

describe('studioApiUrl', () => {
  it('leaves the path alone with no origin (the web/PWA case)', () => {
    expect(studioApiUrl(null, '/api/settings')).toBe('/api/settings');
  });

  it('aims a path at the Studio', () => {
    expect(studioApiUrl('http://studio.local:3001', '/api/settings')).toBe('http://studio.local:3001/api/settings');
    expect(studioApiUrl('http://studio.local:3001', 'api/settings')).toBe('http://studio.local:3001/api/settings');
  });

  it('never rewrites an absolute URL', () => {
    expect(studioApiUrl('http://studio.local:3001', 'https://example.com/api/x')).toBe('https://example.com/api/x');
  });
});

describe('studioWebSocketUrl', () => {
  it('uses the document origin and ws by default', () => {
    expect(studioWebSocketUrl(null, 'http://localhost:3000', new URLSearchParams())).toBe('ws://localhost:3000/ws');
  });

  it('uses the Studio origin, wss for https, and keeps the query', () => {
    expect(
      studioWebSocketUrl('https://studio.local', 'http://localhost:3000', new URLSearchParams({ token: 'abc' })),
    ).toBe('wss://studio.local/ws?token=abc');
    expect(studioWebSocketUrl('http://studio.local:3001', 'http://localhost:3000', new URLSearchParams())).toBe(
      'ws://studio.local:3001/ws',
    );
  });
});

describe('studioMediaUrl', () => {
  const origin = 'http://studio.local:3001';

  it('is unchanged with no origin', () => {
    expect(studioMediaUrl(null, '/api/files/a.png')).toBe('/api/files/a.png');
  });

  it('prefixes a root-relative Studio path only', () => {
    expect(studioMediaUrl(origin, '/api/files/a.png')).toBe(`${origin}/api/files/a.png`);
    expect(studioMediaUrl(origin, 'https://cdn.example/a.png')).toBe('https://cdn.example/a.png');
    expect(studioMediaUrl(origin, 'data:image/png;base64,abc')).toBe('data:image/png;base64,abc');
    expect(studioMediaUrl(origin, 'blob:http://localhost/abc')).toBe('blob:http://localhost/abc');
    expect(studioMediaUrl(origin, '//cdn.example/a.png')).toBe('//cdn.example/a.png');
  });

  it('asks for CORS only for a Studio media URL', () => {
    expect(studioMediaCrossOrigin(origin, '/api/files/a.png')).toBe('anonymous');
    expect(studioMediaCrossOrigin(origin, `${origin}/api/files/a.png`)).toBe('anonymous');
    expect(studioMediaCrossOrigin(origin, 'https://cdn.example/a.png')).toBeUndefined();
    expect(studioMediaCrossOrigin(null, '/api/files/a.png')).toBeUndefined();
  });

  it('bundles both values for spreading onto an element', () => {
    expect(studioMediaProps(origin, '/api/files/a.png')).toEqual({
      src: `${origin}/api/files/a.png`,
      crossOrigin: 'anonymous',
    });
    expect(studioMediaProps(origin, 'https://cdn.example/a.png')).toEqual({
      src: 'https://cdn.example/a.png',
    });
  });
});

describe('studioFetchUrl', () => {
  const origin = 'http://studio.local:3001';

  it('rewrites root-relative API paths', () => {
    expect(studioFetchUrl('/api/settings', origin)).toBe(`${origin}/api/settings`);
    expect(studioFetchUrl('/api?x=1', origin)).toBe(`${origin}/api?x=1`);
  });

  it('rewrites an API path on the shell origin', () => {
    expect(studioFetchUrl('capacitor://localhost/api/settings', origin, 'capacitor://localhost')).toBe(
      `${origin}/api/settings`,
    );
  });

  it('leaves everything else alone', () => {
    expect(studioFetchUrl('/assets/logo.svg', origin)).toBe('/assets/logo.svg');
    expect(studioFetchUrl('https://example.com/api/settings', origin, 'capacitor://localhost')).toBe(
      'https://example.com/api/settings',
    );
  });
});

describe('isStudioApiUrl', () => {
  it('reproduces the same-origin rule with no configured origin', () => {
    expect(isStudioApiUrl('/api/settings', null)).toBe(true);
    expect(isStudioApiUrl(`${window.location.origin}/api/settings`, null)).toBe(true);
    expect(isStudioApiUrl('https://example.com/api/settings', null)).toBe(false);
    expect(isStudioApiUrl('/assets/logo.svg', null)).toBe(false);
  });

  it('matches the configured Studio and rejects a foreign API', () => {
    expect(isStudioApiUrl('http://studio.local:3001/api/settings', 'http://studio.local:3001')).toBe(true);
    expect(isStudioApiUrl('http://other.local:3001/api/settings', 'http://studio.local:3001')).toBe(false);
    expect(isStudioApiUrl('http://studio.local:3001/health', 'http://studio.local:3001')).toBe(false);
  });
});
