import { afterEach, describe, expect, it, vi } from 'vitest';
import { MATRIX_ERROR_HINTS, MatrixApiError, createMatrixClient, readSync } from './matrixClient.js';

/**
 * The Matrix client, and the `/sync` reader.
 *
 * `readSync` is where every filtering rule lives, so it is tested directly: encrypted events,
 * membership events, our own messages and non-text media must never become a turn.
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

describe('readSync', () => {
  /** One joined room whose timeline holds `events`. */
  function sync(events: unknown[], nextBatch = 'b2') {
    return { next_batch: nextBatch, rooms: { join: { '!room:example.org': { timeline: { events } } } } };
  }

  const message = (overrides: Record<string, unknown> = {}) => ({
    type: 'm.room.message',
    event_id: '$e1',
    content: { msgtype: 'm.text', body: 'hello' },
    ...overrides,
  });

  it('reads the cursor and the text messages', () => {
    const result = readSync(sync([message()]), 'b1');

    expect(result.nextBatch).toBe('b2');
    expect(result.messages).toEqual([{ messageId: '$e1', roomId: '!room:example.org', text: 'hello' }]);
  });

  it('keeps the previous cursor when the server omits one', () => {
    expect(readSync({ rooms: {} }, 'b1').nextBatch).toBe('b1');
    expect(readSync({ rooms: {} }, undefined).nextBatch).toBe('');
  });

  it('ignores membership, encrypted, media and empty events', () => {
    const events = [
      { type: 'm.room.member', event_id: '$m1', content: { membership: 'join' } },
      // An encrypted room delivers this; this client cannot read it, so it must not guess.
      { type: 'm.room.encrypted', event_id: '$c1', content: { ciphertext: 'xx' } },
      message({ event_id: '$i1', content: { msgtype: 'm.image', body: 'photo.png' } }),
      message({ event_id: '$e2', content: { msgtype: 'm.text', body: '   ' } }),
      message({ event_id: '', content: { msgtype: 'm.text', body: 'no id' } }),
    ];

    expect(readSync(sync(events), 'b1').messages).toEqual([]);
  });

  it('treats a message with no msgtype as text', () => {
    // Some bridges omit `msgtype`; the body is still a sentence.
    const result = readSync(sync([message({ content: { body: 'hi' } })]), 'b1');
    expect(result.messages).toHaveLength(1);
  });
});

describe('createMatrixClient', () => {
  it('identifies the account with whoami', async () => {
    const fetch = stubFetch({ user_id: '@lofi:example.org' });

    const identity = await createMatrixClient({ token: 'tok', homeserverUrl: 'https://matrix.org' }).whoAmI();

    expect(identity).toEqual({ userId: '@lofi:example.org' });
    expect(fetch.mock.calls[0]?.[0]).toBe('https://matrix.org/_matrix/client/v3/account/whoami');
    expect((fetch.mock.calls[0]?.[1] as RequestInit).headers).toMatchObject({ Authorization: 'Bearer tok' });
  });

  it('sends `since` on every sync after the first, and asks for a timeout', async () => {
    const fetch = stubFetch({ next_batch: 'b2', rooms: {} });
    const client = createMatrixClient({ token: 'tok', homeserverUrl: 'https://matrix.org' });

    await client.sync(undefined, 0);
    await client.sync('b1', 30_000);

    const [first, second] = fetch.mock.calls.map((call) => String(call[0]));
    expect(first).toContain('timeout=0');
    expect(first).not.toContain('since=');
    expect(second).toContain('since=b1');
    expect(second).toContain('timeout=30000');
  });

  it('posts a text message with a transaction id, as Matrix requires', async () => {
    const fetch = stubFetch({ event_id: '$sent' });
    const client = createMatrixClient({ token: 'tok', homeserverUrl: 'https://matrix.org' });

    const sent = await client.sendMessage('!room:example.org', 'hello', 'txn-1');

    expect(sent).toEqual({ eventId: '$sent' });
    const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
    // The `!` in a room id is a legal path character, so only the colon is escaped.
    expect(url).toContain('/rooms/!room%3Aexample.org/send/m.room.message/txn-1');
    expect(init.method).toBe('PUT');
    expect(JSON.parse(String(init.body))).toEqual({ msgtype: 'm.text', body: 'hello' });
  });

  it('lists joined rooms', async () => {
    stubFetch({ joined_rooms: ['!a:example.org', '!b:example.org'] });

    const rooms = await createMatrixClient({ token: 'tok', homeserverUrl: 'https://matrix.org' }).joinedRooms();

    expect(rooms.map((room) => room.id)).toEqual(['!a:example.org', '!b:example.org']);
  });
});

describe('error mapping', () => {
  const cases: Array<[hash: { errcode?: string }, status: number, code: string]> = [
    [{ errcode: 'M_UNKNOWN_TOKEN' }, 401, 'invalid-token'],
    [{ errcode: 'M_FORBIDDEN' }, 403, 'chat-not-found'],
    [{ errcode: 'M_LIMIT_EXCEEDED' }, 429, 'rate-limited'],
    [{}, 404, 'webhook-conflict'],
    [{ errcode: 'M_UNKNOWN' }, 500, 'unknown'],
  ];

  it('maps every errcode onto a code with a hint', async () => {
    for (const [body, status, code] of cases) {
      stubFetch({ error: 'nope', ...body }, status);
      const failure = await createMatrixClient({ token: 'tok', homeserverUrl: 'https://matrix.org' })
        .whoAmI()
        .catch((thrown: unknown) => thrown as MatrixApiError);
      expect(failure).toMatchObject({ code });
      expect(MATRIX_ERROR_HINTS[failure.code]).toBeTruthy();
    }
  });

  it('names an unreachable homeserver', async () => {
    fetchMock = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      createMatrixClient({ token: 'tok', homeserverUrl: 'https://matrix.org' }).whoAmI(),
    ).rejects.toMatchObject({ code: 'unreachable' });
  });
});
