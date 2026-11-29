import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { clearStudioOrigin, setStudioOrigin } from '@/lib/studioOrigin';
import { ConnectionBanner } from './ConnectionBanner';

/**
 * The connected shell's only global failure surface.
 *
 * The rules pinned here: no Studio means no banner (the connect screen owns that state); a
 * failed `/health` names the address and offers Retry; a successful retry takes the banner
 * away. `intervalMs` is large so the test controls the checks.
 */
const ORIGIN = 'http://192.168.1.20:3001';
const fetchMock = vi.fn();

beforeEach(() => {
  installMemoryStorage();
  clearStudioOrigin();
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
  clearStudioOrigin();
});

describe('ConnectionBanner', () => {
  it('renders nothing before a Studio is connected', () => {
    render(<ConnectionBanner intervalMs={60_000} />);

    expect(screen.queryByRole('status')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('stays hidden while the Studio answers', async () => {
    setStudioOrigin(ORIGIN);
    fetchMock.mockResolvedValue({ ok: true });

    render(<ConnectionBanner intervalMs={60_000} />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('names the Studio when /health fails, then clears after a successful retry', async () => {
    setStudioOrigin(ORIGIN);
    fetchMock.mockResolvedValueOnce({ ok: false }).mockResolvedValue({ ok: true });

    render(<ConnectionBanner intervalMs={60_000} />);

    const banner = await screen.findByRole('status');
    expect(banner.textContent).toContain(ORIGIN);

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('checks again when the device comes back online', async () => {
    setStudioOrigin(ORIGIN);
    fetchMock.mockResolvedValue({ ok: true });
    render(<ConnectionBanner intervalMs={60_000} />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await act(async () => {
      await Promise.resolve();
    });

    window.dispatchEvent(new Event('online'));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });

  it('shows the banner as soon as the device reports offline', async () => {
    setStudioOrigin(ORIGIN);
    fetchMock.mockResolvedValue({ ok: true });
    render(<ConnectionBanner intervalMs={60_000} />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    window.dispatchEvent(new Event('offline'));

    expect(await screen.findByRole('status')).toBeTruthy();
  });
});
