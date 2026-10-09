import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_PORT, SELF_HOST, selfOrigin } from './selfOrigin.js';

/**
 * `services/selfOrigin.ts` replaced four hardcoded copies of the same URL. The
 * override is honoured by the test suite and by proxied deployments, so its
 * exact precedence (override -> explicit port -> PORT -> 3001) is pinned here.
 */
describe('services/selfOrigin', () => {
  const originalOverride = process.env.LOFIAI_API_SELF_ORIGIN;
  const originalPort = process.env.PORT;

  afterEach(() => {
    if (originalOverride === undefined) delete process.env.LOFIAI_API_SELF_ORIGIN;
    else process.env.LOFIAI_API_SELF_ORIGIN = originalOverride;
    if (originalPort === undefined) delete process.env.PORT;
    else process.env.PORT = originalPort;
  });

  it('builds the loopback origin for an explicit port', () => {
    delete process.env.LOFIAI_API_SELF_ORIGIN;
    expect(selfOrigin(4000)).toBe(`http://${SELF_HOST}:4000`);
    expect(selfOrigin('5000')).toBe(`http://${SELF_HOST}:5000`);
  });

  it('falls back to PORT and then to the default port', () => {
    delete process.env.LOFIAI_API_SELF_ORIGIN;

    process.env.PORT = '6000';
    expect(selfOrigin()).toBe(`http://${SELF_HOST}:6000`);

    delete process.env.PORT;
    expect(selfOrigin()).toBe(`http://${SELF_HOST}:${DEFAULT_PORT}`);
  });

  it('prefers LOFIAI_API_SELF_ORIGIN over any port', () => {
    process.env.LOFIAI_API_SELF_ORIGIN = 'http://example.test:9999';
    process.env.PORT = '6000';
    expect(selfOrigin()).toBe('http://example.test:9999');
    expect(selfOrigin(1234)).toBe('http://example.test:9999');
  });

  it('strips trailing slashes from the override', () => {
    process.env.LOFIAI_API_SELF_ORIGIN = 'http://127.0.0.1:4000///';
    expect(selfOrigin()).toBe('http://127.0.0.1:4000');
  });

  it('ignores a blank override', () => {
    process.env.LOFIAI_API_SELF_ORIGIN = '   ';
    expect(selfOrigin(4000)).toBe(`http://${SELF_HOST}:4000`);
  });
});
