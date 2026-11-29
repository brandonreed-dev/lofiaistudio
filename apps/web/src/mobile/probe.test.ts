import { describe, expect, it } from 'vitest';
import type { AuthStatus } from '@lofiaistudio/shared';
import { apiFail, apiOk, http, HttpResponse, installMsw, server } from '@/test/msw';
import { probeStudio } from './probe';

/**
 * The connect screen's three reads.
 *
 * The probe must never throw: every failure is a sentence the card can show. It also must
 * not check a token against a Studio that has no account (there is nothing to check it
 * against), which is why the no-users case has no `/api/auth/me` handler — an unexpected
 * request would fail the test file's MSW listener.
 */
const ORIGIN = 'http://192.168.1.20:3001';
const TOKEN = 'lofi_abcdefghijklmnop';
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

describe('probeStudio', () => {
  it('normalises the address and reports a ready Studio', async () => {
    await expect(probeStudio('192.168.1.20:3001')).resolves.toEqual({
      ok: true,
      origin: ORIGIN,
      health: true,
      status: STATUS,
    });
  });

  it('refuses an address that is not an origin without making a request', async () => {
    const result = await probeStudio('http://studio.local/studio');

    expect(result.ok).toBe(false);
    expect(result.error).toContain('path prefix');
  });

  it('reports an unreachable host in terms of the address it tried', async () => {
    server.use(http.get(`${ORIGIN}/health`, () => HttpResponse.error()));

    const result = await probeStudio('192.168.1.20:3001');

    expect(result).toMatchObject({ ok: false, origin: ORIGIN, health: false });
    expect(result.error).toContain(ORIGIN);
  });

  it('reports a health endpoint that answers with an error', async () => {
    server.use(http.get(`${ORIGIN}/health`, () => new HttpResponse(null, { status: 503 })));

    const result = await probeStudio('192.168.1.20:3001');

    expect(result).toMatchObject({ ok: false, health: false });
    expect(result.error).toContain('503');
  });

  it('reports a Studio that answers /health but not /api/auth/status', async () => {
    server.use(http.get(`${ORIGIN}/api/auth/status`, () => apiFail('not a Studio', 500)));

    const result = await probeStudio('192.168.1.20:3001');

    expect(result).toMatchObject({ ok: false, health: true });
    expect(result.error).toBe('not a Studio');
  });

  it('reports a non-JSON status answer', async () => {
    server.use(http.get(`${ORIGIN}/api/auth/status`, () => new HttpResponse('nope', { status: 200 })));

    const result = await probeStudio('192.168.1.20:3001');

    expect(result.ok).toBe(false);
    expect(result.error).toContain('not with JSON');
  });

  it('accepts a token the Studio confirms', async () => {
    server.use(
      http.get(`${ORIGIN}/api/auth/me`, ({ request }) =>
        request.headers.get('authorization') === `Bearer ${TOKEN}`
          ? apiOk({ id: 'user-1' })
          : apiFail('bad token', 401),
      ),
    );

    await expect(probeStudio('192.168.1.20:3001', TOKEN)).resolves.toMatchObject({
      ok: true,
      origin: ORIGIN,
      status: STATUS,
    });
  });

  it('reports a token the Studio refuses, before it is saved', async () => {
    server.use(http.get(`${ORIGIN}/api/auth/me`, () => apiFail('The token is unknown', 401)));

    const result = await probeStudio('192.168.1.20:3001', TOKEN);

    expect(result).toMatchObject({ ok: false, health: true });
    expect(result.error).toContain('refused that token');
    expect(result.error).toContain('The token is unknown');
  });

  it('does not check a token against a Studio with no account', async () => {
    server.use(
      http.get(`${ORIGIN}/api/auth/status`, () =>
        apiOk({ ...STATUS, enabled: false, hasUsers: false, registrationOpen: true }),
      ),
    );

    // No `/api/auth/me` handler on purpose: an unexpected request fails the test file.
    await expect(probeStudio('192.168.1.20:3001', TOKEN)).resolves.toMatchObject({
      ok: true,
      origin: ORIGIN,
    });
  });
});
