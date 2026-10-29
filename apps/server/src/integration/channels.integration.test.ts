import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanupIsolatedStore } from '../test-utils/cleanupStore.js';
import { apiRequest } from '../test-utils/transportAuth.js';
import type { AdapterRegistry } from '../adapters/index.js';
import { TelegramAbortError, TelegramApiError } from '../services/channels/telegramClient.js';
import type { TelegramApi, TelegramInboundMessage } from '../services/channels/telegramClient.js';

// Isolated config dir — set before the dynamic db import so the module captures it.
const configDir = mkdtempSync(join(tmpdir(), 'localai-channels-test-'));
process.env.LOFIAISTUDIO_CONFIG_DIR = configDir;

/**
 * Scripted Telegram. Nothing here touches the network: the service is handed this
 * `TelegramApi` through `configure({ createApi })`.
 *
 * `getUpdates` hangs when it has nothing to return (like a real long poll) unless
 * `hang` is cleared — a resolved-empty implementation would spin the relay's
 * `while` loop and hang the suite.
 */
const telegram = {
  me: { id: 1, username: 'my_bot', firstName: 'My Bot', canJoinGroups: true, canReadAllGroupMessages: false },
  pending: [] as TelegramInboundMessage[],
  sent: [] as Array<{ chatId: string; text: string }>,
  failGetMe: null as Error | null,
  hang: false,
  nextMessageId: 500,
};

const api: TelegramApi = {
  getMe: async () => {
    if (telegram.failGetMe) throw telegram.failGetMe;
    return telegram.me;
  },
  getUpdates: (_offset, _timeout, signal) => {
    if (telegram.pending.length > 0) return Promise.resolve(telegram.pending.splice(0));
    if (!telegram.hang) return Promise.resolve([]);
    return new Promise<TelegramInboundMessage[]>((_resolve, reject) => {
      signal?.addEventListener('abort', () => reject(new TelegramAbortError()));
    });
  },
  sendMessage: async (chatId, text) => {
    telegram.sent.push({ chatId, text });
    return { messageId: telegram.nextMessageId++ };
  },
  deleteWebhook: async () => {},
};

const chat = vi.fn(async () => 'the reply');
const registry = {
  findModel: vi.fn(async () => ({ adapter: { chat }, model: { id: 'test-model' } })),
} as unknown as AdapterRegistry;

const { createChannelsRouter } = await import('../routes/api/channels.js');
const { channelService, stopAllChannelRelays } = await import('../services/channels/index.js');

let app: express.Express;

beforeAll(() => {
  channelService.configure(registry, { createApi: () => api, defaultModel: 'test-model' });
  app = express();
  app.use(express.json());
  app.use('/api/channels', createChannelsRouter());
});

/**
 * File-level teardown. Not inside a `describe`: the store is process-wide, so
 * closing it early would leave later suites querying a closed database.
 */
afterAll(async () => {
  stopAllChannelRelays();
  await cleanupIsolatedStore(configDir);
});

