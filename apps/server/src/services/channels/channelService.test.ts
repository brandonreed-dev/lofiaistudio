import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';

const configDir = mkdtempSync(join(tmpdir(), 'lofiai-channelservice-test-'));
process.env.LOFIAISTUDIO_CONFIG_DIR = configDir;

const { channelService, ChannelService, maskBotToken, isMaskedToken } = await import('./channelService.js');
const repos = await import('../repositories/index.js');

/**
 * The channels service: storage, the outbound paths, and the credential rules.
 *
 * The relay suites drive the inbound path; this one covers what a person does from the panel —
 * send a message, approve a held draft — and the masking rules that keep a token out of a read.
 */

describe('ChannelService', () => {
  beforeEach(() => {
    repos.channelRepository.replace([] as never);
    repos.channelMessageRepository.replace([] as never);
    repos.channelApprovalRepository.replace([] as never);
  });

  afterAll(async () => {
    await cleanupIsolatedStore(configDir);
  });

  it('creates a channel with the token encrypted and the URL in the clear', () => {
    const created = channelService.create({
      platform: 'matrix',
      name: 'Room',
      botToken: 'syt-secret',
      homeserverUrl: 'https://matrix.org',
      agentIds: ['a1'],
      behavior: 'respond',
    });

    expect(created.botToken).not.toBe('syt-secret');
    expect(channelService.resolveToken(created)).toBe('syt-secret');
    expect(created.homeserverUrl).toBe('https://matrix.org');
  });

  it('keeps an echoed mask instead of storing it as the token', () => {
    const created = channelService.create({ platform: 'telegram', name: 'T', botToken: '123:secret' });
    const masked = channelService.redacted(created).botToken!;

    channelService.update(created.id, { botToken: masked });

    // The mask came back, so the real token must still be there.
    expect(channelService.resolveToken(channelService.get(created.id)!)).toBe('123:secret');
  });

  it('clears the stored error by rewriting the row without the key', () => {
    const created = channelService.create({ platform: 'telegram', name: 'T', botToken: '123:secret' });
    channelService.patch(created.id, { lastError: 'broken' });

    channelService.clearError(created.id);

    expect(channelService.get(created.id)?.lastError).toBeUndefined();
    // … and a no-op when there is nothing to clear.
    expect(() => channelService.clearError(created.id)).not.toThrow();
    expect(() => channelService.clearError('absent')).not.toThrow();
  });

  it('sends from the panel through the channel’s transport and records it', async () => {
    const created = channelService.create({ platform: 'telegram', name: 'T', botToken: '123:secret', chatId: 'c1' });
    const sendReply = vi.fn(async () => ({ messageId: 'm1' }));
    channelService.configure({} as never, { sendReply });

    await channelService.send(channelService.get(created.id)!, 'hello');

    expect(sendReply).toHaveBeenCalledWith(expect.objectContaining({ id: created.id }), 'c1', 'hello');
    expect(channelService.messages(created.id).map((entry) => entry.content)).toEqual(['hello']);
    expect(channelService.get(created.id)?.lastMessageAt).toBeTruthy();
  });

  it('refuses to send before a chat is known, and without a token', async () => {
    const noChat = channelService.create({ platform: 'telegram', name: 'T', botToken: '123:secret' });
    await expect(channelService.send(channelService.get(noChat.id)!, 'hi')).rejects.toThrow(/No chat discovered/);

    // A bare service (no reply hook wired) falls back to the Telegram client, which needs a token.
    const bare = new ChannelService();
    const noToken = channelService.create({ platform: 'telegram', name: 'T', chatId: 'c1' });
    await expect(bare.send(channelService.get(noToken.id)!, 'hi')).rejects.toThrow(/No bot token/);
  });

  it('sends an approved draft, and says when it is no longer pending', async () => {
    const created = channelService.create({ platform: 'telegram', name: 'T', botToken: '123:secret' });
    const sendReply = vi.fn(async () => ({ messageId: 'm2' }));
    channelService.configure({} as never, { sendReply });
    repos.channelApprovalRepository.add({
      id: 'ap-1',
      channelId: created.id,
      chatId: 'c1',
      inboundText: 'hi',
      draftReply: 'the draft',
      status: 'pending',
      createdAt: '2026-01-01T00:00:00.000Z',
    } as never);

    const approved = await channelService.approve('ap-1');

    expect(approved?.status).toBe('approved');
    expect(sendReply).toHaveBeenCalledWith(expect.anything(), 'c1', 'the draft');
    // An approved draft cannot be approved twice.
    expect(await channelService.approve('ap-1')).toBeNull();
    expect(await channelService.approve('absent')).toBeNull();
  });

  it('rejects a draft without sending it', () => {
    const created = channelService.create({ platform: 'telegram', name: 'T', botToken: '123:secret' });
    repos.channelApprovalRepository.add({
      id: 'ap-2',
      channelId: created.id,
      chatId: 'c1',
      inboundText: 'hi',
      draftReply: 'draft',
      status: 'pending',
      createdAt: '2026-01-01T00:00:00.000Z',
    } as never);

    expect(channelService.reject('ap-2')?.status).toBe('rejected');
    expect(channelService.reject('ap-2')).toBeNull();
  });

  it('exposes the client factory it was configured with, and tests a saved token', async () => {
    const api = { getMe: vi.fn(async () => ({ username: 'my_bot', firstName: 'Bot' })) };
    channelService.configure({} as never, { createApi: () => api as never });

    expect(channelService.apiFor('123:secret')).toBe(api);

    const created = channelService.create({ platform: 'telegram', name: 'T', botToken: '123:secret' });
    const result = await channelService.test(channelService.get(created.id)!);
    expect(result).toMatchObject({ success: true, identity: '@my_bot' });

    // A channel with no token never reaches the network.
    const tokenless = channelService.create({ platform: 'telegram', name: 'No token' });
    expect(await channelService.test(channelService.get(tokenless.id)!)).toMatchObject({
      success: false,
      code: 'invalid-token',
    });
  });
});

describe('token masking', () => {
  it('keeps Telegram’s public id half and nothing else', () => {
    expect(maskBotToken('123456789:AAHsecret')).toBe('123456789:•••');
    expect(maskBotToken('•••')).toBe('•••');
  });

  it('keeps only a short prefix for an opaque token, so a Slack token cannot leak', () => {
    expect(maskBotToken('xoxb-1234-secret')).toBe('xoxb-•••');
    expect(maskBotToken('xapp-1-secret')).toBe('xapp-•••');
  });

  it('recognises a mask, which is what stops one being stored as a token', () => {
    expect(isMaskedToken('123456789:•••')).toBe(true);
    expect(isMaskedToken('123456789:AAHsecret')).toBe(false);
  });
});
