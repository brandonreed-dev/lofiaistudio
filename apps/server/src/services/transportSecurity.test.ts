import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import {
  allowedHostnames,
  allowedOrigins,
  bindHost,
  headerToken,
  hostnameOf,
  isHostAllowed,
  isOriginAllowed,
  isStaticMediaRequest,
  lanModeEnabled,
  launchToken,
  launchTokenIsConfigured,
  normalisedRequestPath,
  tokenMatches,
  transportSecurity,
  TRANSPORT_TOKEN_HEADER,
  TRANSPORT_TOKEN_QUERY,
} from './transportSecurity.js';
import { MOBILE_ORIGINS_ENV } from './mobileOrigins.js';

/**
 * Localhost transport security.
 *
 * The API is reachable by any page the user visits, so these are the controls that
 * stand between a random website and the server's file, skill and code endpoints:
 * a per-launch token, a `Host` allowlist (DNS rebinding) and an `Origin` allowlist
 * (cross-site requests). Each is pinned here, along with the two deliberate
 * exemptions (`/health` and media under `/api/files`).
 */
const ORIGINAL_ENV = { ...process.env };

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
});

/** Minimal app: the guard plus three routes, one of which serves "media". */
function guardedApp(options: Parameters<typeof transportSecurity>[0] = {}) {
  const app = express();
  app.use(transportSecurity(options));
  app.get('/health', (_req, res) => res.json({ status: 'ok' }));
  app.get('/api/files/lofiaistudio/images/a.png', (_req, res) => res.send('media'));
  app.get('/api/settings', (_req, res) => res.json({ success: true }));
  return app;
}

describe('launch token', () => {
  it('uses LOFIAISTUDIO_LAUNCH_TOKEN when the launcher set one', () => {
    process.env.LOFIAISTUDIO_LAUNCH_TOKEN = 'launcher-token';
    expect(launchToken()).toBe('launcher-token');
    expect(launchTokenIsConfigured()).toBe(true);
  });

  it('generates one per process when unset, and keeps it stable', () => {
    delete process.env.LOFIAISTUDIO_LAUNCH_TOKEN;
    const first = launchToken();
    expect(first).not.toBe('');
    expect(launchToken()).toBe(first);
    expect(launchTokenIsConfigured()).toBe(false);
  });

  it('matches exactly, and rejects missing, empty and near-miss values', () => {
    process.env.LOFIAISTUDIO_LAUNCH_TOKEN = 'the-token';
    expect(tokenMatches('the-token')).toBe(true);
    expect(tokenMatches('the-token ')).toBe(false);
    expect(tokenMatches('the-toke')).toBe(false);
    expect(tokenMatches('')).toBe(false);
    expect(tokenMatches(undefined)).toBe(false);
  });

  it('reads the token from the header only, never the query string', () => {
    process.env.LOFIAISTUDIO_LAUNCH_TOKEN = 'the-token';
    const withHeader = { headers: { [TRANSPORT_TOKEN_HEADER]: 'the-token' } };
    const withQuery = { headers: {}, query: { [TRANSPORT_TOKEN_QUERY]: 'the-token' } };

    expect(headerToken(withHeader as never)).toBe('the-token');
    expect(headerToken(withQuery as never)).toBeUndefined();
  });
});

