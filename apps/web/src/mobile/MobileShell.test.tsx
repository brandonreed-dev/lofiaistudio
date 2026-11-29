import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { AuthStatus } from '@lofiaistudio/shared';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { apiFail, apiOk, http, HttpResponse, installMsw, server } from '@/test/msw';
import { axeViolations, describeViolations } from '@/test/axe';
import { getAuthToken, registerAuthTokenSink } from '@/lib/authToken';
import { getStudioOrigin, setStudioOrigin } from '@/lib/studioOrigin';

// The connected app is the whole Studio. This test is about the gate, so it stops at the
// boundary: a null app and a router stub are enough to prove the gate handed over.
vi.mock('@/StudioApp', () => ({ StudioApp: () => null }));
vi.mock('@/routes/router', () => ({ createStudioRouter: () => ({}) }));

const { MobileShell } = await import('./MobileShell');

const ORIGIN = 'http://192.168.1.20:3001';
const STATUS: AuthStatus = {
  enabled: true,
  hasUsers: true,
  registrationOpen: false,
  passwordMinLength: 8,
  passwordRequireMix: false,
};

const HEALTH = http.get(`${ORIGIN}/health`, () => HttpResponse.json({ status: 'ok' }));
const AUTH = http.get(`${ORIGIN}/api/auth/status`, () => apiOk(STATUS));
installMsw(HEALTH, AUTH);

function addressField(): HTMLInputElement {
  return screen.getByLabelText('Studio address') as HTMLInputElement;
}

async function connect(address = ORIGIN, token = '') {
  fireEvent.change(addressField(), { target: { value: address } });
  if (token) fireEvent.change(screen.getByLabelText('Device token (optional)'), { target: { value: token } });
  fireEvent.click(screen.getByRole('button', { name: /connect/i }));
}

beforeEach(() => {
  installMemoryStorage();
  window.location.hash = '';
  registerAuthTokenSink(null);
});

describe('MobileShell', () => {
  it('renders the connect screen when there is no Studio, accessibly', async () => {
    render(<MobileShell />);

    expect(screen.getByRole('heading', { name: 'Connect to your Studio' })).toBeTruthy();
    expect(addressField()).toBeTruthy();

    const violations = await axeViolations(document.body);
    expect(describeViolations(violations)).toBe('');
  });

  it('tests without saving anything', async () => {
    render(<MobileShell />);

    fireEvent.change(addressField(), { target: { value: ORIGIN } });
    fireEvent.click(screen.getByRole('button', { name: /test/i }));

    await screen.findByText(/Connected to http:\/\/192\.168\.1\.20:3001/);
    expect(getStudioOrigin()).toBeNull();
  });

  it('connects without a token, saves the Studio and starts at /login', async () => {
    render(<MobileShell />);

    const address = ORIGIN.replace('http://', '');
    await connect(address);

    await waitFor(() => expect(getStudioOrigin()).toBe(ORIGIN));
    expect(getAuthToken()).toBeNull();
    expect(window.location.hash).toBe('#/login');
    expect(screen.queryByLabelText('Studio address')).toBeNull();
  });

  it('accepts a paired token and starts at the dashboard', async () => {
    const token = 'lofi_abcdefghijklmnop';
    server.use(http.get(`${ORIGIN}/api/auth/me`, () => apiOk({ id: 'user-1' })));

    render(<MobileShell />);
    await connect(ORIGIN, token);

    await waitFor(() => expect(getStudioOrigin()).toBe(ORIGIN));
    expect(getAuthToken()).toBe(token);
    expect(window.location.hash).toBe('#/dashboard');
  });

  it('names the account requirement instead of saving a Studio with no account', async () => {
    server.use(
      http.get(`${ORIGIN}/api/auth/status`, () =>
        apiOk({ ...STATUS, enabled: false, hasUsers: false, registrationOpen: true }),
      ),
    );

    render(<MobileShell />);
    await connect();

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('no account yet');
    expect(getStudioOrigin()).toBeNull();
    expect(window.location.hash).toBe('');
  });

  it('reports an address that is not an origin without saving it', async () => {
    render(<MobileShell />);
    await connect('http://studio.local/studio');

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('path prefix');
    expect(getStudioOrigin()).toBeNull();
  });

  it('reports a refused token before it is stored', async () => {
    server.use(http.get(`${ORIGIN}/api/auth/me`, () => apiFail('The token is unknown', 401)));

    render(<MobileShell />);
    await connect(ORIGIN, 'lofi_abcdefghijklmnop');

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('refused that token');
    expect(getStudioOrigin()).toBeNull();
    expect(getAuthToken()).toBeNull();
  });

  it('skips the gate when a Studio is already stored', () => {
    setStudioOrigin(ORIGIN);

    render(<MobileShell />);

    expect(screen.queryByLabelText('Studio address')).toBeNull();
  });
});
