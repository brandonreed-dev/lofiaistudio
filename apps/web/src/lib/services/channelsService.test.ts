import { describe, expect, it } from 'vitest';
import {
  CHANNEL_PLATFORM_META,
  approveChannelReply,
  createChannel,
  deleteChannel,
  discoverChannel,
  fetchApprovals,
  fetchChannelMessages,
  fetchChannels,
  isPlatformImplemented,
  platformMeta,
  rejectChannelReply,
  sendChannelMessage,
  testChannel,
  testDraftToken,
  updateChannel,
} from './channelsService';
import { apiFail, apiOk, http, installMsw, server } from '@/test/msw';

installMsw();

/** Records the parsed body a handler received. */
function capture(method: 'post' | 'put', path: string) {
  const captured: { value: Record<string, unknown> | null } = { value: null };
  server.use(
    http[method](path, async ({ request }) => {
      captured.value = (await request.json()) as Record<string, unknown>;
      return apiOk(null);
    }),
  );
  return captured;
}

const withError = (method: 'post' | 'put' | 'delete', path: string) =>
  server.use(http[method](path, () => apiFail('boom', 400)));

describe('channel platform metadata', () => {
  it('leads with Telegram and covers the mock’s platforms', () => {
    expect(CHANNEL_PLATFORM_META[0]?.id).toBe('telegram');
    expect(CHANNEL_PLATFORM_META.map((entry) => entry.id)).toEqual([
      'telegram',
      'slack',
      'teams',
      'discord',
      'whatsapp',
      'matrix',
    ]);
  });

  it('resolves branding and tolerates an unknown id', () => {
    expect(platformMeta('discord').label).toBe('Discord');
    expect(platformMeta('nope' as never).id).toBe('telegram');
  });

  it('reports that only Telegram has a relay today', () => {
    expect(isPlatformImplemented('telegram')).toBe(true);
    expect(isPlatformImplemented('slack')).toBe(false);
  });
});

describe('channel reads', () => {
  it('unwraps the channel list', async () => {
    const channels = [{ id: 'c1', name: 'Brandon DM' }];
    server.use(http.get('/api/channels', () => apiOk({ channels })));

    await expect(fetchChannels()).resolves.toEqual(channels);
  });

  it('reads a transcript', async () => {
    const messages = [{ id: 'm1', direction: 'in', content: 'hi' }];
    server.use(http.get('/api/channels/c1/messages', () => apiOk(messages)));

    await expect(fetchChannelMessages('c1')).resolves.toEqual(messages);
  });

  it('scopes the approval list when asked', async () => {
    server.use(http.get('/api/channels/approvals', () => apiOk([])));

    await expect(fetchApprovals('c1')).resolves.toEqual([]);
    await expect(fetchApprovals()).resolves.toEqual([]);
  });
});

describe('channel writes', () => {
  it('creates a channel with the fields the server accepts', async () => {
    const captured = capture('post', '/api/channels');

    await createChannel({ platform: 'telegram', name: 'Brandon DM', botToken: '123:abc', enabled: true });

    expect(captured.value).toEqual({
      platform: 'telegram',
      name: 'Brandon DM',
      botToken: '123:abc',
      enabled: true,
    });
  });

  it('updates and deletes', async () => {
    const captured = capture('put', '/api/channels/c1');
    server.use(http.delete('/api/channels/c1', () => apiOk(true)));

    await updateChannel('c1', { name: 'Renamed' });
    expect(captured.value).toEqual({ name: 'Renamed' });
    await expect(deleteChannel('c1')).resolves.toBeUndefined();
  });

  it('sends a message', async () => {
    const captured = capture('post', '/api/channels/c1/messages');

    await sendChannelMessage('c1', 'hello');

    expect(captured.value).toEqual({ text: 'hello' });
  });
});

describe('channel connection', () => {
  it('tests a saved token, with no body when nothing is overridden', async () => {
    const captured = capture('post', '/api/channels/c1/test');

    await testChannel('c1');

    expect(captured.value).toEqual({});
  });

  it('tests a token that has not been saved', async () => {
    const captured = capture('post', '/api/channels/test');

    await testDraftToken('123:abc');

    expect(captured.value).toEqual({ botToken: '123:abc' });
  });

  it('discovers the chat', async () => {
    server.use(http.post('/api/channels/c1/discover', () => apiOk({ success: true, chatId: '9' })));

    await expect(discoverChannel('c1')).resolves.toMatchObject({ chatId: '9' });
  });
});

describe('approvals', () => {
  it('approves with an edited draft, or without one', async () => {
    const captured = capture('post', '/api/channels/approvals/a1/approve');

    await approveChannelReply('a1', ' edited ');
    expect(captured.value).toEqual({ text: ' edited ' });

    await approveChannelReply('a1');
    expect(captured.value).toEqual({});
  });

  it('rejects a draft', async () => {
    const captured = capture('post', '/api/channels/approvals/a1/reject');

    await rejectChannelReply('a1');

    expect(captured.value).toEqual({});
  });
});

describe('failures', () => {
  it('surfaces the server’s message', async () => {
    withError('post', '/api/channels');

    await expect(createChannel({ name: 'x' })).rejects.toThrow('boom');
  });

  it('surfaces a delete failure', async () => {
    withError('delete', '/api/channels/c1');

    await expect(deleteChannel('c1')).rejects.toThrow('boom');
  });
});