describe('host and origin allowlists', () => {
  it('strips the port, and handles IPv6 brackets', () => {
    expect(hostnameOf('127.0.0.1:3001')).toBe('127.0.0.1');
    expect(hostnameOf('LocalHost:5173')).toBe('localhost');
    expect(hostnameOf('[::1]:3001')).toBe('[::1]');
  });

  it('accepts this machine and the app origins, and nothing else', () => {
    expect(isHostAllowed('127.0.0.1:3001')).toBe(true);
    expect(isHostAllowed('localhost:5173')).toBe(true);
    expect(isHostAllowed('[::1]:3001')).toBe(true);
    expect(isHostAllowed('evil.example.com')).toBe(false);
    expect(isHostAllowed(undefined)).toBe(false);
  });

  it('takes extra hostnames from LOFIAISTUDIO_ALLOWED_HOSTS', () => {
    process.env.LOFIAISTUDIO_ALLOWED_HOSTS = 'studio.lan, other.lan';
    expect(allowedHostnames().has('studio.lan')).toBe(true);
    expect(isHostAllowed('studio.lan:3001')).toBe(true);
    expect(isHostAllowed('other.lan')).toBe(true);
  });

  it('allows the app origins and requests without an Origin, but no other site', () => {
    expect(isOriginAllowed(undefined)).toBe(true);
    expect(isOriginAllowed('http://localhost:5173')).toBe(true);
    expect(allowedOrigins().size).toBeGreaterThan(0);
    expect(isOriginAllowed('https://evil.example.com')).toBe(false);
  });

  it('includes the native app shell origins, compared as raw strings', () => {
    // A WebView's Origin is `capacitor://localhost` (iOS) or `https://localhost` (Android).
    // `new URL('capacitor://localhost').origin` is `'null'`, so this list must not be built
    // through `URL.origin` — the header would never match.
    expect(isOriginAllowed('capacitor://localhost')).toBe(true);
    expect(isOriginAllowed('https://localhost')).toBe(true);
    expect(allowedOrigins().has('capacitor://localhost')).toBe(true);
    expect(new URL('capacitor://localhost').origin).toBe('null');
  });

  it('lets LOFIAISTUDIO_MOBILE_ORIGINS replace the list, and `none` disable it', () => {
    process.env[MOBILE_ORIGINS_ENV] = 'http://192.168.1.20:5173';
    expect(isOriginAllowed('http://192.168.1.20:5173')).toBe(true);
    expect(isOriginAllowed('capacitor://localhost')).toBe(false);

    process.env[MOBILE_ORIGINS_ENV] = 'none';
    expect(isOriginAllowed('capacitor://localhost')).toBe(false);
    // A missing Origin is still allowed for non-browser clients.
    expect(isOriginAllowed(undefined)).toBe(true);
  });
});

