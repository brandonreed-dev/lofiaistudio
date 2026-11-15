import { mkdtempSync } from 'fs';
import { createServer, type Server } from 'http';
import { tmpdir } from 'os';
import { join } from 'path';
import type { AddressInfo } from 'net';
import WebSocket from 'ws';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanupIsolatedStore } from '../test-utils/cleanupStore.js';

/**
 * The end-to-end smoke: boot → register the owner → one chat message.
 *
 * This is the one suite that runs the app the way a person does — `createApp()`, a real HTTP server on
 * a real port, the WebSocket router attached to it, and SQLite in a throwaway config directory. It is
 * opt-in (`npm run test:e2e`) because booting the whole app is slower than the unit net and says
 * nothing about a single module; what it proves is that the pieces still fit together.
 *
 * The steps are ordered, because the guards are: before the first account exists the launcher's token
 * is the only boundary, and registering the owner flips both `/api` and `/ws` into auth-enforced mode.
 * The smoke asserts the refusals as well as the successes — a regression that quietly relaxed either
 * gate would pass a suite that only ever presented a valid credential.
 *
 * The chat step is honest about what it can prove on a machine with no runtime: it asks for a model
 * nothing serves and requires a structured answer, then requires the server to still be healthy. That
 * is the difference between "the route refused this" and "the route took the process down".
 */
const configDir = mkdtempSync(join(tmpdir(), 'lofi-e2e-smoke-'));
process.env.LOFIAISTUDIO_CONFIG_DIR = configDir;
process.env.LOFIAISTUDIO_LAUNCH_TOKEN = 'e2e-launch-token';

const { createApp } = await import('../app.js');
const { createWebSocketServer } = await import('../websocket/index.js');
const { getCloudAdapterRegistry } = await import('../services/cloudProviderRegistry.js');

const TOKEN = 'e2e-launch-token';
const PASSWORD = 'smoke-owner-1';
const EMAIL = 'owner@example.test';

let server: Server;
let base: string;
let wsBase: string;
let closeSockets: () => void;

/** A request with the launcher token attached, as the browser's transport shim sends it. */
async function call(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${base}${path}`, {
    ...init,
    headers: { 'content-type': 'application/json', 'X-LoFi-Studio-Token': TOKEN, ...(init.headers ?? {}) },
  });
}

/** The envelope every API route answers with (`{ success: true, data }`). */
async function dataOf<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await call(path, init);
  expect(response.status).toBeLessThan(300);
  return ((await response.json()) as { data: T }).data;
}

/** Sign the owner in and hand back the session token. */
async function signIn(): Promise<string> {
  const data = await dataOf<{ token: string }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
  });
  return data.token;
}

/** Open a `/ws` socket and resolve with the close code (1008 is the guard). */
async function closeCodeOn(url: string): Promise<number> {
  return new Promise<number>((resolve) => {
    const socket = new WebSocket(url);
    socket.on('close', (code) => resolve(code));
    socket.on('error', () => resolve(-1));
  });
}

/** Open a `/ws` socket and resolve once it is OPEN, or reject with whatever went wrong. */
async function openSocket(url: string): Promise<WebSocket> {
  return new Promise<WebSocket>((resolve, reject) => {
    const socket = new WebSocket(url);
    socket.on('open', () => resolve(socket));
    socket.on('close', (code, reason) => reject(new Error(`closed ${code}: ${reason.toString()}`)));
    socket.on('error', reject);
  });
}

beforeAll(async () => {
  const { app, adapterRegistry } = createApp();
  server = createServer(app);
  const wss = createWebSocketServer(server, adapterRegistry, 0, getCloudAdapterRegistry());
  closeSockets = () => wss.close();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  base = `http://127.0.0.1:${port}`;
  wsBase = `ws://127.0.0.1:${port}/ws`;
});

afterAll(async () => {
  closeSockets();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await cleanupIsolatedStore(configDir);
});

