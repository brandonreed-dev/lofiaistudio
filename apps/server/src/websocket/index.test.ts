import { createServer, type Server } from 'http';
import type { AddressInfo } from 'net';
import { WebSocket } from 'ws';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * End-to-end checks for the /ws router: model resolution, chat streaming,
 * and the group-chat guard. Uses a real http server + real WebSocket client.
 */
let createWebSocketServer: typeof import('./index.js').createWebSocketServer;
let httpServer: Server;
let wss: { close: () => void };
let root: string;

// Mutable registry behavior configured per test.
let findModelImpl: (modelId: string) => Promise<unknown>;
// Default "Ollama not connected" mirrors the production guard; tests that
// stream plain chat never reach it (no agent tools configured there).
let ollamaConnected = () => false;

const registry = {
  findModel: (modelId: string) => findModelImpl(modelId),
  get: () => ({ isConnected: () => ollamaConnected() }),
  // Test adapters report isConnected: true and need no real handshake.
  ensureConnected: async (adapter: { isConnected: () => boolean }) => adapter.isConnected(),
};

function streamingChatAdapter() {
  return {
    isConnected: () => true,
    chat: async (
      _modelId: string,
      _messages: unknown,
      _params: unknown,
      onToken: (token: string) => void
    ) => {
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
  timeoutMs = 4000
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl());
    const timer = setTimeout(() => { ws.close(); reject(new Error('timed out waiting for ws reply')); }, timeoutMs);
    ws.on('open', () => ws.send(send));
    ws.on('message', (raw) => {
      const data = JSON.parse(String(raw)) as Record<string, unknown>;
      if (accept(data)) {
        clearTimeout(timer);
        ws.close();
        resolve(data);
      }
    });
    ws.on('error', (err) => { clearTimeout(timer); reject(err); });
  });
}

const wsUrl = () => {
  const port = (httpServer.address() as AddressInfo).port;
  return `ws://127.0.0.1:${port}/ws`;
};

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'lofi-ws-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  ({ createWebSocketServer } = await import('./index.js'));

  httpServer = createServer();
  wss = createWebSocketServer(httpServer, registry as never, 3001);
  await new Promise<void>((resolve) => httpServer.listen(0, resolve));
});

afterAll(async () => {
  wss.close();
  await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  rmSync(root, { recursive: true, force: true });
});

describe('createWebSocketServer /ws router', () => {
  it('responds with a typed error when the requested text model has no adapter', async () => {
    findModelImpl = async () => undefined;

    const data = await roundTrip(
      JSON.stringify({ type: 'chat', payload: { modelId: 'nope', messages: [], requestId: 'r1' } }),
      (d) => d.type === 'error' && d.requestId === 'r1'
    );

    expect(String(data.error)).toContain('No connected text model');
  });

  it('streams chat tokens and a complete event for a connected model', async () => {
    findModelImpl = async (id: string) =>
      id === 'gemma3' ? { model: { id: 'gemma3', modality: 'text' }, adapter: streamingChatAdapter() } : undefined;

    const tokens: string[] = [];
    const done = new Promise<Record<string, unknown>>((resolve, reject) => {
      const ws = new WebSocket(wsUrl());
      const timer = setTimeout(() => { ws.close(); reject(new Error('timed out waiting for complete')); }, 4000);
      ws.on('open', () => {
        ws.send(JSON.stringify({
          type: 'chat',
          payload: { modelId: 'gemma3', messages: [{ role: 'user', content: 'hi' }], requestId: 'stream-1' },
        }));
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
      (d) => d.type === 'error' && d.requestId === 'room-1'
    );

    expect(String(data.error)).toBe('Ollama adapter not connected');
  });
});