describe('LAN mode', () => {
  it('is off by default: loopback bind, host checks active', () => {
    delete process.env.LOFIAISTUDIO_LAN;
    expect(lanModeEnabled()).toBe(false);
    expect(bindHost()).toBe('127.0.0.1');
    expect(isHostAllowed('evil.example.com')).toBe(false);
    expect(isOriginAllowed('https://evil.example.com')).toBe(false);
  });

  it('binds every interface and relaxes the allowlists when opted in', () => {
    process.env.LOFIAISTUDIO_LAN = '1';
    expect(lanModeEnabled()).toBe(true);
    expect(bindHost()).toBe('0.0.0.0');
    expect(isHostAllowed('192.168.1.20:3001')).toBe(true);
    expect(isOriginAllowed('http://192.168.1.20:5173')).toBe(true);
  });
});
describe('transportSecurity middleware', () => {
  it('rejects an API request with no token', async () => {
    process.env.LOFIAISTUDIO_LAUNCH_TOKEN = 'the-token';
    const res = await request(guardedApp()).get('/api/settings');
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
  });

  it('accepts an API request that presents the token', async () => {
    process.env.LOFIAISTUDIO_LAUNCH_TOKEN = 'the-token';
    const res = await request(guardedApp()).get('/api/settings').set(TRANSPORT_TOKEN_HEADER, 'the-token');
    expect(res.status).toBe(200);
  });

  it('accepts a live device credential in place of the launch token, and only when the mount says so', async () => {
    // A paired phone has no launcher token — it holds a session or a `lofi_` token. The
    // transport module stays pure, so the *mount* decides what a device credential is; this
    // pins that the hook is consulted only after the launcher token fails, and that a refusing
    // hook leaves the gate closed.
    process.env.LOFIAISTUDIO_LAUNCH_TOKEN = 'the-token';
    const accepting = guardedApp({
      acceptsDeviceCredential: (req) => req.headers.authorization === 'Bearer lofi_device',
    });
    const refusing = guardedApp({ acceptsDeviceCredential: () => false });

    const withDevice = await request(accepting).get('/api/settings').set('Authorization', 'Bearer lofi_device');
    const wrongDevice = await request(accepting).get('/api/settings').set('Authorization', 'Bearer lofi_other');
    const refused = await request(refusing).get('/api/settings').set('Authorization', 'Bearer lofi_device');

    expect(withDevice.status).toBe(200);
    expect(wrongDevice.status).toBe(401);
    expect(refused.status).toBe(401);
    expect(refused.body.error).toBe('Missing or invalid launch token or device credential');
  });

  it('rejects a spoofed Host, which is what DNS rebinding looks like', async () => {
    process.env.LOFIAISTUDIO_LAUNCH_TOKEN = 'the-token';
    const res = await request(guardedApp())
      .get('/api/settings')
      .set('Host', 'evil.example.com')
      .set(TRANSPORT_TOKEN_HEADER, 'the-token');
    expect(res.status).toBe(403);
    expect(String(res.body.error)).toContain('Host not allowed');
  });

  it('rejects a cross-site Origin even with a valid token', async () => {
    process.env.LOFIAISTUDIO_LAUNCH_TOKEN = 'the-token';
    const res = await request(guardedApp())
      .get('/api/settings')
      .set('Origin', 'https://evil.example.com')
      .set(TRANSPORT_TOKEN_HEADER, 'the-token');
    expect(res.status).toBe(403);
    expect(String(res.body.error)).toContain('Origin not allowed');
  });

  it('accepts the native app shell origin with a token', async () => {
    process.env.LOFIAISTUDIO_LAUNCH_TOKEN = 'the-token';
    const res = await request(guardedApp())
      .get('/api/settings')
      .set('Origin', 'capacitor://localhost')
      .set(TRANSPORT_TOKEN_HEADER, 'the-token');
    expect(res.status).toBe(200);
  });

  it('lets a CORS preflight through without a credential, while the real request still needs one', async () => {
    process.env.LOFIAISTUDIO_LAUNCH_TOKEN = 'the-token';
    const app = guardedApp();

    const preflight = await request(app).options('/api/settings').set('Origin', 'capacitor://localhost');
    const real = await request(app).get('/api/settings').set('Origin', 'capacitor://localhost');

    // A preflight carries no credential by design; `apiCors` answers it before this gate in
    // the real app, and this keeps a directly-mounted guard from 401ing the question.
    expect(preflight.status).not.toBe(401);
    expect(real.status).toBe(401);
  });

  it('leaves /health open so a supervisor can probe it', async () => {
    process.env.LOFIAISTUDIO_LAUNCH_TOKEN = 'the-token';
    const res = await request(guardedApp()).get('/health');
    expect(res.status).toBe(200);
  });

  it('leaves the credential-establishing auth routes open, and nothing else', async () => {
    // A phone has no launcher token before it signs in, so the sign-in path cannot require one.
    // Registration is deliberately *not* exempt: the owner account is created by the machine's
    // own browser, and an open register would let any page claim a fresh install.
    process.env.LOFIAISTUDIO_LAUNCH_TOKEN = 'the-token';
    const app = guardedApp();
    app.get('/api/auth/status', (_req, res) => res.json({ success: true }));
    app.post('/api/auth/login', (_req, res) => res.json({ success: true }));
    app.post('/api/auth/password/reset/request', (_req, res) => res.json({ success: true }));
    app.post('/api/auth/password/reset/confirm', (_req, res) => res.json({ success: true }));
    app.post('/api/auth/register', (_req, res) => res.json({ success: true }));
    app.get('/api/auth/me', (_req, res) => res.json({ success: true }));

    expect((await request(app).get('/api/auth/status')).status).toBe(200);
    expect((await request(app).post('/api/auth/login')).status).toBe(200);
    expect((await request(app).post('/api/auth/password/reset/request')).status).toBe(200);
    expect((await request(app).post('/api/auth/password/reset/confirm')).status).toBe(200);
    // Gated, on purpose.
    expect((await request(app).post('/api/auth/register')).status).toBe(401);
    // And an authenticated read is still gated — it will be accepted by the device-credential
    // hook in the real mount, never by an exemption.
    expect((await request(app).get('/api/auth/me')).status).toBe(401);
  });

  it('leaves media open (no header possible), but not to cross-site loads', async () => {
    process.env.LOFIAISTUDIO_LAUNCH_TOKEN = 'the-token';
    const app = guardedApp();
    const media = '/api/files/lofiaistudio/images/a.png';

    expect((await request(app).get(media)).status).toBe(200);
    expect((await request(app).get(media).set('Sec-Fetch-Site', 'same-origin')).status).toBe(200);

    const crossSite = await request(app).get(media).set('Sec-Fetch-Site', 'cross-site');
    expect(crossSite.status).toBe(403);
  });

  it('allows a cross-site media load from the native shell, and nothing else', async () => {
    process.env.LOFIAISTUDIO_LAUNCH_TOKEN = 'the-token';
    const app = guardedApp();
    const media = '/api/files/lofiaistudio/images/a.png';

    // The shell's WebView is cross-origin; its media elements set `crossOrigin`, so the
    // request carries the shell's Origin and is allowed to display the file.
    const shell = await request(app)
      .get(media)
      .set('Sec-Fetch-Site', 'cross-site')
      .set('Origin', 'capacitor://localhost');
    expect(shell.status).toBe(200);

    // A web page's cross-site load has no shell Origin, so it is still refused.
    const page = await request(app)
      .get(media)
      .set('Sec-Fetch-Site', 'cross-site')
      .set('Origin', 'https://evil.example.com');
    expect(page.status).toBe(403);

    const noOrigin = await request(app).get(media).set('Sec-Fetch-Site', 'cross-site');
    expect(noOrigin.status).toBe(403);

    // …and the allowance follows the configured list, so an operator can close it.
    process.env[MOBILE_ORIGINS_ENV] = 'none';
    const disabled = await request(app)
      .get(media)
      .set('Sec-Fetch-Site', 'cross-site')
      .set('Origin', 'capacitor://localhost');
    expect(disabled.status).toBe(403);
  });

  it('does not require the token when mounted with requireToken: false', async () => {
    process.env.LOFIAISTUDIO_LAUNCH_TOKEN = 'the-token';
    const res = await request(guardedApp({ requireToken: false })).get('/api/settings');
    expect(res.status).toBe(200);
  });
});

