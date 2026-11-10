import { describe, expect, it } from 'vitest';
import { createCraftClient, CRAFT_CLIENT_INFO, CRAFT_PROTOCOL_VERSION, type CraftTransport } from './craftClient.js';

/**
 * The client, over a fake transport.
 *
 * No process is spawned: the transport is the seam, so every branch — the handshake, a server→client
 * request, an unknown notification, an error frame, a timeout, a close mid-call — is reachable in a
 * unit test. That is the `processSupervisor` split applied to a protocol rather than a state machine.
 *
 * The fake **answers requests as they are sent** (`onRequest`) instead of the test guessing how many
 * microtasks a promise chain needs before `tools/list` goes out. A test that counts ticks breaks the
 * first time the implementation gains an `await`.
 */

interface Harness {
  transport: CraftTransport;
  /** Everything the client sent, in order. */
  sent: Record<string, unknown>[];
  /** Deliver one message to the client, as the peer would. */
  deliver: (message: unknown) => void;
  /** Deliver a raw line, including junk that is not JSON. */
  deliverRaw: (line: string) => void;
  /** Simulate the peer closing. */
  close: (error?: Error) => void;
  /** Whether the client asked the transport to close. */
  closedByClient: () => boolean;
  /** The methods the client has sent, for ordering assertions. */
  methods: () => string[];
}

interface HarnessOptions {
  /** The result to answer a request with. `undefined` leaves it unanswered (for timeouts). */
  onRequest?: (message: Record<string, unknown>) => unknown;
  stderr?: string[];
}

function harness(options: HarnessOptions = {}): Harness {
  const lineHandlers: ((line: string) => void)[] = [];
  const closeHandlers: ((error?: Error) => void)[] = [];
  const sent: Record<string, unknown>[] = [];
  const stderr = options.stderr ?? [];
  let closed = false;

  const deliver = (message: unknown): void => {
    for (const handler of lineHandlers) handler(JSON.stringify(message));
  };

  const transport: CraftTransport = {
    send(message) {
      const record = message as Record<string, unknown>;
      sent.push(record);

      const id = record['id'];
      if (!options.onRequest || typeof record['method'] !== 'string' || typeof id !== 'number') return;
      const result = options.onRequest(record);
      if (result === undefined) return;
      // Answer on the next tick, the way a real peer would, so the pending map is armed first.
      queueMicrotask(() => deliver({ jsonrpc: '2.0', id, result }));
    },
    onLine(handler) {
      lineHandlers.push(handler);
      return () => {
        const at = lineHandlers.indexOf(handler);
        if (at >= 0) lineHandlers.splice(at, 1);
      };
    },
    onClose(handler) {
      closeHandlers.push(handler);
      return () => {
        const at = closeHandlers.indexOf(handler);
        if (at >= 0) closeHandlers.splice(at, 1);
      };
    },
    close() {
      closed = true;
    },
    stderrTail() {
      return stderr;
    },
  };

  return {
    transport,
    sent,
    deliver,
    deliverRaw(line) {
      for (const handler of lineHandlers) handler(line);
    },
    close(error) {
      for (const handler of closeHandlers) handler(error);
    },
    closedByClient: () => closed,
    methods: () => sent.flatMap((message) => (typeof message['method'] === 'string' ? [message['method']] : [])),
  };
}

/** The answer a healthy Craft server gives: the handshake, and `tools/list`. Nothing else. */
function healthyServer(tools: unknown[] = []) {
  return (message: Record<string, unknown>): unknown => {
    if (message['method'] === 'initialize') {
      return {
        protocolVersion: CRAFT_PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: 'photocraft', version: '0.22.0' },
      };
    }
    if (message['method'] === 'tools/list') return { tools };
    // `tools/call` is the subject of most tests below, so the fake leaves it unanswered and the
    // test supplies its own result. A blanket `{}` would answer the call before the assertion.
    return undefined;
  };
}

