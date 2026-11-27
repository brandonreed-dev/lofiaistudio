import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import type { AuthStatus } from '@lofiaistudio/shared';
import { AuthPage } from './AuthPage';
import { axeViolations, describeViolations } from '@/test/axe';

/**
 * The sign-in / create-account page.
 *
 * The rules worth pinning are the ones a future edit is likely to break: which
 * form is shown (registration is only offered while the server says it is open),
 * that submitting reaches the right store action with trimmed values, and that
 * the two query parameters the account menu depends on actually work.
 */
const h = vi.hoisted(() => ({
  state: {} as Record<string, unknown>,
}));

vi.mock('@/stores/authStore', () => ({
  useAuthStore: () => h.state,
}));

const OPEN: AuthStatus = {
  enabled: false,
  hasUsers: false,
  registrationOpen: true,
  passwordMinLength: 8,
  passwordRequireMix: false,
};
const CLOSED: AuthStatus = {
  enabled: true,
  hasUsers: true,
  registrationOpen: false,
  passwordMinLength: 8,
  passwordRequireMix: false,
};

function mount(entry: string) {
  const router = createMemoryRouter(
    [
      { path: '/login', element: <AuthPage /> },
      { path: '/dashboard', element: <div>dashboard</div> },
    ],
    { initialEntries: [entry] },
  );
  return render(<RouterProvider router={router} />);
}

beforeEach(() => {
  h.state = {
    initialized: true,
    status: OPEN,
    user: null,
    error: null,
    notice: null,
    knownAccounts: [],
    load: vi.fn(async () => {}),
    login: vi.fn(async () => {}),
    register: vi.fn(async () => {}),
    clearError: vi.fn(),
    clearNotice: vi.fn(),
  };
});

describe('AuthPage', () => {
  it('offers the create-account form while registration is open', () => {
    mount('/login');

    expect(screen.getByText(/Create the first account/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Create account/ })).toBeTruthy();
    expect(screen.getByText(/sign-in is off until you create an account/)).toBeTruthy();
  });

  it('registers with trimmed values and lands on the dashboard', async () => {
    mount('/login');

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: '  Ada Lovelace  ' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: ' ada@example.com ' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'password123' } });
    fireEvent.click(screen.getByRole('button', { name: /Create account/ }));

    await waitFor(() =>
      expect(h.state.register).toHaveBeenCalledWith('Ada Lovelace', 'ada@example.com', 'password123'),
    );
    expect(await screen.findByText('dashboard')).toBeTruthy();
  });

  it('falls back to sign-in once registration is closed, with the reason shown', () => {
    h.state = { ...h.state, status: CLOSED };
    mount('/login');

    expect(screen.getByRole('button', { name: /Sign in/ })).toBeTruthy();
    expect(screen.queryByLabelText('Name')).toBeNull();
    expect(screen.getByText(/Registration is closed/)).toBeTruthy();
    // The mode toggle would offer a form the server refuses.
    expect(screen.queryByRole('button', { name: /Create a new account/ })).toBeNull();
  });

  it('signs in through the store action', async () => {
    h.state = { ...h.state, status: CLOSED };
    mount('/login');

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'ada@example.com' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'password123' } });
    fireEvent.click(screen.getByRole('button', { name: /Sign in/ }));

    await waitFor(() => expect(h.state.login).toHaveBeenCalledWith('ada@example.com', 'password123'));
  });

  it('prefills the address from ?email=', () => {
    h.state = { ...h.state, status: CLOSED };
    mount('/login?email=ada%40example.com');

    expect((screen.getByLabelText('Email') as HTMLInputElement).value).toBe('ada@example.com');
  });

  it('lists the remembered accounts for ?switch=1 and hands the choice to the form', () => {
    h.state = {
      ...h.state,
      status: CLOSED,
      knownAccounts: [{ email: 'ada@example.com', name: 'Ada', lastUsedAt: '2026-01-01T00:00:00.000Z' }],
    };
    mount('/login?switch=1');

    expect(screen.getByText('Switch user')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /ada@example\.com/ }));

    expect((screen.getByLabelText('Email') as HTMLInputElement).value).toBe('ada@example.com');
    // Choosing an account is a sign-in, not a registration.
    expect(screen.getByRole('button', { name: /Sign in/ })).toBeTruthy();
  });

  it('hides the remembered accounts when the page was not opened for switching', () => {
    h.state = {
      ...h.state,
      knownAccounts: [{ email: 'ada@example.com', name: 'Ada', lastUsedAt: '2026-01-01T00:00:00.000Z' }],
    };
    mount('/login');

    expect(screen.queryByText('Switch user')).toBeNull();
  });

  it('shows the success notice and a way back to the Studio when sign-in is off', () => {
    h.state = {
      ...h.state,
      // An owner already exists; this is the deliberate auth-off case, not first-run setup.
      status: { ...OPEN, hasUsers: true },
      notice: 'Password changed. Sign in again with your new password.',
    };
    mount('/login');

    expect(screen.getByText(/Password changed/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Back to the Studio/ }));

    return waitFor(() => expect(screen.getByText('dashboard')).toBeTruthy());
  });

  it('has no way back before the first account exists', () => {
    mount('/login');

    expect(screen.getByText(/This is the first run/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Back to the Studio/ })).toBeNull();
  });

  it('surfaces a store error instead of failing silently', () => {
    h.state = { ...h.state, error: 'Invalid email or password' };
    mount('/login');

    expect(screen.getByText('Invalid email or password')).toBeTruthy();
  });

  it('does not offer a way back while sign-in is enforced', () => {
    h.state = { ...h.state, status: CLOSED };
    mount('/login');

    expect(screen.queryByRole('button', { name: /Back to the Studio/ })).toBeNull();
  });

  it('has no accessibility violations', async () => {
    mount('/login?switch=1');

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
