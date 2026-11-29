import { beforeEach, describe, expect, it } from 'vitest';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { clearStudioOrigin, getStudioOrigin, setStudioOrigin, STUDIO_ORIGIN_STORAGE_KEY } from './studioOrigin';

/**
 * The origin the shell remembers.
 *
 * It is re-validated on every read, so a stale or hand-edited value lands on the connect
 * screen instead of breaking every request with a nonsense host — the same rule the
 * project-scope store applies to a project id that no longer exists.
 */
beforeEach(() => {
  installMemoryStorage();
});

describe('studioOrigin', () => {
  it('is null when nothing has been stored', () => {
    expect(getStudioOrigin()).toBeNull();
  });

  it('stores the normalised origin', () => {
    setStudioOrigin('192.168.1.20:3001');

    expect(getStudioOrigin()).toBe('http://192.168.1.20:3001');
    expect(window.localStorage.getItem(STUDIO_ORIGIN_STORAGE_KEY)).toBe('http://192.168.1.20:3001');
  });

  it('never writes an address it cannot use', () => {
    setStudioOrigin('http://studio.local/path');

    expect(getStudioOrigin()).toBeNull();
    expect(window.localStorage.getItem(STUDIO_ORIGIN_STORAGE_KEY)).toBeNull();
  });

  it('drops a stored value that no longer parses', () => {
    window.localStorage.setItem(STUDIO_ORIGIN_STORAGE_KEY, 'not an origin');

    expect(getStudioOrigin()).toBeNull();
    expect(window.localStorage.getItem(STUDIO_ORIGIN_STORAGE_KEY)).toBeNull();
  });

  it('forgets the Studio', () => {
    setStudioOrigin('http://studio.local:3001');
    clearStudioOrigin();

    expect(getStudioOrigin()).toBeNull();
  });
});
