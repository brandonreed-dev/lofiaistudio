import { beforeEach, describe, expect, it } from 'vitest';
import { isMobileShell, markMobileShell, resetMobileShellForTests, shellInitialHash } from './shell';

/**
 * The shell flag and its starting route.
 *
 * The route rule matters on a Studio that deliberately runs with auth off: `RequireAuth`
 * lets an unauthenticated visitor through, but the transport gate still requires a
 * credential, so the app would render a dashboard of 401s. A missing credential always
 * starts at `/login`.
 */
beforeEach(() => {
  resetMobileShellForTests();
});

describe('isMobileShell', () => {
  it('is false until the mobile entry marks it', () => {
    expect(isMobileShell()).toBe(false);
    markMobileShell();
    expect(isMobileShell()).toBe(true);
    resetMobileShellForTests();
    expect(isMobileShell()).toBe(false);
  });
});

describe('shellInitialHash', () => {
  it('leaves the hash alone with no Studio, or with a credential', () => {
    expect(shellInitialHash(null, null, '')).toBe('');
    expect(shellInitialHash(null, null, '#/agents')).toBe('#/agents');
    expect(shellInitialHash('http://studio.local:3001', 'lofi_token', '#/agents')).toBe('#/agents');
  });

  it('starts at /login whenever there is a Studio but no credential', () => {
    expect(shellInitialHash('http://studio.local:3001', null, '')).toBe('#/login');
    expect(shellInitialHash('http://studio.local:3001', null, '#/agents')).toBe('#/login');
  });

  it('keeps an existing login route, including its query', () => {
    expect(shellInitialHash('http://studio.local:3001', null, '#/login')).toBe('#/login');
    expect(shellInitialHash('http://studio.local:3001', null, '#/login?email=a')).toBe('#/login?email=a');
  });
});
