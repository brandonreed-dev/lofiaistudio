import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SecureStoragePlugin } from 'capacitor-secure-storage-plugin';
import { createSecureStorage } from './secureStore';

vi.mock('capacitor-secure-storage-plugin', () => ({
  SecureStoragePlugin: { get: vi.fn(), set: vi.fn(), remove: vi.fn() },
}));

const get = vi.mocked(SecureStoragePlugin.get);
const set = vi.mocked(SecureStoragePlugin.set);
const remove = vi.mocked(SecureStoragePlugin.remove);

beforeEach(() => {
  vi.clearAllMocks();
});

describe('createSecureStorage', () => {
  it('reads through the plugin with the app prefix', async () => {
    get.mockResolvedValue({ value: 'lofi_token' });

    await expect(createSecureStorage().get('auth')).resolves.toBe('lofi_token');
    expect(get).toHaveBeenCalledWith({ key: 'lofi.auth' });
  });

  it('treats a missing key as no token', async () => {
    get.mockRejectedValue(new Error('not found'));

    await expect(createSecureStorage().get('auth')).resolves.toBeNull();
  });

  it('writes through the plugin', async () => {
    set.mockResolvedValue({ value: true });

    await createSecureStorage().set('auth', 'lofi_token');

    expect(set).toHaveBeenCalledWith({ key: 'lofi.auth', value: 'lofi_token' });
  });

  it('removes through the plugin', async () => {
    remove.mockResolvedValue({ value: true });

    await createSecureStorage().remove('auth');

    expect(remove).toHaveBeenCalledWith({ key: 'lofi.auth' });
  });

  it('treats an absent key as already removed', async () => {
    remove.mockRejectedValue(new Error('not found'));

    await expect(createSecureStorage().remove('auth')).resolves.toBeUndefined();
  });
});