describe('createCraftClient — the handshake', () => {
  it('sends initialize with the protocol version and this client, then confirms it', async () => {
    const h = harness({ onRequest: healthyServer() });
    const client = createCraftClient(h.transport);

    const info = await client.initialize();

    expect(h.methods()).toEqual(['initialize', 'notifications/initialized']);
    const first = h.sent[0];
    expect((first?.['params'] as Record<string, unknown>)['protocolVersion']).toBe(CRAFT_PROTOCOL_VERSION);
    expect((first?.['params'] as Record<string, unknown>)['clientInfo']).toEqual(CRAFT_CLIENT_INFO);

    // The confirmation carries no id: a notification has no answer.
    expect(h.sent[1]?.['id']).toBeUndefined();
    expect(info).toMatchObject({ name: 'photocraft', version: '0.22.0' });
  });

  it('takes the protocol version the server answered with, not the one it asked for', async () => {
    const h = harness({
      onRequest: () => ({ protocolVersion: '2024-11-05', serverInfo: { name: 'older' } }),
    });
    const client = createCraftClient(h.transport);

    expect((await client.initialize()).protocolVersion).toBe('2024-11-05');
  });

  it('initialises once, however many callers ask', async () => {
    const h = harness({ onRequest: healthyServer() });
    const client = createCraftClient(h.transport);

    await Promise.all([client.initialize(), client.initialize(), client.initialize()]);

    expect(h.methods().filter((method) => method === 'initialize')).toHaveLength(1);
  });

  it('does not cache a failed handshake, so a retry after the app starts works', async () => {
    let attempt = 0;
    const h = harness({
      onRequest: (message) => {
        attempt += 1;
        if (attempt === 1) return undefined; // the first initialize is answered by the test, below
        return healthyServer()(message);
      },
    });
    const client = createCraftClient(h.transport);

    const failing = client.initialize();
    // Deliver the error frame the fake declined to send.
    const first = h.sent[0];
    h.deliver({ jsonrpc: '2.0', id: first?.['id'], error: { code: -32000, message: 'engine not ready' } });
    await expect(failing).rejects.toThrow('engine not ready (-32000)');

    await expect(client.initialize()).resolves.toMatchObject({ name: 'photocraft' });
    expect(h.methods().filter((method) => method === 'initialize')).toHaveLength(2);
  });
});

describe('createCraftClient — tools', () => {
  it('normalises a tool, keeping its schema and annotations', async () => {
    const h = harness({
      onRequest: healthyServer([
        {
          name: 'doc_new',
          title: 'New document',
          description: 'Create one.',
          inputSchema: { type: 'object', properties: { width: { type: 'number' } } },
          annotations: { readOnlyHint: false, destructiveHint: true },
        },
        { name: 'command_list', annotations: { readOnlyHint: true } },
      ]),
    });
    const client = createCraftClient(h.transport);

    const tools = await client.listTools();

    expect(tools).toHaveLength(2);
    expect(tools[0]).toMatchObject({
      name: 'doc_new',
      title: 'New document',
      annotations: { readOnlyHint: false, destructiveHint: true },
    });
    expect(tools[0]?.inputSchema).toMatchObject({ type: 'object' });
    expect(tools[1]?.annotations).toMatchObject({ readOnlyHint: true });
    // `tools()` is the cache, not a second round trip.
    expect(client.tools()).toHaveLength(2);
  });

  it('drops an entry with no usable name rather than emitting a nameless tool', async () => {
    const h = harness({
      onRequest: healthyServer([{ description: 'no name' }, { name: '' }, { name: 'doc_open' }, 'not an object']),
    });
    const client = createCraftClient(h.transport);

    expect((await client.listTools()).map((tool) => tool.name)).toEqual(['doc_open']);
  });

  it('answers a second listTools from the cache', async () => {
    const h = harness({ onRequest: healthyServer([{ name: 'doc_open' }]) });
    const client = createCraftClient(h.transport);

    await client.listTools();
    await client.listTools();

    expect(h.methods().filter((method) => method === 'tools/list')).toHaveLength(1);
  });
});

