import { beforeEach, describe, expect, it, vi } from 'vitest';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { getAuthToken, setAuthToken } from '@/lib/authToken';
import { getStudioOrigin, setStudioOrigin } from '@/lib/studioOrigin';
import { queryClient } from '@/lib/queryClient';
import { forgetStudio, isDeviceToken } from './session';

/**
 * The two ways a shell credential is identified, and the one destructive action both share.
 *
 * The crucial bit is what `forgetStudio` does **not** do: it never revokes a token. Unpairing
 * is a separate call, so "disconnect" cannot silently invalidate a credential the user may
 * still need on another device.
 */
beforeEach(() => {
  installMemoryStorage();
});

describe('isDeviceToken', () => {
  it('recognises a paired device token', () => {
    expect(isDeviceToken('lofi_abcdef')).toBe(true);
  });

  it('does not mistake a password session for a device token', () => {
    expect(isDeviceToken('session-abcdef')).toBe(false);
  });

  it('is false when there is no credential', () => {
    expect(isDeviceToken(null)).toBe(false);
  });
});

describe('forgetStudio', () => {
  it('clears the credential, origin and cached Studio state, then reloads', async () => {
    setAuthToken('lofi_abcdef');
    setStudioOrigin('http://192.168.1.20:3001');
    queryClient.setQueryData(['studio', 'probe'], { ok: true });
    const reload = vi.fn();

    await forgetStudio(reload);

    expect(getAuthToken()).toBeNull();
    expect(getStudioOrigin()).toBeNull();
    expect(queryClient.getQueryData(['studio', 'probe'])).toBeUndefined();
    expect(reload).toHaveBeenCalledOnce();
  });
});
