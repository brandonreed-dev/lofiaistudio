import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { AccountMenu } from './AccountMenu';
import { axeViolations, describeViolations } from '@/test/axe';

/**
 * The sidebar's account menu.
 *
 * The behaviour worth pinning is the honest one: switching users signs out
 * first, sign-out ends the session, and the admin-only entry is hidden for a
 * non-admin. The menu is opened with the keyboard (ArrowDown) rather than a
 * pointer event, because Radix's trigger listens for `pointerdown` and jsdom's
 * PointerEvent support is the flakiest part of the interaction.
 */
const h = vi.hoisted(() => ({
  auth: {} as Record<string, unknown>,
  pushToast: vi.fn(),
}));

vi.mock('@/stores', () => ({
  useAppStore: () => ({ executionMode: 'local' }),
}));

vi.mock('@/stores/authStore', () => ({
  useAuthStore: () => h.auth,
}));

vi.mock('@/stores/orchestrationStore', () => ({
  useOrchestrationStore: () => ({ pushToast: h.pushToast }),
}));

const OWNER = {
  id: 'u1',
  email: 'ada@example.com',
  name: 'Ada Lovelace',
  role: 'owner' as const,
  status: 'active' as const,
  hasPassword: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

function mount() {
  const router = createMemoryRouter(
    [
      { path: '/', element: <AccountMenu collapsed={false} /> },
      { path: '/login', element: <div>login page</div> },
      { path: '/users', element: <div>users page</div> },
    ],
    { initialEntries: ['/'] },
  );
  return render(<RouterProvider router={router} />);
}

function openMenu() {
  fireEvent.keyDown(screen.getByRole('button', { name: /Account menu/ }), { key: 'ArrowDown' });
}

beforeEach(() => {
  h.pushToast.mockClear();
  h.auth = {
    user: null,
    knownAccounts: [],
    logout: vi.fn(async () => {}),
  };
});

describe('AccountMenu', () => {
  it('names the trigger after the signed-in user', () => {
    h.auth = { ...h.auth, user: OWNER };
    mount();

    expect(screen.getByRole('button', { name: /Account menu — Ada Lovelace/ })).toBeTruthy();
    expect(screen.getByText('Ada Lovelace')).toBeTruthy();
  });

  it('falls back to the studio name when nobody is signed in', () => {
    mount();

    expect(screen.getByRole('button', { name: /Account menu — Brandon's Studio/ })).toBeTruthy();
  });

  it('offers sign-in and create-account when signed out, and no sign-out', () => {
    mount();
    openMenu();

    expect(screen.getByText('Create account')).toBeTruthy();
    expect(screen.getByText('Sign in')).toBeTruthy();
    expect(screen.queryByText('Sign out')).toBeNull();
    expect(screen.getByText(/No account — this Studio is open/)).toBeTruthy();
  });

  it('offers the account actions when signed in', () => {
    h.auth = {
      ...h.auth,
      user: OWNER,
      knownAccounts: [{ email: 'rosie@example.com', name: 'Rosie', lastUsedAt: '2026-01-01T00:00:00.000Z' }],
    };
    mount();
    openMenu();

    expect(screen.getByText('Switch user…')).toBeTruthy();
    expect(screen.getByText('Users & Roles')).toBeTruthy();
    expect(screen.getByText('Change password…')).toBeTruthy();
    expect(screen.getByText('Sign out')).toBeTruthy();
    expect(screen.getByText('ada@example.com')).toBeTruthy();
  });

  it('says switching signs out first, because that is what it does', () => {
    h.auth = { ...h.auth, user: OWNER, knownAccounts: [] };
    mount();
    openMenu();

    expect(screen.getByText(/No other account remembered yet/)).toBeTruthy();
  });

  it('hides Users & Roles from a non-admin', () => {
    h.auth = { ...h.auth, user: { ...OWNER, role: 'member' } };
    mount();
    openMenu();

    expect(screen.queryByText('Users & Roles')).toBeNull();
  });

  it('hides Change password for an account without a local password', () => {
    h.auth = { ...h.auth, user: { ...OWNER, hasPassword: false } };
    mount();
    openMenu();

    expect(screen.queryByText('Change password…')).toBeNull();
  });

  it('signs out and lands on the sign-in page', async () => {
    h.auth = { ...h.auth, user: OWNER };
    mount();
    openMenu();

    fireEvent.click(screen.getByText('Sign out'));

    await waitFor(() => expect(h.auth.logout).toHaveBeenCalled());
    expect(await screen.findByText('login page')).toBeTruthy();
  });

  it('switches users by signing out first, then opening the account list', async () => {
    h.auth = {
      ...h.auth,
      user: OWNER,
      knownAccounts: [{ email: 'rosie@example.com', name: 'Rosie', lastUsedAt: '2026-01-01T00:00:00.000Z' }],
    };
    mount();
    openMenu();

    fireEvent.click(screen.getByText('Switch user…'));

    await waitFor(() => expect(h.auth.logout).toHaveBeenCalled());
    expect(h.pushToast).toHaveBeenCalledWith(expect.stringMatching(/Signed out/));
  });

  it('navigates to the Users panel', async () => {
    h.auth = { ...h.auth, user: OWNER };
    mount();
    openMenu();

    fireEvent.click(screen.getByText('Users & Roles'));

    expect(await screen.findByText('users page')).toBeTruthy();
  });

  it('opens the change-password dialog from the menu', async () => {
    h.auth = { ...h.auth, user: OWNER, error: null, changePassword: vi.fn(async () => {}) };
    mount();
    openMenu();

    fireEvent.click(screen.getByText('Change password…'));

    expect(await screen.findByLabelText('Current password')).toBeTruthy();
    expect(screen.getByLabelText('New password')).toBeTruthy();
    expect(screen.getByLabelText('Confirm new password')).toBeTruthy();
  });

  it('has no accessibility violations with the menu open', async () => {
    h.auth = { ...h.auth, user: OWNER, knownAccounts: [] };
    mount();
    openMenu();

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
