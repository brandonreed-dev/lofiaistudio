import { createServer, type Server } from 'http';
import type { AddressInfo } from 'net';
import { WebSocket } from 'ws';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanupIsolatedStore } from '../test-utils/cleanupStore.js';
import { TEST_LAUNCH_TOKEN } from '../test-utils/transportAuth.js';
import { TRANSPORT_TOKEN_HEADER } from '../services/transportSecurity.js';
import { modelDownloadManager } from '../services/modelDownloadManager.js';
import { setAuthEnabled } from '../services/auth/state.js';
import { createSession } from '../services/auth/sessions.js';
import { createApiToken } from '../services/auth/apiTokens.js';

/**
 * End-to-end checks for the /ws router: model resolution, chat streaming,
 * and the group-chat guard. Uses a real http server + real WebSocket client.
 */
let createWebSocketServer: typeof import('./index.js').createWebSocketServer;
let httpServer: Server;
let wss: { close: () => void };
let root: string;

// Mutable registry behavior configured per test.
let findModelImpl: (modelId: string, runtime?: string) => Promise<unknown>;
// Default "Ollama not connected" mirrors the production guard; tests that
// stream plain chat never reach it (no agent tools configured there).
let ollamaConnected = () => false;
// Cloud registry double: `undefined` adapter means "provider not configured".
let cloudGetImpl = (_provider: string): unknown => undefined;
// What the Ollama double's `chat` does. Rejects by default so a room turn fails fast; a test
// can make it hang to watch what a mid-flight socket close does.
let ollamaChatImpl: () => Promise<string> = async () => {
  throw new Error('the Ollama double cannot generate');
};
// Adapters the server subscribes to for model-status broadcasts, and the listeners it
// registered — so a test can fire one and watch it reach a client.
const statusListeners: Array<(event: unknown) => void> = [];
const statusAdapter = {
  type: 'llama-cpp',
  isConnected: () => true,
  onModelStatus: (listener: (event: unknown) => void) => {
    statusListeners.push(listener);
    return () => {};
  },
};

const registry = {
  findModel: (modelId: string, runtime?: string) => findModelImpl(modelId, runtime),
  // `chat` rejects so a group-chat turn fails fast here; the orchestration itself is covered
  // by its own suite, and this keeps the socket branch from waiting on a model that cannot answer.
  get: () => ({
    isConnected: () => ollamaConnected(),
    chat: () => ollamaChatImpl(),
  }),
  // Test adapters report isConnected: true and need no real handshake.
  ensureConnected: async (adapter: { isConnected: () => boolean }) => adapter.isConnected(),
  // Read once at server creation, to subscribe to each adapter's status events.
  getAll: () => [statusAdapter],
};

// Stable proxy so each test can decide which cloud providers exist.
const cloudRegistry = {
  get: (provider: string) => cloudGetImpl(provider),
};

/** A cloud-style adapter: streaming `chat` + provider metadata. */
function cloudChatAdapter(provider: string, reply = 'Hello from cloud') {
  return {
    provider,
    name: provider,
    supportedModalities: ['text'],
    chat: async (_modelId: string, _messages: unknown, _params: unknown, onToken: (token: string) => void) => {
      onToken(reply);
      return reply;
    },
  };
}

function streamingChatAdapter() {
  return {
    isConnected: () => true,
    chat: async (_modelId: string, _messages: unknown, _params: unknown, onToken: (token: string) => void) => {
      onToken('Hel');
      onToken('lo');
      return 'Hello';
    },
  };
}

/** Opens a socket, sends one message, and resolves the first matching reply. */
function roundTrip(
  send: string,
  accept: (data: Record<string, unknown>) => boolean,
  timeoutMs = 4000,
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl());
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error('timed out waiting for ws reply'));
    }, timeoutMs);
    ws.on('open', () => ws.send(send));
    ws.on('message', (raw) => {
      const data = JSON.parse(String(raw)) as Record<string, unknown>;
      if (accept(data)) {
        clearTimeout(timer);
        ws.close();
        resolve(data);
      }
    });
    ws.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

const wsUrl = () => {
  const port = (httpServer.address() as AddressInfo).port;
  // The transport guard closes any /ws connection without the launcher's token, so
  // every client here has to present it (see services/transportSecurity.ts).
  return `ws://127.0.0.1:${port}/ws?launchToken=${TEST_LAUNCH_TOKEN}`;
};

