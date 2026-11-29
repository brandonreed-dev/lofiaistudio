/**
 * Native-app origin smoke.
 *
 * Drives the server the way a Capacitor shell does: a **cross-origin** HTTP client at
 * `capacitor://localhost` (iOS) or `https://localhost` (Android), holding a `lofi_` device
 * token and no launcher token.
 *
 * It deliberately runs **without** `LOFIAISTUDIO_LAN`: LAN mode relaxes the host/origin
 * allowlists, which would make every check below pass for the wrong reason. The point of
 * this smoke is the allowlist itself, plus the CORS ordering that lets a preflight through
 * before the credential gate.
 *
 * Self-hosting by default, like `mobile-smoke.mjs`: it boots the built server against a
 * temp config dir. Build the server first (`npm run build -w @lofiaistudio/server`), or
 * point `SMOKE_BASE` at a server you started yourself.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const LAUNCH = 'capacitor-smoke-launch-token';
const external = process.env.SMOKE_BASE;
const PORT = Number(process.env.SMOKE_PORT ?? 3993);
const BASE = external ?? `http://127.0.0.1:${PORT}`;

const IOS_ORIGIN = 'capacitor://localhost';
const ANDROID_ORIGIN = 'https://localhost';
const EVIL_ORIGIN = 'https://evil.example';
const MAX_AGE = '600';

let server;
let configDir;

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

async function waitForHealth() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const res = await fetch(`${BASE}/health`);
      if (res.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`server did not answer ${BASE}/health`);
}

async function startServer() {
  if (external) return;

  const entry = join(repoRoot, 'apps', 'server', 'dist', 'index.js');
  if (!existsSync(entry)) {
    throw new Error(`Build the server first: npm run build -w @lofiaistudio/server (missing ${entry})`);
  }

  configDir = mkdtempSync(join(tmpdir(), 'lofi-capacitor-smoke-'));
  // The static media mount exists only when the directory does at boot, so the probe file is
  // written before the child starts. This is what lets the smoke prove the media allowance.
  mkdirSync(join(configDir, 'outputs'), { recursive: true });
  writeFileSync(join(configDir, 'outputs', 'probe.txt'), 'served');
  server = spawn(process.execPath, [entry], {
    cwd: repoRoot,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      VITEST: '',
      PORT: String(PORT),
      LOFIAISTUDIO_LAUNCH_TOKEN: LAUNCH,
      // Empty means "the two WebView defaults" (see services/mobileOrigins.ts).
      LOFIAISTUDIO_MOBILE_ORIGINS: '',
      // Off on purpose: this smoke is about the allowlist, which LAN mode relaxes.
      LOFIAISTUDIO_LAN: '',
      LOFIAISTUDIO_CONFIG_DIR: configDir,
      // No web build is needed for this surface, and an empty value skips serveWeb.
      LOFIAISTUDIO_WEB_DIR: '',
      LOFIAISTUDIO_DISABLE_RATE_LIMIT: '1',
    },
    stdio: 'ignore',
  });

  // A server that failed to start must fail the smoke, not be papered over by whatever else
  // is listening on the port (EADDRINUSE was exactly that in the other smoke).
  const exited = new Promise((_, reject) => {
    server.on('exit', (code) => reject(new Error(`server exited with code ${code} before answering`)));
  });
  await Promise.race([waitForHealth(), exited]);
}

async function call(path, { method = 'GET', token, body, origin, launch = false } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  if (origin) headers.Origin = origin;
  if (launch) headers['x-lofi-studio-token'] = LAUNCH;

  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  let json;
  try {
    json = await res.json();
  } catch {
    json = undefined;
  }
  return { status: res.status, body: json, headers: res.headers };
}

function preflight(origin) {
  return fetch(`${BASE}/api/models/text`, {
    method: 'OPTIONS',
    headers: {
      Origin: origin,
      'Access-Control-Request-Method': 'GET',
      'Access-Control-Request-Headers': 'authorization',
    },
  });
}

function openSocket(query, origin) {
  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws${query}`, origin ? { origin } : undefined);
    let settled = false;
    const finish = (outcome) => {
      if (settled) return;
      settled = true;
      try {
        ws.close();
      } catch {
        /* already closed */
      }
      resolve(outcome);
    };
    // The server refuses an upgrade it does not accept by closing right after the
    // handshake, so 'open' alone is not acceptance; surviving the grace window is.
    ws.on('close', (code) => finish(String(code)));
    ws.on('error', () => finish('error'));
    ws.on('open', () => setTimeout(() => finish('open'), 250));
  });
}

await startServer();

const health = await call('/health');
check('health answers', health.status === 200);

const creds = { name: 'Owner', email: 'owner@example.test', password: 'Smoke-Test-Passw0rd!' };
const register = await call('/api/auth/register', { method: 'POST', body: creds, launch: true });
check('register (on the machine, with the launcher token)', register.status === 201, `status ${register.status}`);
const session = register.body?.data?.token;
const userId = register.body?.data?.user?.id;
check('register returns a session and a user id', Boolean(session && userId));

