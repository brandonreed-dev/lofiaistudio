import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@capacitor/app';
import { installNativeLifecycle } from './lifecycle';

vi.mock('@capacitor/app', () => ({
  App: { addListener: vi.fn(), minimizeApp: vi.fn() },
}));

const addListener = vi.mocked(App.addListener);
const minimizeApp = vi.mocked(App.minimizeApp);

async function install(historyBack: () => void) {
  await installNativeLifecycle({ historyBack });
  return addListener.mock.calls[0]?.[1] as (state: { canGoBack: boolean }) => void;
}

beforeEach(() => {
  vi.clearAllMocks();
  addListener.mockResolvedValue({ remove: async () => undefined });
  minimizeApp.mockResolvedValue(undefined);
});

describe('installNativeLifecycle', () => {
  it('listens for the Android back button', async () => {
    await install(vi.fn());

    expect(addListener).toHaveBeenCalledWith('backButton', expect.any(Function));
  });

  it('walks the shell history while there is somewhere to go', async () => {
    const historyBack = vi.fn();
    const listener = await install(historyBack);

    listener({ canGoBack: true });

    expect(historyBack).toHaveBeenCalledOnce();
    expect(minimizeApp).not.toHaveBeenCalled();
  });

  it('minimizes at the root instead of closing the Studio', async () => {
    const listener = await install(vi.fn());

    listener({ canGoBack: false });

    expect(minimizeApp).toHaveBeenCalledOnce();
  });

  it('does not surface a platform that cannot minimize', async () => {
    minimizeApp.mockRejectedValueOnce(new Error('not supported'));
    const listener = await install(vi.fn());

    listener({ canGoBack: false });
    await Promise.resolve();

    expect(minimizeApp).toHaveBeenCalledOnce();
  });
});
