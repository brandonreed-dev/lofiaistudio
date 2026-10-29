import { afterEach, describe, expect, it, vi } from 'vitest';
import { DISCORD_ERROR_HINTS, DiscordApiError, createDiscordClient } from './discordClient.js';

/**
 * The Discord REST slice.
 *
 * Two things matter here and nowhere else: the `Bot <token>` header (Discord, unlike the others,
 * does not take a bare bearer token) and the mapping from HTTP status to a code — a 401 is a bad
 * token, a 403/404 is a channel the bot cannot see, and a 429 is worth retrying.
 */
let fetchMock: ReturnType<typeof vi.fn>;

function stubFetch(body: unknown, status = 200) {
  fetchMock = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const client = () => createDiscordClient({ token: 'bot-token' });

describe('createDiscordClient', () => {
  it('identifies the bot, with a Bot-prefixed authorization header', async () => {
    const fetch = stubFetch({ id: 'B1', username: 'lofi' });

    expect(await client().whoAmI()).toEqual({ id: 'B1', username: 'lofi' });
    expect(fetch.mock.calls[0]?.[0]).toBe('https://discord.com/api/v10/users/@me');
    expect((fetch.mock.calls[0]?.[1] as RequestInit).headers).toMatchObject({ Authorization: 'Bot bot-token' });
  });

  it('turns the gateway host into a versioned socket URL', async () => {
    stubFetch({ url: 'wss://gateway.discord.gg' });

    expect(await client().gatewayUrl()).toBe('wss://gateway.discord.gg/?v=10&encoding=json');
  });

  it('posts a message and returns its id', async () => {
    const fetch = stubFetch({ id: 'm1' });

    expect(await client().postMessage('C1', 'hello')).toEqual({ messageId: 'm1' });
    const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://discord.com/api/v10/channels/C1/messages');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ content: 'hello' });
  });

  it('lists only text channels across the guilds the bot is in', async () => {
    let call = 0;
    fetchMock = vi.fn(async (url: string) => {
      call += 1;
      if (call === 1) return new Response(JSON.stringify([{ id: 'G1' }]), { status: 200 });
      expect(String(url)).toContain('/guilds/G1/channels');
      return new Response(
        JSON.stringify([
          { id: 'C1', name: 'general', type: 0 },
          { id: 'V1', name: 'voice', type: 2 },
          { id: 'F1', name: 'forum', type: 15 },
        ]),
        { status: 200 },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    // Voice and forum channels cannot take a plain message, so they are not offered.
    expect(await client().listTextChannels()).toEqual([{ id: 'C1', name: 'general' }]);
  });

  it('treats a 204 as an empty body', async () => {
    fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(client().postMessage('C1', 'hello')).rejects.toThrow(TypeError);
  });
});

describe('error mapping', () => {
  const cases: Array<[status: number, code: string]> = [
    [401, 'invalid-token'],
    [403, 'chat-not-found'],
    [404, 'chat-not-found'],
    [429, 'rate-limited'],
    [500, 'unknown'],
  ];

  it('maps every status onto a code with a hint', async () => {
    for (const [status, code] of cases) {
      stubFetch({ message: 'nope', code: 50035 }, status);
      const failure = await client()
        .whoAmI()
        .catch((thrown: unknown) => thrown as DiscordApiError);
      expect(failure).toMatchObject({ code });
      expect(DISCORD_ERROR_HINTS[failure.code]).toBeTruthy();
    }
  });

  it('names an unreachable Discord', async () => {
    fetchMock = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(client().whoAmI()).rejects.toMatchObject({ code: 'unreachable' });
  });
});

describe('the gateway socket', () => {
  /** A real `ws` server: this wrapper is `ws` event names and close semantics. */
  async function withServer(run: (url: string, server: import('ws').WebSocketServer) => Promise<void>): Promise<void> {
    const { WebSocketServer } = await import('ws');
    const server = new WebSocketServer({ port: 0 });
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    try {
      await run(`ws://127.0.0.1:${port}`, server);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }

  it('delivers parsed frames, sends payloads, and reports a close', async () => {
    await withServer(async (url, server) => {
      const received: string[] = [];
      server.on('connection', (socket) => {
        setTimeout(() => socket.send(JSON.stringify({ op: 10, d: { heartbeat_interval: 1000 } })), 10);
        socket.on('message', (data) => {
          received.push(String(data));
          socket.close(4000, 'bye');
        });
      });

      const socket = await client().openSocket(url);
      const frames: unknown[] = [];
      socket.onMessage((frame) => frames.push(frame));
      const closed = new Promise<Error | undefined>((resolve) => socket.onClose(resolve));

      await vi.waitFor(() => expect(frames).toHaveLength(1));
      await socket.send({ op: 2, d: { token: 't' } });
      const error = await closed;

      expect(received).toEqual([JSON.stringify({ op: 2, d: { token: 't' } })]);
      expect(error?.message).toContain('Discord socket closed (4000: bye)');
    });
  });
});