function inbound(overrides: Partial<TelegramInboundMessage> = {}): TelegramInboundMessage {
  return {
    updateId: 11,
    messageId: 77,
    chatId: '12345',
    chatTitle: 'Brandon',
    chatType: 'private',
    fromName: 'Brandon',
    text: 'hello bot',
    date: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

/** Create a channel through the API and hand back its id. */
async function createChannel(body: Record<string, unknown> = {}): Promise<string> {
  const res = await apiRequest(app)
    .post('/api/channels')
    .send({ name: 'Brandon DM', botToken: '123456789:AAHsecretpart', agentIds: [], ...body })
    .expect(201);
  return res.body.data.id as string;
}

beforeEach(() => {
  telegram.pending = [];
  telegram.sent = [];
  telegram.failGetMe = null;
  telegram.hang = false;
  chat.mockClear();
  registry.findModel.mockClear();
});

afterEach(() => {
  stopAllChannelRelays();
  for (const channel of channelService.list()) channelService.remove(channel.id);
});

describe('channels API', () => {
  it('creates a channel and never returns the token in the clear', async () => {
    const res = await apiRequest(app)
      .post('/api/channels')
      .send({ name: 'Brandon DM', botToken: '123456789:AAHsecretpart', agentIds: [], behavior: 'respond' })
      .expect(201);

    const channel = res.body.data;
    // The public half only: the bot id is visible, the secret is not.
    expect(channel.botToken).toBe('123456789:•••');
    expect(JSON.stringify(res.body)).not.toContain('AAHsecretpart');
    expect(channel.name).toBe('Brandon DM');
    expect(channel.relay.phase).toBe('stopped');
    expect(channel.pendingApprovals).toBe(0);
  });

  it('lists the saved channels', async () => {
    await createChannel({ name: 'One' });

    const res = await apiRequest(app).get('/api/channels').expect(200);

    expect(res.body.data.channels.map((c: { name: string }) => c.name)).toContain('One');
  });

  it('verifies the token by asking who the bot is', async () => {
    const id = await createChannel();

    const res = await apiRequest(app).post(`/api/channels/${id}/test`).send({}).expect(200);

    expect(res.body.data).toMatchObject({ success: true, identity: '@my_bot' });
  });

  it('explains a refused token instead of just failing', async () => {
    const id = await createChannel();
    telegram.failGetMe = new TelegramApiError('Unauthorized', 'invalid-token');

    const res = await apiRequest(app).post(`/api/channels/${id}/test`).send({}).expect(200);

    expect(res.body.data.success).toBe(false);
    expect(res.body.data.code).toBe('invalid-token');
    expect(res.body.data.hint).toContain('@BotFather');
  });

  it('tests a token the caller has not saved yet', async () => {
    const id = await createChannel();

    const res = await apiRequest(app).post(`/api/channels/${id}/test`).send({ botToken: '999:brandnew' }).expect(200);

    expect(res.body.data).toMatchObject({ success: true, identity: '@my_bot' });
  });

  it('404s the channel-scoped routes for an unknown channel', async () => {
    await apiRequest(app).post('/api/channels/nope/test').send({}).expect(404);
    await apiRequest(app).post('/api/channels/nope/discover').send({}).expect(404);
    await apiRequest(app).get('/api/channels/nope/messages').expect(404);
    await apiRequest(app).post('/api/channels/nope/messages').send({ text: 'hi' }).expect(404);
    await apiRequest(app).put('/api/channels/nope').send({ name: 'x' }).expect(404);
    await apiRequest(app).delete('/api/channels/nope').expect(404);
  });

  it('adopts the chat from the first waiting message', async () => {
    const id = await createChannel();
    telegram.pending = [inbound()];

    const res = await apiRequest(app).post(`/api/channels/${id}/discover`).send({}).expect(200);

    expect(res.body.data).toMatchObject({ success: true, chatId: '12345', chatTitle: 'Brandon' });
    const channel = channelService.get(id);
    expect(channel?.chatId).toBe('12345');
    expect(channel?.workspace).toBe('@my_bot');
  });

  it('tells the user to message the bot first when nothing is waiting', async () => {
    const id = await createChannel();

    const res = await apiRequest(app).post(`/api/channels/${id}/discover`).send({}).expect(200);

    expect(res.body.data.code).toBe('chat-not-found');
    expect(res.body.data.hint).toContain('send your bot a message');
  });

  it('answers an inbound message and records both sides of the exchange', async () => {
    const id = await createChannel({ behavior: 'respond' });

    await channelService.handleInbound(channelService.get(id)!, inbound(), api);

    expect(telegram.sent).toEqual([{ chatId: '12345', text: 'the reply' }]);
    const res = await apiRequest(app).get(`/api/channels/${id}/messages`).expect(200);
    expect(res.body.data.map((m: { direction: string; content: string }) => [m.direction, m.content])).toEqual([
      ['in', 'hello bot'],
      ['out', 'the reply'],
    ]);
  });

  it('holds a draft for approval, then sends the edited wording once approved', async () => {
    const id = await createChannel({ behavior: 'approval' });

    await channelService.handleInbound(channelService.get(id)!, inbound(), api);

    // Nothing goes out until a human says so.
    expect(telegram.sent).toEqual([]);
    const listed = await apiRequest(app).get(`/api/channels/approvals?channelId=${id}`).expect(200);
    expect(listed.body.data).toHaveLength(1);

    const approved = await apiRequest(app)
      .post(`/api/channels/approvals/${listed.body.data[0].id}/approve`)
      .send({ text: 'edited before sending' })
      .expect(200);

    expect(approved.body.data.status).toBe('approved');
    expect(telegram.sent).toEqual([{ chatId: '12345', text: 'edited before sending' }]);
    const messages = await apiRequest(app).get(`/api/channels/${id}/messages`).expect(200);
    expect(messages.body.data.at(-1)).toMatchObject({ direction: 'out', content: 'edited before sending' });
  });

  it('drops a draft without sending it', async () => {
    const id = await createChannel({ behavior: 'approval' });
    await channelService.handleInbound(channelService.get(id)!, inbound(), api);
    const approval = channelService.approvals(id)[0]!;

    const res = await apiRequest(app).post(`/api/channels/approvals/${approval.id}/reject`).send({}).expect(200);

    expect(res.body.data.status).toBe('rejected');
    expect(telegram.sent).toEqual([]);
  });

  it('refuses an approval that is no longer pending', async () => {
    const id = await createChannel({ behavior: 'approval' });
    await channelService.handleInbound(channelService.get(id)!, inbound(), api);
    const approval = channelService.approvals(id)[0]!;
    channelService.reject(approval.id);

    await apiRequest(app).post(`/api/channels/approvals/${approval.id}/approve`).send({}).expect(404);
    await apiRequest(app).post('/api/channels/approvals/ghost/approve').send({}).expect(404);
    await apiRequest(app).post('/api/channels/approvals/ghost/reject').send({}).expect(404);
  });

  it('sends a message from the UI and records it', async () => {
    const id = await createChannel({ chatId: '12345' });

    await apiRequest(app).post(`/api/channels/${id}/messages`).send({ text: '  hello from the UI  ' }).expect(200);

    expect(telegram.sent).toEqual([{ chatId: '12345', text: 'hello from the UI' }]);
    const messages = await apiRequest(app).get(`/api/channels/${id}/messages`).expect(200);
    expect(messages.body.data).toHaveLength(1);
  });

  it('refuses to send with no chat discovered or nothing to say', async () => {
    const id = await createChannel({ chatId: '' });

    const noChat = await apiRequest(app).post(`/api/channels/${id}/messages`).send({ text: 'hi' }).expect(400);
    expect(noChat.body.error).toContain('No chat discovered');

    await apiRequest(app).post(`/api/channels/${id}/messages`).send({ text: '   ' }).expect(400);
  });

  it('updates a channel and reports its live relay phase', async () => {
    const id = await createChannel({ behavior: 'respond' });

    const res = await apiRequest(app)
      .put(`/api/channels/${id}`)
      .send({ name: 'Renamed', behavior: 'readonly', botToken: '123456789:•••' })
      .expect(200);

    expect(res.body.data).toMatchObject({ name: 'Renamed', behavior: 'readonly' });
    // The mask echoed back must not have overwritten the stored token.
    expect(channelService.resolveToken(channelService.get(id)!)).toBe('123456789:AAHsecretpart');

    const status = await apiRequest(app).get('/api/channels/status').expect(200);
    expect(Array.isArray(status.body.data)).toBe(true);
  });

  it('deletes a channel', async () => {
    const id = await createChannel();

    await apiRequest(app).delete(`/api/channels/${id}`).expect(200);

    expect(channelService.get(id)).toBeNull();
    await apiRequest(app).get('/api/channels').expect(200);
  });

  it('enables a channel without the poll loop escaping the test', async () => {
    telegram.hang = true;

    const id = await createChannel({ enabled: true });

    expect(channelService.get(id)?.enabled).toBe(true);
    await apiRequest(app).delete(`/api/channels/${id}`).expect(200);
  });
});

describe('channels API — platforms without a relay', () => {
  /** A WhatsApp row: in the union, but no relay can exist for a webhook-only API. */
  async function createRelaylessChannel(): Promise<string> {
    const res = await apiRequest(app)
      .post('/api/channels')
      .send({ platform: 'whatsapp', name: 'WhatsApp', botToken: '999:tok', agentIds: [], behavior: 'respond' })
      .expect(201);
    return res.body.data.id as string;
  }

  it('reports a stopped relay and refuses to pretend it can discover', async () => {
    const id = await createRelaylessChannel();

    const list = await apiRequest(app).get('/api/channels').expect(200);
    const row = (list.body.data.channels as Array<{ id: string; relay: { phase: string } }>).find(
      (channel) => channel.id === id,
    );
    expect(row?.relay.phase).toBe('stopped');

    const discover = await apiRequest(app).post(`/api/channels/${id}/discover`).send({}).expect(200);
    expect(discover.body.data).toMatchObject({ success: false, code: 'unknown' });
    expect(discover.body.data.error).toContain('No relay for whatsapp');
  });

  it('tests a draft token for a platform with no relay without inventing a result', async () => {
    const res = await apiRequest(app)
      .post('/api/channels/test')
      .send({ platform: 'whatsapp', botToken: 'x' })
      .expect(200);

    expect(res.body.data).toMatchObject({ success: false, code: 'unknown' });
    expect(res.body.data.hint).toContain('public webhook');
  });

  it('keeps Slack\u2019s app-level token encrypted, and returns only a mask', async () => {
    const created = await apiRequest(app)
      .post('/api/channels')
      .send({
        platform: 'slack',
        name: 'Team',
        botToken: 'xoxb-secret-value',
        appToken: 'xapp-secret-value',
        agentIds: [],
        behavior: 'respond',
      })
      .expect(201);

    const row = created.body.data as { botToken: string; appToken: string; id: string };
    // No colon to split on: only a short prefix survives, so the secret is never returned.
    expect(row.botToken).toBe('xoxb-•••');
    expect(row.appToken).toBe('xapp-•••');
    expect(JSON.stringify(row)).not.toContain('secret-value');

    // The stored row keeps the ciphertext, and the service decrypts it on demand.
    const stored = channelService.get(row.id);
    expect(stored?.appToken).not.toBe('xapp-secret-value');
    expect(channelService.resolveAppToken(stored!)).toBe('xapp-secret-value');

    // Echoing the mask back leaves both secrets alone.
    await apiRequest(app)
      .put(`/api/channels/${row.id}`)
      .send({ appToken: 'xapp-•••', botToken: row.botToken })
      .expect(200);
    expect(channelService.resolveAppToken(channelService.get(row.id)!)).toBe('xapp-secret-value');

    await apiRequest(app).delete(`/api/channels/${row.id}`).expect(200);
  });
});