/** The same endpoint without the token, for the guard test below. */
const wsUrlWithoutToken = () => {
  const port = (httpServer.address() as AddressInfo).port;
  return `ws://127.0.0.1:${port}/ws`;
};

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'lofi-ws-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  ({ createWebSocketServer } = await import('./index.js'));

  httpServer = createServer();
  wss = createWebSocketServer(httpServer, registry as never, 3001, cloudRegistry as never);
  await new Promise<void>((resolve) => httpServer.listen(0, resolve));
});

afterAll(async () => {
  wss.close();
  await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  await cleanupIsolatedStore(root);
});

beforeEach(() => {
  // The doubles are module state, so every test starts from the same place: the previous
  // test's cloud provider must not answer this one's provider id.
  findModelImpl = async () => undefined;
  ollamaConnected = () => false;
  cloudGetImpl = () => undefined;
});

describe('createWebSocketServer /ws router', () => {
  it('closes a socket that does not present the launch token', async () => {
    const closed = new Promise<number>((resolve) => {
      const ws = new WebSocket(wsUrlWithoutToken());
      ws.on('close', (code) => resolve(code));
    });

    // 1008 = policy violation, the same code the session-token guard uses.
    await expect(closed).resolves.toBe(1008);
  });

  it('closes a socket from a foreign origin even with a valid launch token', async () => {
    // S-8: a WebSocket is exempt from CORS, so `Origin` has to be checked here. Before this
    // the token was the only control on the upgrade — and it travels in a query parameter.
    const closed = new Promise<number>((resolve) => {
      const ws = new WebSocket(wsUrl(), { origin: 'http://evil.example' });
      ws.on('close', (code) => resolve(code));
    });

    await expect(closed).resolves.toBe(1008);
  });

  it('accepts the native app shell origin with a device credential', async () => {
    // The shell has no launcher token: it holds a paired `lofi_` token, and its WebView
    // origin is `capacitor://localhost`. This is the real phone path, not the launcher's.
    const port = (httpServer.address() as AddressInfo).port;
    const { token } = createApiToken({ userId: 'user-1', name: 'shell', scopes: ['read', 'write'] });

    const outcome = await new Promise<string>((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${encodeURIComponent(token)}`, {
        origin: 'capacitor://localhost',
      });
      ws.on('open', () => {
        // Surviving the handshake's grace window is what "accepted" means here: the server
        // refuses an upgrade by closing it immediately after the handshake.
        setTimeout(() => {
          ws.close();
          resolve('open');
        }, 250);
      });
      ws.on('close', (code) => resolve(String(code)));
      ws.on('error', () => resolve('error'));
    });

    expect(outcome).toBe('open');
  });

  it('refuses the shell origin when the operator disables the mobile origin list', async () => {
    const previous = process.env.LOFIAISTUDIO_MOBILE_ORIGINS;
    process.env.LOFIAISTUDIO_MOBILE_ORIGINS = 'none';

    try {
      const closed = new Promise<number>((resolve) => {
        const ws = new WebSocket(wsUrl(), { origin: 'capacitor://localhost' });
        ws.on('close', (code) => resolve(code));
      });

      await expect(closed).resolves.toBe(1008);
    } finally {
      if (previous === undefined) delete process.env.LOFIAISTUDIO_MOBILE_ORIGINS;
      else process.env.LOFIAISTUDIO_MOBILE_ORIGINS = previous;
    }
  });

  it('responds with a typed error when the requested text model has no adapter', async () => {
    findModelImpl = async () => undefined;

    const data = await roundTrip(
      JSON.stringify({ type: 'chat', payload: { modelId: 'nope', messages: [], requestId: 'r1' } }),
      (d) => d.type === 'error' && d.requestId === 'r1',
    );

    expect(String(data.error)).toContain('No connected text model');
  });

  it('streams chat tokens and a complete event for a connected model', async () => {
    findModelImpl = async (id: string) =>
      id === 'gemma3' ? { model: { id: 'gemma3', modality: 'text' }, adapter: streamingChatAdapter() } : undefined;

    const tokens: string[] = [];
    const done = new Promise<Record<string, unknown>>((resolve, reject) => {
      const ws = new WebSocket(wsUrl());
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error('timed out waiting for complete'));
      }, 4000);
      ws.on('open', () => {
        ws.send(
          JSON.stringify({
            type: 'chat',
            payload: { modelId: 'gemma3', messages: [{ role: 'user', content: 'hi' }], requestId: 'stream-1' },
          }),
        );
      });
      ws.on('message', (raw) => {
        const data = JSON.parse(String(raw)) as Record<string, unknown>;
        if (data.type === 'token') tokens.push(String(data.token));
        if (data.type === 'complete') {
          clearTimeout(timer);
          ws.close();
          resolve(data);
        }
      });
      ws.on('error', reject);
    });

    const complete = await done;
    expect(complete).toMatchObject({ type: 'complete', requestId: 'stream-1', content: 'Hello' });
    expect(tokens).toEqual(['Hel', 'lo']);
  });

  it('rejects an empty room with a typed error before starting an orchestration', async () => {
    // A room is no longer tied to Ollama: each turn resolves its own agent's model. What can
    // still be refused up front is a roster with nothing in it — there is no turn to run, and
    // "started" would be a lie.
    findModelImpl = async () => undefined;
    ollamaConnected = () => false;

    const data = await roundTrip(
      JSON.stringify({
        type: 'group_chat',
        payload: { roomId: 'room-1', messages: [], agents: [], agentOrder: [], rounds: 1, systemPrompt: '' },
      }),
      (d) => d.type === 'error' && d.requestId === 'room-1',
    );

    expect(String(data.error)).toContain('This room has no agents');
  });

  it('reports an unresolvable model on the turn instead of refusing to start the room', async () => {
    // Nothing can serve the model and no fallback is connected. The room still starts, and the
    // attempt is reported on the turn it belonged to — which is what makes "the model is missing"
    // visible in the transcript rather than as a socket-level refusal.
    findModelImpl = async () => undefined;
    ollamaConnected = () => false;

    const data = await roundTrip(
      JSON.stringify({
        type: 'group_chat',
        payload: {
          roomId: 'room-unresolved',
          messages: [{ id: 'u1', role: 'user', content: 'hello', timestamp: new Date().toISOString() }],
          agents: [
            {
              id: 'agent-1',
              name: 'Scout',
              role: 'researcher',
              model: 'ghost-model',
              avatar: 'S',
              colorA: '#111',
              colorB: '#222',
              skillIds: [],
              workflowIds: [],
              capabilities: {},
            },
          ],
          agentOrder: ['agent-1'],
          rounds: 1,
          systemPrompt: '',
        },
      }),
      (d) => d.type === 'group_finished' || d.type === 'error',
      8000,
    );

    expect(data.type).toBe('group_finished');
  });

  it('resolves a room turn through the registry rather than straight to the Ollama adapter', async () => {
    // The success arm of the resolver: the agent's model exists, so the room is handed a real
    // target (`provider`, `allowTools`) instead of the per-turn error path.
    ollamaConnected = () => true;
    findModelImpl = async (modelId: string) => ({
      adapter: { type: 'ollama', isConnected: () => true, chat: () => ollamaChatImpl() },
      model: { id: modelId, modality: 'text', runtime: 'ollama' },
    });

    const data = await roundTrip(
      JSON.stringify({
        type: 'group_chat',
        payload: {
          roomId: 'room-resolved',
          messages: [{ id: 'u1', role: 'user', content: 'hello', timestamp: new Date().toISOString() }],
          agents: [
            {
              id: 'agent-1',
              name: 'Scout',
              role: 'researcher',
              model: 'llama3',
              avatar: 'S',
              colorA: '#111',
              colorB: '#222',
              skillIds: [],
              workflowIds: [],
              capabilities: {},
            },
          ],
          agentOrder: ['agent-1'],
          rounds: 1,
          systemPrompt: '',
        },
      }),
      (d) => d.type === 'group_finished' || d.type === 'error',
      8000,
    );

    // The Ollama double cannot generate, so the turn fails — but it reached the model, which is
    // what this test is about, and the room still closes.
    expect(data.type).toBe('group_finished');
  });

  // ── Provider-scoped resolution (provider chosen before the model) ──────

  it('scopes local model resolution to the selected provider', async () => {
    // The model only exists on Ollama, so asking for llama-cpp must not match.
    findModelImpl = async (id: string, runtime?: string) =>
      id === 'shared-model' && runtime === 'ollama'
        ? { model: { id, modality: 'text' }, adapter: streamingChatAdapter() }
        : undefined;

    const data = await roundTrip(
      JSON.stringify({
        type: 'chat',
        payload: { modelId: 'shared-model', provider: 'llama-cpp', messages: [], requestId: 'p1' },
      }),
      (d) => d.type === 'error' && d.requestId === 'p1',
    );

    expect(String(data.error)).toBe("No text model 'shared-model' on provider 'llama-cpp'.");
  });

  it('streams from the provider the client selected', async () => {
    findModelImpl = async (id: string, runtime?: string) =>
      id === 'shared-model' && runtime === 'ollama'
        ? { model: { id, modality: 'text' }, adapter: streamingChatAdapter() }
        : undefined;

    const data = await roundTrip(
      JSON.stringify({
        type: 'chat',
        payload: { modelId: 'shared-model', provider: 'ollama', messages: [], requestId: 'p2' },
      }),
      (d) => d.type === 'complete' && d.requestId === 'p2',
    );

    expect(data.content).toBe('Hello');
  });

  it('routes to a cloud provider when one is selected and configured', async () => {
    findModelImpl = async () => undefined;
    cloudGetImpl = (provider: string) =>
      provider === 'openrouter' ? cloudChatAdapter('openrouter', 'cloud hi') : undefined;

    const tokens: string[] = [];
    const done = new Promise<Record<string, unknown>>((resolve, reject) => {
      const ws = new WebSocket(wsUrl());
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error('timed out waiting for complete'));
      }, 4000);
      ws.on('open', () => {
        ws.send(
          JSON.stringify({
            type: 'chat',
            payload: {
              modelId: 'openai/gpt-4o-mini',
              provider: 'openrouter',
              messages: [{ role: 'user', content: 'hi' }],
              requestId: 'cloud-1',
            },
          }),
        );
      });
      ws.on('message', (raw) => {
        const data = JSON.parse(String(raw)) as Record<string, unknown>;
        if (data.type === 'token') tokens.push(String(data.token));
        if (data.type === 'complete') {
          clearTimeout(timer);
          ws.close();
          resolve(data);
        }
      });
      ws.on('error', reject);
    });

    const complete = await done;
    expect(complete).toMatchObject({ type: 'complete', requestId: 'cloud-1', content: 'cloud hi' });
    expect(tokens).toEqual(['cloud hi']);
  });

  it('explains how to fix an unconfigured cloud provider', async () => {
    findModelImpl = async () => undefined;
    cloudGetImpl = () => undefined;

    const data = await roundTrip(
      JSON.stringify({
        type: 'chat',
        payload: { modelId: 'gpt-4o', provider: 'openai', messages: [], requestId: 'cloud-2' },
      }),
      (d) => d.type === 'error' && d.requestId === 'cloud-2',
    );

    expect(String(data.error)).toContain('not configured');
    expect(String(data.error)).toContain('Integrations');
  });

  it('keeps the legacy no-provider path working (local-first resolution)', async () => {
    findModelImpl = async (id: string) =>
      id === 'gemma3' ? { model: { id, modality: 'text' }, adapter: streamingChatAdapter() } : undefined;

    const data = await roundTrip(
      JSON.stringify({
        type: 'chat',
        payload: { modelId: 'gemma3', messages: [{ role: 'user', content: 'hi' }], requestId: 'legacy-1' },
      }),
      (d) => d.type === 'complete' && d.requestId === 'legacy-1',
    );

    expect(data.content).toBe('Hello');
  });
});

/**
 * The socket layer's own guards and broadcasts.
 *
 * The suite above covers the request/response paths end to end. These are the arms around
 * them: every refusal `resolveChatTarget` can produce, the transport and session guards, the
 * two broadcast sources, the catch that keeps a malformed frame from killing a socket, and the
 * aborts that a closed socket triggers.
 *
 * Two arms stay uncovered by construction, both named here rather than "fixed":
 *
 * - `req.url ?? ''` in the three request readers — a WebSocket upgrade always carries a URL, so
 *   the default cannot be reached (it is there because `IncomingMessage.url` is optional);
 * - the socket-level `error` handler — `ws.terminate()` reports as a clean close, so reaching it
 *   needs a protocol-level failure (a malformed frame on a raw TCP socket). It exists because a
 *   `send` racing a client's close must not become an unhandled `error` event.
 */
describe('the socket layer', () => {
  /** A socket that is open and ready to assert on. */
  function open(url = wsUrl()): Promise<WebSocket> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      ws.on('open', () => resolve(ws));
      ws.on('error', reject);
    });
  }

  /**
   * An open socket plus every frame it has received.
   *
   * The listener is attached at construction rather than after `open`: the server sends its
   * first frames (the running-download list) the moment the connection is accepted, and a
   * listener added after the client's `open` event can miss them.
   */
  function openCollecting(url = wsUrl()): Promise<{ ws: WebSocket; frames: Record<string, unknown>[] }> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      const frames: Record<string, unknown>[] = [];
      ws.on('message', (raw) => frames.push(JSON.parse(String(raw)) as Record<string, unknown>));
      ws.on('open', () => resolve({ ws, frames }));
      ws.on('error', reject);
    });
  }

  it('refuses a cloud provider that cannot generate text', async () => {
    cloudGetImpl = () => ({ provider: 'openai', name: 'OpenAI', supportedModalities: ['image'] });

    const data = await roundTrip(
      JSON.stringify({
        type: 'chat',
        payload: { modelId: 'dall-e', provider: 'openai', messages: [], requestId: 'no-text' },
      }),
      (d) => d.type === 'error' && d.requestId === 'no-text',
    );

    expect(String(data.error)).toBe("Provider 'openai' does not support text generation.");
  });

  it('refuses a provider whose adapter cannot chat', async () => {
    // The runtime exists and owns the model, but does not implement `chat`.
    findModelImpl = async (id: string, runtime?: string) =>
      id === 'embed-only' && runtime === 'llama-cpp'
        ? { model: { id, modality: 'text' }, adapter: { isConnected: () => true } }
        : undefined;

    const data = await roundTrip(
      JSON.stringify({
        type: 'chat',
        payload: { modelId: 'embed-only', provider: 'llama-cpp', messages: [], requestId: 'no-chat' },
      }),
      (d) => d.type === 'error' && d.requestId === 'no-chat',
    );

    expect(String(data.error)).toBe("Provider 'llama-cpp' cannot serve text chat.");
  });

  it('refuses a provider that is not reachable', async () => {
    // The adapter can chat, it is just not running: the reachability check comes after the
    // capability one, so the double needs both.
    findModelImpl = async (id: string) => ({
      model: { id, modality: 'text' },
      adapter: { isConnected: () => false, chat: async () => '' },
    });

    const data = await roundTrip(
      JSON.stringify({
        type: 'chat',
        payload: { modelId: 'gemma3', provider: 'llama-cpp', messages: [], requestId: 'unreachable' },
      }),
      (d) => d.type === 'error' && d.requestId === 'unreachable',
    );

    expect(String(data.error)).toContain('is not reachable');
  });

  it('refuses the legacy path when the model has no usable adapter, or it is unreachable', async () => {
    // No provider named: the same two checks, but the message is the legacy one.
    findModelImpl = async (id: string) => ({ model: { id, modality: 'text' }, adapter: {} });
    const cannotChat = await roundTrip(
      JSON.stringify({ type: 'chat', payload: { modelId: 'gemma3', messages: [], requestId: 'legacy-no-chat' } }),
      (d) => d.type === 'error' && d.requestId === 'legacy-no-chat',
    );
    expect(String(cannotChat.error)).toContain('No connected text model found');

    // Reachable but not running: it has to be able to chat for the connection check to be
    // the one that refuses it.
    findModelImpl = async (id: string) => ({
      model: { id, modality: 'text' },
      adapter: { isConnected: () => false, chat: async () => '' },
    });
    const offline = await roundTrip(
      JSON.stringify({ type: 'chat', payload: { modelId: 'gemma3', messages: [], requestId: 'legacy-offline' } }),
      (d) => d.type === 'error' && d.requestId === 'legacy-offline',
    );
    expect(String(offline.error)).toContain('No connected text model found');
  });

  it('ignores a frame it does not recognise', async () => {
    // A newer client sending a type this build does not know must be a no-op, not a crash.
    findModelImpl = async (id: string) => ({
      model: { id, modality: 'text' },
      adapter: streamingChatAdapter(),
    });
    const ws = await open();

    ws.send(JSON.stringify({ type: 'not_a_real_type', payload: {} }));
    const reply = await new Promise<Record<string, unknown>>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('the socket stopped serving')), 4000);
      ws.send(JSON.stringify({ type: 'chat', payload: { modelId: 'gemma3', messages: [], requestId: 'after-odd' } }));
      ws.on('message', (raw) => {
        const data = JSON.parse(String(raw)) as Record<string, unknown>;
        if (data.type === 'complete') {
          clearTimeout(timer);
          resolve(data);
        }
      });
    });

    expect(reply.requestId).toBe('after-odd');
    ws.close();
  });

  it('survives a frame that is not JSON, and keeps serving', async () => {
    // A client that sends garbage must not take its own socket down.
    findModelImpl = async (id: string) => ({
      model: { id, modality: 'text' },
      adapter: streamingChatAdapter(),
    });
    const ws = await open();

    ws.send('not json at all');
    const reply = await new Promise<Record<string, unknown>>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('the socket stopped serving')), 4000);
      ws.send(
        JSON.stringify({ type: 'chat', payload: { modelId: 'gemma3', messages: [], requestId: 'after-garbage' } }),
      );
      ws.on('message', (raw) => {
        const data = JSON.parse(String(raw)) as Record<string, unknown>;
        if (data.type === 'complete') {
          clearTimeout(timer);
          resolve(data);
        }
      });
    });

    expect(reply.requestId).toBe('after-garbage');
    ws.close();
  });

  it('accepts the launcher token in a header, as a non-browser client sends it', async () => {
    // A browser cannot set headers on a WebSocket, but a native client can — and then there is
    // no query string at all for the guard to read.
    const port = (httpServer.address() as AddressInfo).port;
    const ws = await new Promise<WebSocket>((resolve, reject) => {
      const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`, {
        headers: { [TRANSPORT_TOKEN_HEADER]: TEST_LAUNCH_TOKEN },
      });
      socket.on('open', () => resolve(socket));
      socket.on('error', reject);
    });

    expect(ws.readyState).toBe(WebSocket.OPEN);
    ws.close();
  });

  it('builds without a registry that can enumerate its adapters', async () => {
    // `getAll` is optional on the interface — a test double or an older registry may not
    // implement it, and the status subscription has to survive that.
    const bare = createServer();
    const bareWss = createWebSocketServer(
      bare,
      { findModel: async () => undefined, get: () => undefined, ensureConnected: async () => false } as never,
      3002,
    );
    await new Promise<void>((resolve) => bare.listen(0, resolve));
    const port = (bare.address() as AddressInfo).port;

    const ws = await new Promise<WebSocket>((resolve, reject) => {
      const socket = new WebSocket(`ws://127.0.0.1:${port}/ws?launchToken=${TEST_LAUNCH_TOKEN}`);
      socket.on('open', () => resolve(socket));
      socket.on('error', reject);
    });
    expect(ws.readyState).toBe(WebSocket.OPEN);

    ws.close();
    bareWss.close();
    await new Promise<void>((resolve) => bare.close(() => resolve()));
  });

  it('starts a room even when the registry has no Ollama adapter to fall back to', async () => {
    // The fallback is absent *entirely* (`get` returns undefined), so the room resolves each turn
    // and reports the missing model on that turn. Refusing the room up front would hide which
    // agent and which model were at fault.
    const bare = createServer();
    const bareWss = createWebSocketServer(
      bare,
      { findModel: async () => undefined, get: () => undefined, ensureConnected: async () => false } as never,
      3003,
    );
    await new Promise<void>((resolve) => bare.listen(0, resolve));
    const port = (bare.address() as AddressInfo).port;

    try {
      const socket = await new Promise<WebSocket>((resolve, reject) => {
        const client = new WebSocket(`ws://127.0.0.1:${port}/ws?launchToken=${TEST_LAUNCH_TOKEN}`);
        client.on('open', () => resolve(client));
        client.on('error', reject);
      });

      const finished = new Promise<{ type: string }>((resolve) => {
        socket.on('message', (raw) => {
          const frame = JSON.parse(String(raw)) as { type: string };
          if (frame.type === 'group_finished' || frame.type === 'error') resolve(frame);
        });
      });

      socket.send(
        JSON.stringify({
          type: 'group_chat',
          payload: {
            roomId: 'room-bare',
            messages: [{ id: 'u1', role: 'user', content: 'hello', timestamp: new Date().toISOString() }],
            agents: [
              {
                id: 'agent-1',
                name: 'Scout',
                role: 'researcher',
                model: 'ghost-model',
                avatar: 'S',
                colorA: '#111',
                colorB: '#222',
                skillIds: [],
                workflowIds: [],
                capabilities: {},
              },
            ],
            agentOrder: ['agent-1'],
            rounds: 1,
            systemPrompt: '',
          },
        }),
      );

      expect(['group_finished', 'error']).toContain((await finished).type);
      socket.close();
    } finally {
      bareWss.close();
      await new Promise<void>((resolve) => bare.close(() => resolve()));
    }
  });

  it('requires a session token when accounts are enforced', async () => {
    // The process secret and the user's session are independent guards: this is the second.
    setAuthEnabled(true);
    try {
      const port = (httpServer.address() as AddressInfo).port;
      const closed = new Promise<number>((resolve) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?launchToken=${TEST_LAUNCH_TOKEN}`);
        ws.on('close', (code) => resolve(code));
      });
      await expect(closed).resolves.toBe(1008);

      // A token that is not a session is refused the same way.
      const bogus = new Promise<number>((resolve) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?launchToken=${TEST_LAUNCH_TOKEN}&token=bogus`);
        ws.on('close', (code) => resolve(code));
      });
      await expect(bogus).resolves.toBe(1008);

      // The launcher token in a header, and no query string at all: the session check then
      // has no URL to read from.
      const headerOnly = new Promise<number>((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, {
          headers: { [TRANSPORT_TOKEN_HEADER]: TEST_LAUNCH_TOKEN },
        });
        ws.on('close', (code) => resolve(code));
        ws.on('error', reject);
      });
      await expect(headerOnly).resolves.toBe(1008);

      // A real session opens the socket.
      const { token } = createSession('user-1');
      const sessionSocket = new Promise<WebSocket>((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?launchToken=${TEST_LAUNCH_TOKEN}&token=${token}`);
        ws.on('open', () => resolve(ws));
        ws.on('error', reject);
      });
      const live = await sessionSocket;
      expect(live.readyState).toBe(WebSocket.OPEN);
      live.close();
    } finally {
      setAuthEnabled(false);
    }
  });

  it('lets a paired device open a socket without the launcher token, and refuses a read-only one', async () => {
    // A phone on the LAN has no launcher token: it opens this origin in its browser and holds
    // a session or a `lofi_` token. Those credentials are what the transport gate accepts in its
    // place — but a socket carries chat turns, so a read-only token must not reach one.
    setAuthEnabled(true);
    try {
      const port = (httpServer.address() as AddressInfo).port;
      const { token } = createSession('user-1');

      const sessionSocket = new Promise<WebSocket>((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${token}`);
        ws.on('open', () => resolve(ws));
        ws.on('error', reject);
      });
      const live = await sessionSocket;
      expect(live.readyState).toBe(WebSocket.OPEN);
      live.close();

      const readOnly = createApiToken({ userId: 'user-1', name: 'read only', scopes: ['read'] });
      const refused = new Promise<number>((resolve) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${readOnly.token}`);
        ws.on('close', (code) => resolve(code));
      });
      await expect(refused).resolves.toBe(1008);

      const writer = createApiToken({ userId: 'user-1', name: 'phone', scopes: ['read', 'write'] });
      const deviceSocket = new Promise<WebSocket>((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${writer.token}`);
        ws.on('open', () => resolve(ws));
        ws.on('error', reject);
      });
      const device = await deviceSocket;
      expect(device.readyState).toBe(WebSocket.OPEN);
      device.close();
    } finally {
      setAuthEnabled(false);
    }
  });

  it('broadcasts a model-status event to every open client', async () => {
    const { ws, frames } = await openCollecting();

    // The server subscribed to this adapter's status events when it was created.
    for (const listener of statusListeners) listener({ runtime: 'llama-cpp', modelId: 'gemma3', state: 'loading' });

    await vi.waitFor(() =>
      expect(frames).toContainEqual({
        type: 'model_status',
        payload: { runtime: 'llama-cpp', modelId: 'gemma3', state: 'loading' },
      }),
    );
    ws.close();
  });

  it('broadcasts a download event to every open client', async () => {
    const { ws, frames } = await openCollecting();

    // The manager is an EventEmitter and the server forwards whatever it emits.
    modelDownloadManager.emit('event', { type: 'download_progress', payload: { id: 'job-1', progress: 42 } });

    await vi.waitFor(() =>
      expect(frames).toContainEqual({ type: 'download_progress', payload: { id: 'job-1', progress: 42 } }),
    );
    ws.close();
  });

  it('brings a new client up to date with the downloads already running', async () => {
    const job = { id: 'job-live', status: 'downloading', progress: 10 };
    const spy = vi.spyOn(modelDownloadManager, 'listDownloads').mockReturnValue([job] as never);
    try {
      const { ws, frames } = await openCollecting();

      await vi.waitFor(() => expect(frames).toContainEqual({ type: 'download_progress', payload: job }));
      ws.close();
    } finally {
      spy.mockRestore();
    }
  });

  it('aborts an in-flight generation when the client closes the socket', async () => {
    // The Stop button (and a navigation) must stop the work server-side, not just the tokens.
    let signal: AbortSignal | undefined;
    findModelImpl = async (id: string) => ({
      model: { id, modality: 'text' },
      adapter: {
        isConnected: () => true,
        chat: async (...args: unknown[]) => {
          signal = args[5] as AbortSignal;
          return new Promise<string>(() => {});
        },
      },
    });
    const ws = await open();

    ws.send(JSON.stringify({ type: 'chat', payload: { modelId: 'gemma3', messages: [], requestId: 'stop-me' } }));
    await vi.waitFor(() => expect(signal).toBeDefined());
    expect(signal?.aborted).toBe(false);

    ws.close();

    await vi.waitFor(() => expect(signal?.aborted).toBe(true));
  });

  it('runs a group chat against the connected Ollama adapter', async () => {
    // The orchestration itself is covered by its own suite; what this pins is the socket
    // branch that hands it the adapter and the abort signal. The Ollama double cannot
    // generate, so the room reports the failure back over the same socket.
    ollamaConnected = () => true;
    try {
      const data = await roundTrip(
        JSON.stringify({
          type: 'group_chat',
          payload: {
            roomId: 'room-live',
            messages: [{ id: 'u1', role: 'user', content: 'hello', timestamp: new Date().toISOString() }],
            agents: [
              {
                id: 'agent-1',
                name: 'Scout',
                role: 'researcher',
                model: 'missing-model',
                avatar: 'S',
                colorA: '#111',
                colorB: '#222',
                skillIds: [],
                workflowIds: [],
                capabilities: {},
              },
            ],
            agentOrder: ['agent-1'],
            rounds: 1,
            systemPrompt: '',
          },
        }),
        // Whatever the room decides, it answers on this socket rather than going silent.
        (d) => d.type === 'group_finished' || d.type === 'error' || d.type === 'group_turn',
        8000,
      );

      // The socket branch is what is pinned here: a room that cannot generate still reports
      // its turns and its end over the same connection.
      expect(['group_finished', 'error', 'group_turn']).toContain(data.type);
    } finally {
      ollamaConnected = () => false;
    }
  }, 12_000);

  it('closes cleanly when a socket goes away mid-room', async () => {
    // The room's turn is still in flight when the client leaves. The close has to abort the
    // controller the server registered for it and drop the listener, without a crash — and the
    // orchestration that is left waiting is the double's own promise, never awaited here.
    ollamaConnected = () => true;
    ollamaChatImpl = () => new Promise<string>(() => {});
    try {
      const { ws, frames } = await openCollecting();
      ws.send(
        JSON.stringify({
          type: 'group_chat',
          payload: {
            roomId: 'room-abandoned',
            messages: [],
            agents: [
              {
                id: 'agent-1',
                name: 'Scout',
                role: 'researcher',
                model: 'slow-model',
                avatar: 'S',
                colorA: '#111',
                colorB: '#222',
                skillIds: [],
                workflowIds: [],
                capabilities: {},
              },
            ],
            agentOrder: ['agent-1'],
            rounds: 1,
            systemPrompt: '',
          },
        }),
      );
      // The turn started, so the close lands while the room is still working.
      await vi.waitFor(() => expect(frames.some((frame) => frame.type === 'group_turn')).toBe(true));

      const closed = new Promise<void>((resolve) => ws.on('close', () => resolve()));
      ws.close();
      await closed;

      // The server is still serving other clients afterwards.
      const { ws: next, frames: nextFrames } = await openCollecting();
      modelDownloadManager.emit('event', { type: 'still_alive' });
      await vi.waitFor(() => expect(nextFrames).toContainEqual({ type: 'still_alive' }));
      next.close();
    } finally {
      ollamaConnected = () => false;
      ollamaChatImpl = async () => {
        throw new Error('the Ollama double cannot generate');
      };
    }
  }, 12_000);

  it('keeps serving after a client drops without a close handshake', async () => {
    // `terminate()` is an abrupt disconnect. `ws` reports it as a close rather than an error,
    // so the socket-level `error` handler is not what runs here — but the server must still be
    // serving, with the dead client's entry gone from the broadcast list.
    const { ws, frames } = await openCollecting();
    ws.terminate();
    await vi.waitFor(() => expect(frames.length).toBeGreaterThanOrEqual(0));

    const { ws: next, frames: nextFrames } = await openCollecting();
    modelDownloadManager.emit('event', { type: 'after_drop' });
    await vi.waitFor(() => expect(nextFrames).toContainEqual({ type: 'after_drop' }));
    next.close();
  });
});
