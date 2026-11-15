/**
 * End-to-end paired-client smoke.
 *
 * Drives the server the way a phone does: sign in, pair a device, then use **only** the device
 * token for HTTP and WebSocket — no launcher token anywhere after pairing.
 *
 * Two real defects were found by this and by no unit test:
 *  - `/api/auth/login` and `/api/auth/status` required the launcher token, so a phone could not
 *    sign in at all (the sign-in screen itself answered 401);
 *  - `/api` was gated twice — `app.ts` mounted the launcher-only gate before the router's
 *    device-credential gate — so a paired phone was refused by the first one.
 *
 * Self-hosting by default: it boots the built server in LAN mode against a temp config dir, so
 * `npm run test:mobile` is a gate rather than a ritual. Set `SMOKE_BASE` to point it at a server
 * you started yourself instead.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const LAUNCH = 'smoke-launch-token';
const external = process.env.SMOKE_BASE;
const PORT = Number(process.env.SMOKE_PORT ?? 3992);
const BASE = external ?? `http://127.0.0.1:${PORT}`;

let server;
let configDir;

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
  configDir = mkdtempSync(join(tmpdir(), 'lofi-mobile-smoke-'));
  server = spawn(process.execPath, [join(repoRoot, 'apps', 'server', 'dist', 'index.js')], {
    cwd: repoRoot,
    env: {
      ...process.env,
      PORT: String(PORT),
      LOFIAISTUDIO_LAUNCH_TOKEN: LAUNCH,
      LOFIAISTUDIO_LAN: '1',
      LOFIAISTUDIO_CONFIG_DIR: configDir,
      LOFIAISTUDIO_WEB_DIR: join(repoRoot, 'apps', 'web', 'dist'),
    },
    stdio: 'ignore',
  });

  // A server that failed to start must fail the smoke, not be papered over by whatever else is
  // listening on the port (EADDRINUSE was exactly that: the run silently talked to a stale server).
  const exited = new Promise((_, reject) => {
    server.on('exit', (code) => reject(new Error(`server exited with code ${code} before answering`)));
  });
  await Promise.race([waitForHealth(), exited]);
}

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

async function call(path, { method = 'GET', token, body, launch = false } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  if (launch) headers['x-lofi-studio-token'] = LAUNCH;
  const res = await fetch(`${BASE}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  let json;
  try {
    json = await res.json();
  } catch {
    json = undefined;
  }
  return { status: res.status, body: json };
}

function openSocket(query) {
  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://${new URL(BASE).host}/ws${query}`);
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
    // The server refuses an upgrade it does not accept by closing *right after* the handshake, so
    // 'open' alone does not mean "accepted": a close before the grace window is the refusal, and
    // surviving the window is the acceptance.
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
check('register returns a session token', Boolean(session));

// ── The phone has no launcher token from here on ────────────────────────────────────────────
const status = await call('/api/auth/status');
check('GET /api/auth/status without the launcher token', status.status === 200, `status ${status.status}`);

const login = await call('/api/auth/login', { method: 'POST', body: { email: creds.email, password: creds.password } });
check('POST /api/auth/login without the launcher token', login.status === 200, `status ${login.status}`);
const phoneSession = login.body?.data?.token;

const pair = await call('/api/mobile/pair', {
  method: 'POST',
  token: phoneSession,
  body: { name: 'Smoke Phone' },
});
check('pair a device with the phone session alone', pair.status === 201, `status ${pair.status}`);
const device = pair.body?.data?.token;
check('pairing returns a lofi_ token', typeof device === 'string' && device.startsWith('lofi_'));
check('pairing reports the host as pairable', pair.body?.data?.host?.pairable === true);

const models = await call('/api/models/text', { token: device });
check('GET /api/models/text with only the device token', models.status === 200, `status ${models.status}`);

const anonymous = await call('/api/models/text');
check('GET /api/models/text with no credential is refused', anonymous.status === 401, `status ${anonymous.status}`);

const bogus = await call('/api/models/text', { token: 'lofi_not-a-real-token' });
check('a bogus lofi_ token is refused', bogus.status === 401, `status ${bogus.status}`);

const socket = await openSocket(`?token=${encodeURIComponent(device)}`);
check('WebSocket with only the device token', socket === 'open', `outcome ${socket}`);

const bareSocket = await openSocket('');
check('WebSocket with no credential is refused', bareSocket === '1008', `outcome ${bareSocket}`);

// A read-scoped token may read, must not write, and must not open a chat socket.
const userId = register.body?.data?.user?.id;
const readOnly = await call(`/api/users/${userId}/tokens`, {
  method: 'POST',
  token: session,
  body: { name: 'read only', scopes: ['read'] },
  launch: true,
});
const readToken = readOnly.body?.data?.token;
check('mint a read-only token', readOnly.status === 200 && Boolean(readToken), `status ${readOnly.status}`);

const readGet = await call('/api/models/text', { token: readToken });
check('read-only token may GET', readGet.status === 200, `status ${readGet.status}`);

const readWrite = await call('/api/tasks', {
  method: 'POST',
  token: readToken,
  body: { title: 'should not exist' },
});
check('read-only token may not POST', readWrite.status === 403, `status ${readWrite.status}`);

const readSocket = await openSocket(`?token=${encodeURIComponent(readToken)}`);
check('read-only token may not open a socket', readSocket === '1008', `outcome ${readSocket}`);

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);

// Stop the child and let it release the store before deleting it: on Windows the SQLite handle
// outlives the kill by a moment, and an EPERM here would fail an otherwise green run. A leftover
// temp directory is the OS's to collect.
if (server) {
  const stopped = new Promise((resolve) => server.once('exit', resolve));
  server.kill();
  await stopped;
}
if (configDir) {
  try {
    rmSync(configDir, { recursive: true, force: true });
  } catch {
    // Held open for a moment longer; nothing to do.
  }
}

if (failed.length > 0) {
  console.log('Failed:', failed.map((r) => r.name).join('; '));
  process.exit(1);
}
