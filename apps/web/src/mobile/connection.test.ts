import { describe, expect, it, vi } from 'vitest';
import { isStudioReachable } from './connection';

/**
 * The banner's liveness read.
 *
 * It must always use the **absolute** Studio URL (the shell's own origin is the bundle) and
 * must treat every failure — a 500, a CORS rejection, a dead socket — as unreachable rather
 * than throwing into React.
 */
describe('isStudioReachable', () => {
  it('reads /health on the configured origin', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true }));

    await expect(isStudioReachable('http://192.168.1.20:3001', fetchMock as unknown as typeof fetch)).resolves.toBe(
      true,
    );
    expect(fetchMock).toHaveBeenCalledWith('http://192.168.1.20:3001/health', { cache: 'no-store' });
  });

  it('is false for a non-ok answer', async () => {
    const fetchMock = vi.fn(async () => ({ ok: false }));

    await expect(isStudioReachable('http://192.168.1.20:3001', fetchMock as unknown as typeof fetch)).resolves.toBe(
      false,
    );
  });

  it('is false when the request cannot be made at all', async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error('offline');
    });

    await expect(isStudioReachable('http://192.168.1.20:3001', fetchMock as unknown as typeof fetch)).resolves.toBe(
      false,
    );
  });
});