describe('isStaticMediaRequest', () => {
  it('recognises both the mounted and unmounted spellings', () => {
    expect(isStaticMediaRequest({ originalUrl: '/api/files/comfyui/a.png' } as never)).toBe(true);
    expect(isStaticMediaRequest({ url: '/files/unsloth/a.mp4' } as never)).toBe(true);
    expect(isStaticMediaRequest({ originalUrl: '/api/settings' } as never)).toBe(false);
  });
});

describe('the webhook trigger exemption is one path, and nothing else', () => {
  /**
   * An app with the real guard and the two routes that matter.
   *
   * The trigger is the only externally-callable endpoint (S-11), so the property to pin is
   * that the exemption is *narrow*: closing it must break the trigger, and widening it by a
   * character must open something else.
   */
  function webhookApp() {
    const app = express();
    app.use(express.json());
    app.use(transportSecurity());
    app.post('/api/webhooks/trigger/:token', (_req, res) => res.json({ success: true }));
    app.get('/api/users', (_req, res) => res.json({ success: true }));
    return app;
  }

  it('lets an external caller fire a webhook with no launch token at all', async () => {
    // A third-party tool cannot know a secret minted per launch; the webhook's own token is
    // the credential, and the Host/Origin allowlists still apply.
    const res = await request(webhookApp()).post('/api/webhooks/trigger/abc123').send({ a: 1 });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true });
  });

  it('still requires the token for the rest of the API', async () => {
    await request(webhookApp()).get('/api/users').expect(401);
    // The mount itself is not exempt — only a path **inside** it is.
    await request(webhookApp()).post('/api/webhooks/trigger').send({}).expect(401);
  });

  it('refuses a traversal and an encoded traversal that would borrow the prefix', async () => {
    // The exemption is a prefix, so the check runs on a normalised path. Without that,
    // `/api/webhooks/trigger/../users` would read as "inside the trigger route".
    await request(webhookApp()).get('/api/webhooks/trigger/../users').expect(401);
    await request(webhookApp()).get('/api/webhooks/trigger/%2e%2e%2fusers').expect(401);
  });

  it('normalises a path before deciding (unit)', () => {
    const fake = (url: string) => normalisedRequestPath({ originalUrl: url } as never);

    expect(fake('/api/webhooks/trigger/abc')).toBe('/api/webhooks/trigger/abc');
    expect(fake('/api/./webhooks/../webhooks/trigger/abc?x=1')).toBe('/api/webhooks/trigger/abc');
    expect(fake('/api/webhooks/trigger/a%20b')).toBe('/api/webhooks/trigger/a b');
    // A malformed escape is left alone rather than throwing.
    expect(fake('/api/files/%E0%A4%A')).toBe('/api/files/%E0%A4%A');
  });
});
