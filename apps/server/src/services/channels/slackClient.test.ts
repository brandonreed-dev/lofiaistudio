import { afterEach, describe, expect, it, vi } from 'vitest';
import { SLACK_ERROR_HINTS, SlackApiError, createSlackClient } from './slackClient.js';

/**
 * The Slack Web API slice.
 *
 * Every assertion here is about the envelope: Slack answers 200 with `{ ok: false, error }` for
 * most failures, so a client that only checks the HTTP status turns a revoked token into "success"
 * with no data. The mapping from `error` to a stable code is what the panel's hint depends on.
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

describe('createSlackClient', () => {
  it('identifies the bot with auth.test', async () => {
    const fetch = stubFetch({ ok: true, user: 'lofi', team: 'Acme', team_id: 'T1' });

    const identity = await createSlackClient({ token: 'xoxb-1' }).authTest();

    expect(identity).toEqual({ botName: 'lofi', teamName: 'Acme', teamId: 'T1' });
    expect(fetch.mock.calls[0]?.[0]).toBe('https://slack.com/api/auth.test');
    const init = fetch.mock.calls[0]?.[1] as RequestInit;
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer xoxb-1');
  });

  it('asks for the socket URL with the app token it is handed', async () => {
    const fetch = stubFetch({ ok: true, url: 'wss://wss-primary.slack.com/link/?ticket=abc' });

    const url = await createSlackClient({ token: 'xoxb-1' }).openSocketUrl('xapp-1');

    expect(url).toBe('wss://wss-primary.slack.com/link/?ticket=abc');
    expect(fetch.mock.calls[0]?.[0]).toBe('https://slack.com/api/apps.connections.open');
    expect((fetch.mock.calls[0]?.[1] as RequestInit).headers).toMatchObject({ Authorization: 'Bearer xapp-1' });
  });

  it('reports Socket Mode being off rather than a missing URL', async () => {
    stubFetch({ ok: false, error: 'not_allowed_token_type' });

    await expect(createSlackClient({ token: 'xoxb-1' }).openSocketUrl('xapp-1')).rejects.toThrow(SlackApiError);
    await expect(createSlackClient({ token: 'xoxb-1' }).openSocketUrl('xapp-1')).rejects.toMatchObject({
      code: 'unknown',
    });

    stubFetch({ ok: true });
    await expect(createSlackClient({ token: 'xoxb-1' }).openSocketUrl('xapp-1')).rejects.toMatchObject({
      code: 'webhook-conflict',
    });
  });

  it('posts a message and returns its ts', async () => {
    const fetch = stubFetch({ ok: true, ts: '1700000000.000100' });

    const sent = await createSlackClient({ token: 'xoxb-1' }).postMessage('C123', 'hello');

    expect(sent).toEqual({ ts: '1700000000.000100' });
    const body = JSON.parse(String((fetch.mock.calls[0]?.[1] as RequestInit).body)) as Record<string, unknown>;
    expect(body).toEqual({ channel: 'C123', text: 'hello' });
  });

  it('maps Slack\u2019s error strings onto the codes the panel hints on', async () => {
    const cases: Array<[string, string]> = [
      ['invalid_auth', 'invalid-token'],
      ['token_revoked', 'invalid-token'],
      ['missing_scope', 'invalid-token'],
      ['channel_not_found', 'chat-not-found'],
      ['not_in_channel', 'chat-not-found'],
      ['ratelimited', 'rate-limited'],
      ['something_new', 'unknown'],
    ];

    for (const [error, code] of cases) {
      stubFetch({ ok: false, error });
      const failure = await createSlackClient({ token: 'xoxb-1' })
        .authTest()
        .catch((thrown: unknown) => thrown as SlackApiError);
      expect(failure).toMatchObject({ code });
      // Every code the client can produce has a hint, or the UI shows an empty line.
      expect(SLACK_ERROR_HINTS[failure.code]).toBeTruthy();
    }
  });

  it('treats a 401 as a bad token even with no error body', async () => {
    stubFetch({}, 401);

    await expect(createSlackClient({ token: 'xoxb-1' }).authTest()).rejects.toMatchObject({ code: 'invalid-token' });
  });

  it('names an unreachable Slack as unreachable', async () => {
    fetchMock = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(createSlackClient({ token: 'xoxb-1' }).authTest()).rejects.toMatchObject({ code: 'unreachable' });
  });

  it('lists the conversations the app can see', async () => {
    stubFetch({
      ok: true,
      channels: [
        { id: 'C1', name: 'general' },
        { id: '', name: 'broken' },
      ],
    });

    const conversations = await createSlackClient({ token: 'xoxb-1' }).listConversations();

    expect(conversations).toEqual([{ id: 'C1', name: 'general' }]);
  });
});

describe('createSlackClient — the socket', () => {
  /**
   * A real `ws` server, because this wrapper is the one part that cannot be faked: it is `ws`'
   * event names and close semantics that the relay depends on.
   */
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

  it('delivers parsed frames, and ignores one that is not JSON', async () => {
    await withServer(async (url, server) => {
      server.on('connection', (socket) => {
        // After a tick: the client attaches its listener once `openSocket` resolves.
        setTimeout(() => {
          socket.send(JSON.stringify({ type: 'hello' }));
          socket.send('not json');
          socket.send(JSON.stringify({ type: 'events_api', envelope_id: 'e1' }));
        }, 10);
      });

      const socket = await createSlackClient({ token: 'xoxb-1' }).openSocket(url);
      const frames: unknown[] = [];
      socket.onMessage((frame) => frames.push(frame));

      await vi.waitFor(() => expect(frames).toHaveLength(2));
      expect(frames).toEqual([{ type: 'hello' }, { type: 'events_api', envelope_id: 'e1' }]);
      socket.close();
    });
  });

  it('sends an envelope ack, and reports a close with its reason', async () => {
    await withServer(async (url, server) => {
      const received: string[] = [];
      server.on('connection', (socket) => {
        socket.on('message', (data) => {
          received.push(String(data));
          socket.close(1000, 'bye');
        });
      });

      const socket = await createSlackClient({ token: 'xoxb-1' }).openSocket(url);
      const closed = new Promise<Error | undefined>((resolve) => socket.onClose(resolve));

      await socket.send({ envelope_id: 'e1' });
      const error = await closed;

      expect(received).toEqual([JSON.stringify({ envelope_id: 'e1' })]);
      expect(error?.message).toContain('Slack socket closed (1000: bye)');
    });
  });

  it('unsubscribes cleanly, so a torn-down relay stops hearing frames', async () => {
    await withServer(async (url, server) => {
      let peer: import('ws').WebSocket | undefined;
      server.on('connection', (socket) => {
        peer = socket;
      });

      const socket = await createSlackClient({ token: 'xoxb-1' }).openSocket(url);
      const frames: unknown[] = [];
      const off = socket.onMessage((frame) => frames.push(frame));
      off();

      await vi.waitFor(() => expect(peer).toBeDefined());
      peer!.send(JSON.stringify({ type: 'hello' }));
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(frames).toEqual([]);
      socket.close();
    });
  });
});