describe('the first run, end to end', () => {
  it('boots, and answers health without a token because nothing is behind it', async () => {
    const response = await fetch(`${base}/health`);

    expect(response.status).toBe(200);
  });

  it('refuses an API call that does not present the launcher token', async () => {
    // `/api/settings`, not `/api/auth/status`: the status route is deliberately token-exempt so a
    // paired phone can discover whether accounts exist before it has any credential.
    const response = await fetch(`${base}/api/settings`);

    expect(response.status).toBe(401);
    expect(await response.text()).toBeTruthy();
  });

  it('leaves the credential-establishing auth routes open to a client with no token', async () => {
    // A phone's first call: no launcher token exists on the device.
    const status = await fetch(`${base}/api/auth/status`);

    expect(status.status).toBe(200);
  });

  it('answers the same call with the token, on a store with no accounts', async () => {
    const status = await dataOf('/api/auth/status');

    expect(status).toMatchObject({ enabled: false, hasUsers: false, registrationOpen: true });
  });

  it('has already applied the shipped defaults to the fresh store', async () => {
    // The bundle is read during boot, in the same pass that seeds the store, so a brand-new install
    // has its default skills before anybody opens a panel. Its `seed.` ids are what make the import
    // safe to repeat: they cannot collide with a row a person makes.
    const skills = await dataOf<Array<{ id: string }>>('/api/skills');
    expect(skills.some((skill) => skill.id === 'seed.text.summarize')).toBe(true);

    const workflows = await dataOf<Array<{ id: string }>>('/api/workflows');
    expect(workflows.some((workflow) => workflow.id === 'seed.workflow.runtime-health')).toBe(true);

    // …and it says so once in the activity log, so the change is explainable after the fact.
    const activity = await dataOf<Array<{ type: string }>>('/api/activity?limit=50');
    expect(activity.some((row) => row.type === 'seed.bundle.applied')).toBe(true);
  });

  it('closes a socket that does not present the launcher token', async () => {
    expect(await closeCodeOn(wsBase)).toBe(1008);
  });

  it('opens a socket with the launcher token alone, while no account exists', async () => {
    const socket = await openSocket(`${wsBase}?launchToken=${TOKEN}`);

    expect(socket.readyState).toBe(WebSocket.OPEN);
    socket.close();
  });

  it('registers the first account as the owner and hands back a session', async () => {
    const created = await dataOf<{ user: { email: string; role: string }; token: string }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name: 'Smoke Owner', email: EMAIL, password: PASSWORD }),
    });

    expect(created.user).toMatchObject({ email: EMAIL, role: 'owner' });
    // The session token is the credential the browser keeps; the password is never echoed back.
    expect(typeof created.token).toBe('string');
    expect(JSON.stringify(created)).not.toContain(PASSWORD);
  });

  it('flips the app into auth-enforced mode', async () => {
    const status = await dataOf('/api/auth/status');

    expect(status).toMatchObject({ enabled: true, hasUsers: true, registrationOpen: false });
  });

  it('refuses a user-scoped route without a session, even with the launcher token', async () => {
    const me = await call('/api/auth/me');

    expect(me.status).toBe(401);
  });

  it('accepts a session on /api/auth/me', async () => {
    const token = await signIn();

    const me = await dataOf<{ email: string; role: string }>('/api/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(me).toMatchObject({ email: EMAIL, role: 'owner' });
  });
  it('now demands a session on /ws as well, and opens with one', async () => {
    // The launcher's token is the process's secret; the session is the user's. With accounts in play
    // both are required, and the close reason names the missing one.
    const reason = await new Promise<string>((resolve) => {
      const socket = new WebSocket(`${wsBase}?launchToken=${TOKEN}`);
      socket.on('close', (_code, text) => resolve(text.toString()));
      socket.on('error', () => resolve('error'));
    });
    expect(reason).toContain('session');

    const token = await signIn();
    const socket = await openSocket(`${wsBase}?launchToken=${TOKEN}&token=${token}`);
    expect(socket.readyState).toBe(WebSocket.OPEN);
    socket.close();
  });

  it('answers one chat message with a structured response, and stays up', async () => {
    const token = await signIn();

    const response = await call('/api/responses', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      // A model nothing on this machine serves: the smoke must pass with or without a runtime.
      body: JSON.stringify({ model: 'smoke-model-that-is-not-installed', input: 'hello', modality: 'text' }),
    });

    const body = (await response.json()) as { success: boolean; error?: string; data?: unknown };
    if (body.success) {
      expect(body.data).toBeDefined();
    } else {
      // A refusal is fine; a crash is not. The message has to name what is missing, and — since I-29 —
      // the *status* has to say whose mistake it was: a model nothing serves is a 404, not a 500.
      expect(response.status).toBe(404);
      expect(body.error).toContain('smoke-model-that-is-not-installed');
    }

    const health = await fetch(`${base}/health`);
    expect(health.status).toBe(200);
  });
});