// The same kind of credential pairing mints: a write-scoped personal token. A `read` token
// is refused a socket, so the shell's credential has to be write-scoped.
const minted = await call(`/api/users/${userId}/tokens`, {
  method: 'POST',
  token: session,
  body: { name: 'Capacitor smoke', scopes: ['read', 'write'] },
  launch: true,
});
const device = minted.body?.data?.token;
check('mint a write-scoped device token', minted.status === 200 && Boolean(device), `status ${minted.status}`);
check('the device token is a lofi_ token', typeof device === 'string' && device.startsWith('lofi_'));

// ── Preflight: no credential, answered before the gate ───────────────────────────────────
for (const [label, origin] of [
  ['iOS', IOS_ORIGIN],
  ['Android', ANDROID_ORIGIN],
]) {
  const response = await preflight(origin);
  check(`preflight from the ${label} shell origin is answered`, response.status === 204, `status ${response.status}`);
  check(
    `…and reflects ${origin} exactly`,
    response.headers.get('access-control-allow-origin') === origin,
    response.headers.get('access-control-allow-origin') ?? 'missing',
  );
  check(
    '…and permits the Authorization header',
    (response.headers.get('access-control-allow-headers') ?? '').toLowerCase().includes('authorization'),
    response.headers.get('access-control-allow-headers') ?? 'missing',
  );
  check(
    '…and caches the answer for the shell',
    response.headers.get('access-control-max-age') === MAX_AGE,
    response.headers.get('access-control-max-age') ?? 'missing',
  );
}

// ── The real request: the credential is still required ───────────────────────────────────
const models = await call('/api/models/text', { token: device, origin: IOS_ORIGIN });
check('device token + shell origin reads the API', models.status === 200, `status ${models.status}`);
check(
  '…and the response is readable cross-origin',
  models.headers.get('access-control-allow-origin') === IOS_ORIGIN,
  models.headers.get('access-control-allow-origin') ?? 'missing',
);

const anonymous = await call('/api/models/text', { origin: IOS_ORIGIN });
check('no credential is still refused', anonymous.status === 401, `status ${anonymous.status}`);
check(
  '…and the refusal carries the CORS header, so the client can read it',
  anonymous.headers.get('access-control-allow-origin') === IOS_ORIGIN,
  anonymous.headers.get('access-control-allow-origin') ?? 'missing',
);

// ── A foreign origin is not granted anything ─────────────────────────────────────────────
const evilPreflight = await preflight(EVIL_ORIGIN);
check(
  'a foreign origin gets no CORS header',
  evilPreflight.headers.get('access-control-allow-origin') === null,
  evilPreflight.headers.get('access-control-allow-origin') ?? 'none',
);

const evil = await call('/api/models/text', { token: device, origin: EVIL_ORIGIN });
check('a real request from a foreign origin is refused', evil.status === 403, `status ${evil.status}`);

// ── Media: the shell's cross-site load is the one allowance ──────────────────────────────
if (!external) {
  const media = await fetch(`${BASE}/api/files/lofiaistudio/probe.txt`, {
    headers: { Origin: IOS_ORIGIN, 'Sec-Fetch-Site': 'cross-site' },
  });
  check('media from a shell origin is allowed cross-site', media.status === 200, `status ${media.status}`);

  const evilMedia = await fetch(`${BASE}/api/files/lofiaistudio/probe.txt`, {
    headers: { Origin: EVIL_ORIGIN, 'Sec-Fetch-Site': 'cross-site' },
  });
  check('media from a foreign origin is still refused', evilMedia.status === 403, `status ${evilMedia.status}`);
}

// ── The socket takes the same origin rule ────────────────────────────────────────────────
const iosSocket = await openSocket(`?token=${encodeURIComponent(device)}`, IOS_ORIGIN);
check('WebSocket with the iOS shell origin and a device token', iosSocket === 'open', `outcome ${iosSocket}`);

const androidSocket = await openSocket(`?token=${encodeURIComponent(device)}`, ANDROID_ORIGIN);
check(
  'WebSocket with the Android shell origin and a device token',
  androidSocket === 'open',
  `outcome ${androidSocket}`,
);

const evilSocket = await openSocket(`?token=${encodeURIComponent(device)}`, EVIL_ORIGIN);
check('WebSocket from a foreign origin is refused', evilSocket === '1008', `outcome ${evilSocket}`);

// A non-browser client sends no Origin; that remains fine, and the credential is still the
// control. This is the path a native HTTP client would take.
const noOriginSocket = await openSocket(`?token=${encodeURIComponent(device)}`);
check(
  'WebSocket without an Origin still accepts the credential',
  noOriginSocket === 'open',
  `outcome ${noOriginSocket}`,
);

const failed = results.filter((result) => !result.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);

if (server) {
  const stopped = new Promise((resolve) => server.once('exit', resolve));
  server.kill();
  await stopped;
}
if (configDir) {
  try {
    rmSync(configDir, { recursive: true, force: true });
  } catch {
    // Held open for a moment longer on Windows; the temp directory is the OS's to collect.
  }
}

if (failed.length > 0) {
  console.log('Failed:', failed.map((result) => result.name).join('; '));
  process.exit(1);
}
