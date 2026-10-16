import { describe, expect, it } from 'vitest';
import {
  TELEGRAM_ERROR_HINTS,
  TelegramAbortError,
  TelegramApiError,
  chatTitleOf,
  createTelegramClient,
  fromNameOf,
  normalizeTelegramError,
  parseUpdates,
} from './telegramClient';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** Records every call and answers with `body`. */
function recordingFetch(body: unknown, status = 200) {
  const calls: Array<{ url: string; payload: Record<string, unknown> }> = [];
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), payload: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown> });
    return jsonResponse(body, status);
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

describe('parseUpdates', () => {
  it('flattens a private message', () => {
    const updates = parseUpdates([
      {
        update_id: 7,
        message: {
          message_id: 42,
          date: 1_700_000_000,
          text: '  hello bot  ',
          chat: { id: 12345, type: 'private', first_name: 'Brandon' },
          from: { first_name: 'Brandon', username: 'brandon' },
        },
      },
    ]);

    expect(updates).toEqual([
      {
        updateId: 7,
        messageId: 42,
        chatId: '12345',
        chatTitle: 'Brandon',
        chatType: 'private',
        fromName: 'Brandon',
        text: 'hello bot',
        date: new Date(1_700_000_000 * 1000).toISOString(),
      },
    ]);
  });

  it('keeps a group chat id negative and prefers the chat title', () => {
    const [update] = parseUpdates([
      {
        update_id: 1,
        message: {
          message_id: 2,
          text: 'hi',
          chat: { id: -100123, type: 'supergroup', title: 'Local AI' },
          from: { first_name: 'Brandon' },
        },
      },
    ]);

    expect(update?.chatId).toBe('-100123');
    expect(update?.chatTitle).toBe('Local AI');
    expect(update?.chatType).toBe('supergroup');
  });

  it('reads a channel post, which carries no `from`', () => {
    const [update] = parseUpdates([
      {
        update_id: 3,
        channel_post: {
          message_id: 9,
          text: 'posted',
          chat: { id: -100999, type: 'channel', title: 'Ops Alerts' },
        },
      },
    ]);

    expect(update).toMatchObject({ chatId: '-100999', chatTitle: 'Ops Alerts', fromName: 'Ops Alerts' });
  });

  it('falls back to a media caption when there is no text', () => {
    const [update] = parseUpdates([{ update_id: 4, message: { message_id: 5, caption: 'see this', chat: { id: 1 } } }]);

    expect(update?.text).toBe('see this');
  });

  it('skips our own bot messages', () => {
    const updates = parseUpdates([
      {
        update_id: 1,
        message: { message_id: 1, text: 'echo', chat: { id: 1 }, from: { is_bot: true } },
      },
    ]);

    expect(updates).toEqual([]);
  });

  it('ignores edits, non-message updates and textless media', () => {
    const updates = parseUpdates([
      { update_id: 1, edited_message: { message_id: 1, text: 'changed', chat: { id: 1 } } },
      { update_id: 2, callback_query: { id: 'x' } },
      { update_id: 3, message: { message_id: 3, chat: { id: 1 } } },
      { update_id: 4, message: { message_id: 4, text: 'ok', chat: {} } },
      { update_id: 'nope' },
    ]);

    expect(updates).toEqual([]);
  });

  it('tolerates a non-array payload', () => {
    expect(parseUpdates(undefined)).toEqual([]);
    expect(parseUpdates({ ok: true })).toEqual([]);
  });
});

describe('chatTitleOf / fromNameOf', () => {
  it('prefers a title, then a name, then a username, then the id', () => {
    expect(chatTitleOf({ chat: { title: 'Team', id: 1 } })).toBe('Team');
    expect(chatTitleOf({ chat: { id: 1 }, from: { first_name: 'Ada' } })).toBe('Ada');
    expect(chatTitleOf({ chat: { id: 1, username: 'ada' } })).toBe('ada');
    expect(chatTitleOf({ chat: { id: 1 } })).toBe('1');
    expect(chatTitleOf({})).toBe('');
  });

  it('falls back to the sender chat, then to "unknown"', () => {
    expect(fromNameOf({ sender_chat: { title: 'Channel' } })).toBe('Channel');
    expect(fromNameOf({})).toBe('unknown');
  });
});

describe('normalizeTelegramError', () => {
  it('maps the codes the UI acts on', () => {
    expect(normalizeTelegramError(401, { description: 'Unauthorized' }).code).toBe('invalid-token');
    expect(normalizeTelegramError(409, { description: 'Conflict' }).code).toBe('already-polling');
    expect(normalizeTelegramError(429, { description: 'Too Many', parameters: { retry_after: 12 } })).toMatchObject({
      code: 'rate-limited',
      retryAfterSeconds: 12,
    });
  });

  it('prefers the body error_code over the HTTP status', () => {
    // Telegram can answer 200 with `ok:false`, so the code inside the body wins.
    expect(normalizeTelegramError(200, { error_code: 401, description: 'Unauthorized' }).code).toBe('invalid-token');
    expect(normalizeTelegramError(200, { error_code: 409, description: 'Conflict' }).code).toBe('already-polling');
    expect(
      normalizeTelegramError(200, { error_code: 429, description: 'Slow down', parameters: { retry_after: 3 } }),
    ).toMatchObject({ code: 'rate-limited', retryAfterSeconds: 3 });
  });

  it('recognises an active webhook and an unreachable chat', () => {
    const webhook = "Bad Request: can't use getUpdates method while webhook is active";
    expect(normalizeTelegramError(400, { description: webhook }).code).toBe('webhook-conflict');
    expect(normalizeTelegramError(400, { description: 'Bad Request: chat not found' }).code).toBe('chat-not-found');
    expect(normalizeTelegramError(403, { description: 'Forbidden: bot was blocked by the user' }).code).toBe(
      'chat-not-found',
    );
    expect(normalizeTelegramError(400, { description: 'Bad Request: not enough rights' }).code).toBe('chat-not-found');
  });

  it('falls back to unknown and keeps the platform wording', () => {
    const error = normalizeTelegramError(500, { description: 'Internal' });

    expect(error.code).toBe('unknown');
    expect(error.message).toBe('Internal');
  });

  it('describes a failure with no body at all', () => {
    expect(normalizeTelegramError(503, undefined).message).toContain('503');
  });

  it('has a hint for every code it can produce', () => {
    for (const hint of Object.values(TELEGRAM_ERROR_HINTS)) expect(hint.length).toBeGreaterThan(0);
  });
});