describe('createCraftClient — tool calls', () => {
  /** A connected client whose calls the test answers itself, so the result shape is the subject. */
  async function connected(maxResultChars = 20): Promise<{ h: Harness; client: ReturnType<typeof createCraftClient> }> {
    const h = harness({ onRequest: healthyServer() });
    const client = createCraftClient(h.transport, { maxResultChars });
    await client.initialize();
    return { h, client };
  }

  /**
   * Wait until the client has sent a frame for `method`.
   *
   * `callTool` sends `tools/call` *after* awaiting the handshake, so it is not on the wire when the
   * call expression returns. Waiting for the frame beats counting microtasks.
   */
  async function sentFor(h: Harness, method: string): Promise<Record<string, unknown>> {
    for (let attempt = 0; attempt < 50; attempt += 1) {
      const found = [...h.sent].reverse().find((message) => message['method'] === method);
      if (found) return found;
      await new Promise((resolve) => setImmediate(resolve));
    }
    throw new Error(`the client never sent ${method}`);
  }

  /** Answer the call the client just made. */
  async function answer(h: Harness, result: unknown): Promise<void> {
    const call = await sentFor(h, 'tools/call');
    h.deliver({ jsonrpc: '2.0', id: call['id'], result });
  }

  it('sends the tool name and arguments, and joins the text blocks', async () => {
    const { h, client } = await connected(1000);
    const call = client.callTool('doc_inspect', { index: 0 });

    const sent = await sentFor(h, 'tools/call');
    expect(sent['params']).toEqual({ name: 'doc_inspect', arguments: { index: 0 } });

    await answer(h, {
      content: [
        { type: 'text', text: '1200x800' },
        { type: 'text', text: 'RGB' },
      ],
    });
    await expect(call).resolves.toEqual({ text: '1200x800\nRGB', isError: false, truncated: false });
  });

  it('names a non-text block instead of returning an empty string', async () => {
    const { h, client } = await connected(1000);
    const call = client.callTool('render_preview');

    await answer(h, { content: [{ type: 'image', data: '…' }] });
    await expect(call).resolves.toMatchObject({ text: '[image]' });
  });

  it('falls back to structured content when there is no text block', async () => {
    const { h, client } = await connected(1000);
    const call = client.callTool('command_list');

    await answer(h, { structuredContent: { count: 26 } });
    await expect(call).resolves.toMatchObject({ text: '{\n  "count": 26\n}' });
  });

  it('reports `isError` and truncation as facts', async () => {
    const { h, client } = await connected(10);
    const call = client.callTool('command_run', { id: 'nope' });

    await answer(h, { isError: true, content: [{ type: 'text', text: 'x'.repeat(40) }] });
    const result = await call;

    expect(result.isError).toBe(true);
    expect(result.truncated).toBe(true);
    expect(result.text).toContain('truncated 30 characters');
  });

  it('rejects a call the server refuses, quoting its code', async () => {
    const { h, client } = await connected();
    const call = client.callTool('doc_open', { path: 'C:\\secret.psd' });

    const sent = await sentFor(h, 'tools/call');
    h.deliver({
      jsonrpc: '2.0',
      id: sent['id'],
      error: { code: -32602, message: 'path is outside the granted roots' },
    });

    await expect(call).rejects.toThrow('path is outside the granted roots (-32602)');
  });
});

describe('createCraftClient — the protocol edges', () => {
  it('ignores a line that is not JSON, then keeps working', async () => {
    const h = harness({ onRequest: healthyServer() });
    const client = createCraftClient(h.transport);

    h.deliverRaw('photocraft 0.22.0 — loading engine…');
    h.deliverRaw('{"half": ');

    await expect(client.initialize()).resolves.toMatchObject({ name: 'photocraft' });
  });

  it('answers a server→client request with -32601 instead of hanging', async () => {
    const h = harness({ onRequest: healthyServer() });
    const client = createCraftClient(h.transport);
    await client.initialize();

    h.deliver({ jsonrpc: '2.0', id: 'srv-1', method: 'roots/list' });

    const reply = h.sent.at(-1);
    expect(reply?.['id']).toBe('srv-1');
    expect(reply?.['error']).toMatchObject({ code: -32601 });
  });

  it('ignores a notification — no id, no answer', async () => {
    const h = harness({ onRequest: healthyServer() });
    const client = createCraftClient(h.transport);
    await client.initialize();
    const before = h.sent.length;

    h.deliver({ jsonrpc: '2.0', method: 'notifications/progress', params: { progress: 10 } });

    expect(h.sent).toHaveLength(before);
  });

  it('times a request out rather than leaving the caller waiting for ever', async () => {
    const h = harness({ onRequest: () => undefined });
    const client = createCraftClient(h.transport, { requestTimeoutMs: 5 });

    await expect(client.initialize()).rejects.toThrow(/did not answer within 0 s|did not answer within 1 s/);
  });

  it('rejects everything in flight when the app closes, quoting stderr', async () => {
    const h = harness({ onRequest: () => undefined, stderr: ['error: unknown flag --bridge'] });
    const client = createCraftClient(h.transport);

    const call = client.initialize();
    h.close(new Error('the app exited with code 2'));

    await expect(call).rejects.toThrow(/unknown flag --bridge/);
    expect(client.closed).toBe(true);
  });

  it('refuses a request after dispose, and disposes the transport once', async () => {
    const h = harness({ onRequest: healthyServer() });
    const client = createCraftClient(h.transport);
    await client.initialize();

    client.dispose();
    client.dispose();

    expect(client.closed).toBe(true);
    expect(h.closedByClient()).toBe(true);
    await expect(client.callTool('doc_inspect')).rejects.toThrow(/closed/i);
  });
});
