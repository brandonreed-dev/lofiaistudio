import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { MobileHostInfo, MobilePairing } from '@lofiaistudio/shared';
import { apiFail, apiOk, http, installMsw, server } from '@/test/msw';
import { queryDefaults } from '@/lib/queryClient';
import { MobileSection } from './MobileSection';

/**
 * The Mobile card.
 *
 * Three states matter and each is something the user acts on: **reachable** (addresses + copy),
 * **refused** (the server's own sentence, and the button disabled rather than lying), and
 * **paired** (the token shown once with the steps). The card is also the only place the panel
 * prints a secret, so the test asserts it appears once and is not repeated in the steps.
 */
function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: queryDefaults });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const visibleRows = new Set(['mobile-host', 'mobile-pair']);

// MSW must be installed at the top level: `installMsw` registers the suite's lifecycle hooks, so
// calling it inside a test registers hooks that never run. Per-test differences use `server.use`.
installMsw(
  http.get('/api/mobile/host', () => apiOk(host())),
  http.get('/api/mobile/devices', () => apiOk([])),
);

function host(overrides: Partial<MobileHostInfo> = {}): MobileHostInfo {
  return {
    lanMode: true,
    port: 3001,
    addresses: ['192.168.1.20'],
    urls: ['http://192.168.1.20:3001'],
    pairable: true,
    ...overrides,
  };
}

describe('MobileSection', () => {
  it('lists the LAN address a device should open', async () => {
    render(<MobileSection visibleRows={visibleRows} />, { wrapper });

    expect(await screen.findByText('http://192.168.1.20:3001')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Pair a device' }).hasAttribute('disabled')).toBe(false);
  });

  it('prints the server’s reason and disables pairing when it cannot be paired', async () => {
    const reason = 'LAN access is off. Start the Studio with LOFIAISTUDIO_LAN=1 …';
    server.use(http.get('/api/mobile/host', () => apiOk(host({ lanMode: false, urls: [], pairable: false, reason }))));

    render(<MobileSection visibleRows={visibleRows} />, { wrapper });

    // The sentence appears twice by design: once where the address would be, once as the status.
    expect((await screen.findAllByText(reason)).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Pair a device' }).hasAttribute('disabled')).toBe(true);
  });

  it('shows a minted token once, with the steps and no copy of the token in them', async () => {
    const pairing: MobilePairing = { token: 'lofi_paired-token', label: 'Pixel', host: host() };
    server.use(http.post('/api/mobile/pair', () => apiOk(pairing, 201)));

    render(<MobileSection visibleRows={visibleRows} />, { wrapper });

    // The pair button stays disabled until the host read lands, so wait for the address first.
    expect(await screen.findByText('http://192.168.1.20:3001')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Pair a device' }));

    expect(await screen.findByText('lofi_paired-token')).toBeTruthy();
    expect(screen.getByText('Device paired')).toBeTruthy();
    // The steps name the device, and the token itself appears exactly once (in its field).
    expect(screen.getByText(/Pixel/)).toBeTruthy();
    expect(screen.getAllByText(/lofi_paired-token/)).toHaveLength(1);
  });

  it('surfaces a refusal instead of pretending the device paired', async () => {
    server.use(http.post('/api/mobile/pair', () => apiFail('Create an account first.', 400)));

    render(<MobileSection visibleRows={visibleRows} />, { wrapper });

    expect(await screen.findByText('http://192.168.1.20:3001')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Pair a device' }));

    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Create an account first'));
    expect(screen.queryByText('Device paired')).toBeNull();
  });
});
