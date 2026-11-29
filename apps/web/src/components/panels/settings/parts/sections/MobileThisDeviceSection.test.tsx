import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ApiTokenSummary } from '@lofiaistudio/shared';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { clearAuthToken, setAuthToken } from '@/lib/authToken';
import { clearStudioOrigin, setStudioOrigin } from '@/lib/studioOrigin';

const { USER, revokeMutate, forgetStudioMock, logoutMock, devicesState } = vi.hoisted(() => ({
  USER: {
    id: 'u1',
    name: 'Ada',
    email: 'ada@test',
    role: 'owner',
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  revokeMutate: vi.fn(),
  forgetStudioMock: vi.fn(),
  logoutMock: vi.fn(async () => undefined),
  devicesState: { data: [] as unknown[], isLoading: false, isError: false },
}));

vi.mock('@/lib/queries/mobile', () => ({
  useMobileDevices: () => devicesState,
  useRevokeMobileDevice: () => ({ mutate: revokeMutate, isPending: false, isError: false, error: null }),
}));

vi.mock('@/stores/authStore', () => ({
  useAuthStore: (selector: (state: { user: typeof USER; logout: typeof logoutMock }) => unknown) =>
    selector({ user: USER, logout: logoutMock }),
}));

vi.mock('@/mobile/session', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/mobile/session')>();
  return { ...actual, forgetStudio: forgetStudioMock };
});

import { MobileThisDeviceSection } from './MobileThisDeviceSection';

const ORIGIN = 'http://192.168.1.20:3001';
const DEVICE: ApiTokenSummary = {
  id: 'device-1-abcdef',
  userId: 'u1',
  name: 'Pixel',
  prefix: 'lofi_abcdef',
  scopes: ['read', 'write'],
  kind: 'mobile',
  createdAt: '2026-01-01T00:00:00.000Z',
  lastUsedAt: '2026-01-02T00:00:00.000Z',
};
const ROWS = new Set(['mobile-device', 'mobile-unpair']);

beforeEach(() => {
  installMemoryStorage();
  clearStudioOrigin();
  setStudioOrigin(ORIGIN);
  setAuthToken('lofi_abcdef-secret');
  devicesState.data = [DEVICE];
  devicesState.isLoading = false;
  devicesState.isError = false;
  revokeMutate.mockReset();
  forgetStudioMock.mockReset();
  logoutMock.mockReset();
  logoutMock.mockResolvedValue(undefined);
});

afterEach(() => {
  clearAuthToken();
  clearStudioOrigin();
});

describe('MobileThisDeviceSection', () => {
  it('shows the Studio, account, pairing name, prefix and short id', () => {
    render(<MobileThisDeviceSection visibleRows={ROWS} />);

    expect(screen.getByText(ORIGIN)).toBeTruthy();
    expect(screen.getByText(/Ada · ada@test/)).toBeTruthy();
    expect(screen.getByText(/Paired as Pixel/)).toBeTruthy();
    expect(screen.getByText(/lofi_abcdef…/)).toBeTruthy();
    expect(screen.getByText(/pairing device-1/)).toBeTruthy();
  });

  it('confirms an unpair, revokes the device and forgets the Studio', async () => {
    render(<MobileThisDeviceSection visibleRows={ROWS} />);

    fireEvent.click(screen.getByRole('button', { name: 'Unpair' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Unpair' }));

    await vi.waitFor(() =>
      expect(revokeMutate).toHaveBeenCalledWith(
        'device-1-abcdef',
        expect.objectContaining({ onSuccess: expect.any(Function) }),
      ),
    );
    const options = revokeMutate.mock.calls[0]?.[1] as { onSuccess: () => void };
    options.onSuccess();

    expect(forgetStudioMock).toHaveBeenCalledOnce();
  });

  it('disconnects without revoking anything', async () => {
    render(<MobileThisDeviceSection visibleRows={ROWS} />);

    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Disconnect' }));

    await vi.waitFor(() => expect(forgetStudioMock).toHaveBeenCalledOnce());
    expect(revokeMutate).not.toHaveBeenCalled();
  });

  it('signs out a password session before forgetting the Studio', async () => {
    setAuthToken('session-token');
    devicesState.data = [DEVICE];
    render(<MobileThisDeviceSection visibleRows={ROWS} />);

    expect(screen.getByText(/password session/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Sign out' }));

    await vi.waitFor(() => expect(logoutMock).toHaveBeenCalledOnce());
    expect(forgetStudioMock).toHaveBeenCalledOnce();
  });

  it('does not offer Unpair for a personal token that is not a mobile pairing', () => {
    setAuthToken('lofi_personal-secret');
    devicesState.data = [DEVICE];
    render(<MobileThisDeviceSection visibleRows={ROWS} />);

    expect(screen.getByText(/Personal API token/)).toBeTruthy();
    expect(screen.getByText(/not in the mobile pairing list/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Unpair' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Disconnect' })).toBeTruthy();
  });

  it('reports a failed pairing read without guessing', () => {
    devicesState.isError = true;
    render(<MobileThisDeviceSection visibleRows={ROWS} />);

    expect(screen.getByText(/Could not read this device’s pairing/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Unpair' })).toBeNull();
  });
});