describe('TelegramApiError', () => {
  it('is an Error with a name', () => {
    const error = new TelegramApiError('boom', 'unknown');

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('TelegramApiError');
  });
});

/** A fetch that never resolves but rejects when its signal aborts. */
function hangingFetch() {
  return (async (_url: unknown, init?: RequestInit) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        const error = new Error('The operation was aborted');
        error.name = 'AbortError';
        reject(error);
      });
    })) as unknown as typeof fetch;
}

describe('createTelegramClient', () => {
  it('resolves the bot identity from getMe', async () => {
    const { calls, fetchImpl } = recordingFetch({
      ok: true,
      result: { id: 1, username: 'my_bot', first_name: 'My Bot', can_join_groups: true },
    });

    const me = await createTelegramClient({ token: 'tok', fetchImpl }).getMe();

    expect(calls[0]?.url).toBe('https://api.telegram.org/bottok/getMe');
    expect(me).toEqual({
      id: 1,
      username: 'my_bot',
      firstName: 'My Bot',
      canJoinGroups: true,
      canReadAllGroupMessages: false,
    });
  });

  it('long-polls with the offset, the timeout window and the consumed update kinds', async () => {
    const { calls, fetchImpl } = recordingFetch({
      ok: true,
      result: [{ update_id: 5, message: { message_id: 1, text: 'hi', chat: { id: 9 } } }],
    });

    const updates = await createTelegramClient({ token: 'tok', fetchImpl }).getUpdates(5, 30);

    expect(calls[0]?.payload).toEqual({ offset: 5, timeout: 30, allowed_updates: ['message', 'channel_post'] });
    expect(updates).toHaveLength(1);
    expect(updates[0]?.text).toBe('hi');
  });

  it('sends plain text so model output is never parsed as markup', async () => {
    const { calls, fetchImpl } = recordingFetch({ ok: true, result: { message_id: 77 } });

    const sent = await createTelegramClient({ token: 'tok', fetchImpl }).sendMessage('9', '<b>hi</b>');

    expect(calls[0]?.payload).toEqual({ chat_id: '9', text: '<b>hi</b>' });
    expect(calls[0]?.payload).not.toHaveProperty('parse_mode');
    expect(sent.messageId).toBe(77);
  });

  it('clears a webhook before polling', async () => {
    const { calls, fetchImpl } = recordingFetch({ ok: true, result: true });

    await createTelegramClient({ token: 'tok', fetchImpl }).deleteWebhook();

    expect(calls[0]?.url).toBe('https://api.telegram.org/bottok/deleteWebhook');
    expect(calls[0]?.payload).toEqual({ drop_pending_updates: false });
  });

  it('raises a typed error when Telegram answers ok:false over HTTP 200', async () => {
    const { fetchImpl } = recordingFetch({ ok: false, error_code: 401, description: 'Unauthorized' });

    await expect(createTelegramClient({ token: 'bad', fetchImpl }).getMe()).rejects.toMatchObject({
      code: 'invalid-token',
    });
  });

  it('raises a typed error for a body it cannot read', async () => {
    const fetchImpl = (async () => new Response('not json', { status: 200 })) as unknown as typeof fetch;

    await expect(createTelegramClient({ token: 'tok', fetchImpl }).getMe()).rejects.toMatchObject({ code: 'unknown' });
  });

  it('reports an unreachable API distinctly from a refusal', async () => {
    const fetchImpl = (async () => {
      throw new Error('getaddrinfo ENOTFOUND api.telegram.org');
    }) as unknown as typeof fetch;

    await expect(createTelegramClient({ token: 'tok', fetchImpl }).getMe()).rejects.toMatchObject({
      code: 'unreachable',
    });
  });

  it('times out a call that never answers', async () => {
    const client = createTelegramClient({ token: 'tok', fetchImpl: hangingFetch(), timeoutMs: 5 });

    await expect(client.getMe()).rejects.toMatchObject({ code: 'timeout' });
  });

  it('surfaces a caller abort as an abort, not a failure', async () => {
    const client = createTelegramClient({ token: 'tok', fetchImpl: hangingFetch(), timeoutMs: 60_000 });
    const controller = new AbortController();

    const pending = client.getMe(controller.signal);
    controller.abort();

    await expect(pending).rejects.toBeInstanceOf(TelegramAbortError);
  });
});
