import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_MOBILE_ORIGINS,
  isMobileOrigin,
  mobileOrigins,
  MOBILE_ORIGINS_ENV,
  normaliseMobileOrigin,
  parseMobileOrigins,
} from './mobileOrigins.js';

/**
 * The native-app origin list.
 *
 * A Capacitor WebView is cross-origin to the Studio, so this list is what lets its
 * requests reach the Origin allowlist. Three properties matter more than the parsing
 * details:
 *
 * - the defaults are the two WebView origins, and a blank value keeps them (so a copied
 *   `.env.example` does not silently disable the app);
 * - `none` is the explicit way to turn them off;
 * - the comparison is a **string** comparison. `new URL('capacitor://localhost').origin`
 *   is `'null'`, so a list built through `URL.origin` would never match a real header.
 */
const ORIGINAL = process.env[MOBILE_ORIGINS_ENV];

afterEach(() => {
  if (ORIGINAL === undefined) delete process.env[MOBILE_ORIGINS_ENV];
  else process.env[MOBILE_ORIGINS_ENV] = ORIGINAL;
});

describe('parseMobileOrigins', () => {
  it('defaults to the two Capacitor WebView origins', () => {
    expect(parseMobileOrigins(undefined)).toEqual([...DEFAULT_MOBILE_ORIGINS]);
  });

  it('treats a blank value as the defaults, so copying .env.example is safe', () => {
    expect(parseMobileOrigins('')).toEqual([...DEFAULT_MOBILE_ORIGINS]);
    expect(parseMobileOrigins('   ')).toEqual([...DEFAULT_MOBILE_ORIGINS]);
  });

  it('lets an operator disable the list explicitly', () => {
    expect(parseMobileOrigins('none')).toEqual([]);
    expect(parseMobileOrigins('OFF')).toEqual([]);
  });

  it('normalises case, a trailing slash and duplicates', () => {
    expect(parseMobileOrigins(' HTTPS://LocalHost:3001/ , https://localhost:3001, capacitor://LOCALHOST ')).toEqual([
      'https://localhost:3001',
      'capacitor://localhost',
    ]);
  });

  it('replaces the defaults rather than extending them', () => {
    expect(parseMobileOrigins('http://192.168.1.20:5173')).toEqual(['http://192.168.1.20:5173']);
  });

  it('drops anything that is not a bare origin', () => {
    const invalid = [
      'https://localhost/path',
      'https://localhost?x=1',
      'https://localhost#hash',
      'https://user:pass@localhost',
      'file:///tmp',
      'data://localhost',
      'javascript://localhost',
      '*',
      'not-an-origin',
      'localhost:3001',
    ];

    for (const value of invalid) expect(normaliseMobileOrigin(value)).toBeNull();
    expect(parseMobileOrigins(invalid.join(','))).toEqual([]);
  });

  it('keeps an IPv6 origin', () => {
    expect(normaliseMobileOrigin('http://[::1]:5173')).toBe('http://[::1]:5173');
  });

  it('drops a default port the way the Origin header does', () => {
    expect(normaliseMobileOrigin('https://localhost:443')).toBe('https://localhost');
    expect(normaliseMobileOrigin('http://localhost:80')).toBe('http://localhost');
  });
});

describe('mobileOrigins', () => {
  it('reads the environment per call', () => {
    process.env[MOBILE_ORIGINS_ENV] = 'capacitor://localhost';
    expect(mobileOrigins()).toEqual(['capacitor://localhost']);

    process.env[MOBILE_ORIGINS_ENV] = 'none';
    expect(mobileOrigins()).toEqual([]);
  });
});

describe('isMobileOrigin', () => {
  it('accepts the shell origins by default, case-insensitively', () => {
    expect(isMobileOrigin('capacitor://localhost')).toBe(true);
    expect(isMobileOrigin('https://localhost')).toBe(true);
    expect(isMobileOrigin('HTTPS://LOCALHOST')).toBe(true);
  });

  it('rejects a near miss, a missing origin and an invalid value', () => {
    expect(isMobileOrigin('https://localhost.evil.example')).toBe(false);
    expect(isMobileOrigin('http://localhost')).toBe(false);
    expect(isMobileOrigin(undefined)).toBe(false);
    expect(isMobileOrigin('')).toBe(false);
    expect(isMobileOrigin('null')).toBe(false);
  });

  it('follows the configured list, including `none`', () => {
    process.env[MOBILE_ORIGINS_ENV] = 'http://192.168.1.20:5173';
    expect(isMobileOrigin('http://192.168.1.20:5173')).toBe(true);
    expect(isMobileOrigin('capacitor://localhost')).toBe(false);

    process.env[MOBILE_ORIGINS_ENV] = 'none';
    expect(isMobileOrigin('http://192.168.1.20:5173')).toBe(false);
  });

  it('does not use URL.origin for a custom scheme (the trap this module exists to avoid)', () => {
    // `capacitor:` is not a special scheme, so the parser reports an opaque origin. A list
    // built from `.origin` would hold `'null'` and never match the header a WebView sends.
    expect(new URL('capacitor://localhost').origin).toBe('null');
    expect(isMobileOrigin('capacitor://localhost')).toBe(true);
  });
});
