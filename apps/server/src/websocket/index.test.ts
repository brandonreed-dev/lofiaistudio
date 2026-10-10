import { createServer, type Server } from 'http';
import type { AddressInfo } from 'net';
import { WebSocket } from 'ws';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanupIsolatedStore } from '../test-utils/cleanupStore.js';
import { TEST_LAUNCH_TOKEN } from '../test-utils/transportAuth.js';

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

const registry = {
  findModel: (modelId: string, runtime?: string) => findModelImpl(modelId, runtime),
  get: () => ({ isConnected: () => ollamaConnected() }),
  // Test adapters report isConnected: true and need no real handshake.
  ensureConnected: async (adapter: { isConnected: () => boolean }) => adapter.isConnected(),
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

describe('createWebSocketServer /ws router', () => {
  it('closes a socket that does not present the launch token', async () => {
    const closed = new Promise<number>((resolve) => {
      const ws = new WebSocket(wsUrlWithoutToken());
      ws.on('close', (code) => resolve(code));
    });

    // 1008 = policy violation, the same code the session-token guard uses.
    await expect(closed).resolves.toBe(1008);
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

  it('rejects group chat with a typed error when Ollama is not connected', async () => {
    findModelImpl = async () => undefined;
    ollamaConnected = () => false;

    const data = await roundTrip(
      JSON.stringify({
        type: 'group_chat',
        payload: { roomId: 'room-1', messages: [], agents: [], agentOrder: [], rounds: 1, systemPrompt: '' },
      }),
      (d) => d.type === 'error' && d.requestId === 'room-1',
    );

    expect(String(data.error)).toBe('Ollama adapter not connected');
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
