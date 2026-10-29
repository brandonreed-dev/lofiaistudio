import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';

/**
 * Tests for the channel wiring.
 *
 * It was at 46%: the relay, the service and the agent runner each have their own suite, and
 * what nothing covered was this module — which channels actually get polled at boot, and
 * the `withRelayPaused` dance that `discover` needs (Telegram allows one `getUpdates`
 * consumer per token, so a 409 is what a second one earns).
 */
let wiring: typeof import('./index.js');
let repos: typeof import('../repositories/index.js');
let root: string;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'lofi-channels-index-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  wiring = await import('./index.js');
  repos = await import('../repositories/index.js');
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

/** A stored channel row. */
function channel(overrides: Record<string, unknown>) {
  return {
    id: 'ch-1',
    name: 'Support',
    platform: 'telegram',
    enabled: true,
    agentIds: [],
    behavior: 'auto',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('startAllChannelRelays', () => {
  it('polls only the enabled Telegram channels', () => {
    // A disabled channel must not be polled (that is what the switch means), and a platform
    // with no relay must not be watched at all.
    const watch = vi.spyOn(wiring.telegramRelay, 'start').mockImplementation(() => {});
    repos.channelRepository.replace([
      channel({ id: 'on' }),
      channel({ id: 'off', enabled: false }),
      channel({ id: 'discord', platform: 'discord' }),
    ] as never);

    wiring.startAllChannelRelays({} as never);

    expect(watch.mock.calls.map(([id]) => id)).toEqual(['on']);
    watch.mockRestore();
  });

  it('configures the service with the registry and the default model', () => {
    const configure = vi.spyOn(wiring.channelService, 'configure').mockImplementation(() => {});
    const watch = vi.spyOn(wiring.telegramRelay, 'start').mockImplementation(() => {});
    repos.channelRepository.replace([] as never);

    wiring.startAllChannelRelays({ type: 'ollama' } as never, { defaultModel: 'qwen3:4b' });

    expect(configure).toHaveBeenCalledWith(
      { type: 'ollama' },
      // The wiring also supplies the reply hook, so an approved draft leaves over its platform.
      expect.objectContaining({ defaultModel: 'qwen3:4b', sendReply: expect.any(Function) }),
    );
    configure.mockRestore();
    watch.mockRestore();
  });
});

describe('single-channel relay control', () => {
  it('starts, restarts and stops one channel', () => {
    repos.channelRepository.replace([channel({ id: 'ch-1' })] as never);
    const watch = vi.spyOn(wiring.telegramRelay, 'start').mockImplementation(() => {});
    const restart = vi.spyOn(wiring.telegramRelay, 'restart').mockImplementation(() => {});
    const stop = vi.spyOn(wiring.telegramRelay, 'stop').mockImplementation(() => {});

    wiring.startChannelRelay('ch-1');
    wiring.restartChannelRelay('ch-1');
    wiring.stopChannelRelay('ch-1');

    expect(watch).toHaveBeenCalledWith('ch-1');
    expect(restart).toHaveBeenCalledWith('ch-1');
    expect(stop).toHaveBeenCalledWith('ch-1');

    watch.mockRestore();
    restart.mockRestore();
    stop.mockRestore();
  });

  it('stops every relay on shutdown', () => {
    const stopAll = vi.spyOn(wiring.telegramRelay, 'stopAll').mockImplementation(() => {});

    wiring.stopAllChannelRelays();

    expect(stopAll).toHaveBeenCalledTimes(1);
    stopAll.mockRestore();
  });
});

describe('relay dependencies', () => {
  it('records why a channel with no bot token is not polled', async () => {
    // No network: the relay's own closures (`getChannel` → `resolveToken` → `setChannelError`)
    // run, and a token-less channel is refused before a client is ever built.
    repos.channelRepository.replace([channel({ id: 'tokenless' })] as never);

    wiring.startChannelRelay('tokenless');
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(wiring.channelService.get('tokenless')?.lastError).toContain('No bot token');
    wiring.stopChannelRelay('tokenless');
  });

  it('does nothing for a channel that is not there', async () => {
    repos.channelRepository.replace([] as never);

    wiring.startChannelRelay('gone');
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(wiring.telegramRelay.status('gone')).toBeUndefined();
  });
});

describe('withRelayPaused', () => {
  it('stops a live relay for the call and starts it again', async () => {
    repos.channelRepository.replace([channel({ id: 'ch-1' })] as never);
    const status = vi.spyOn(wiring.telegramRelay, 'status').mockReturnValue({ phase: 'polling' } as never);
    const stop = vi.spyOn(wiring.telegramRelay, 'stop').mockImplementation(() => {});
    const watch = vi.spyOn(wiring.telegramRelay, 'start').mockImplementation(() => {});

    const result = await wiring.withRelayPaused('ch-1', async () => 'done');

    expect(result).toBe('done');
    expect(stop).toHaveBeenCalledWith('ch-1');
    expect(watch).toHaveBeenCalledWith('ch-1');

    status.mockRestore();
    stop.mockRestore();
    watch.mockRestore();
  });

  it('leaves a channel that is not being polled alone', async () => {
    repos.channelRepository.replace([channel({ id: 'ch-1' })] as never);
    const status = vi.spyOn(wiring.telegramRelay, 'status').mockReturnValue(undefined);
    const stop = vi.spyOn(wiring.telegramRelay, 'stop').mockImplementation(() => {});
    const watch = vi.spyOn(wiring.telegramRelay, 'start').mockImplementation(() => {});

    await wiring.withRelayPaused('ch-1', async () => undefined);

    expect(stop).not.toHaveBeenCalled();
    expect(watch).not.toHaveBeenCalled();

    status.mockRestore();
    stop.mockRestore();
    watch.mockRestore();
  });

  it('restarts the relay even when the call throws', async () => {
    // A discovery that failed must not leave the bot unpolled.
    repos.channelRepository.replace([channel({ id: 'ch-1' })] as never);
    const status = vi.spyOn(wiring.telegramRelay, 'status').mockReturnValue({ phase: 'polling' } as never);
    const stop = vi.spyOn(wiring.telegramRelay, 'stop').mockImplementation(() => {});
    const watch = vi.spyOn(wiring.telegramRelay, 'start').mockImplementation(() => {});

    await expect(
      wiring.withRelayPaused('ch-1', async () => {
        throw new Error('discover failed');
      }),
    ).rejects.toThrow('discover failed');

    expect(watch).toHaveBeenCalledWith('ch-1');

    status.mockRestore();
    stop.mockRestore();
    watch.mockRestore();
  });
});

describe('the relay registry', () => {
  it('answers which relay serves a platform, and which have none', () => {
    expect(wiring.relayFor('telegram')).toBe(wiring.telegramRelay);
    expect(wiring.relayFor('slack')).toBe(wiring.slackRelay);
    expect(wiring.relayFor('discord')).toBe(wiring.discordRelay);
    expect(wiring.relayFor('matrix')).toBe(wiring.matrixRelay);
    // WhatsApp and Teams need a public webhook, so no relay can exist.
    expect(wiring.relayFor('whatsapp')).toBeUndefined();
    expect(wiring.relayFor('teams')).toBeUndefined();
  });

  it('answers for a channel, and reports a stopped status where no relay exists', () => {
    const slack = channel({ id: 'sl-row', platform: 'slack' });
    expect(wiring.relayForChannel(slack as never)).toBe(wiring.slackRelay);

    const whatsapp = channel({ id: 'wa-row', platform: 'whatsapp' });
    expect(wiring.relayForChannel(whatsapp as never)).toBeUndefined();
    expect(wiring.channelRelayStatus(whatsapp as never)).toEqual({
      channelId: 'wa-row',
      phase: 'stopped',
      attempts: 0,
    });
  });

  it('merges every live relay\u2019s status into one list', () => {
    const stopAll = vi
      .spyOn(wiring.slackRelay, 'statuses')
      .mockReturnValue([{ channelId: 'sl-1', phase: 'polling', attempts: 0 }]);
    const telegram = vi.spyOn(wiring.telegramRelay, 'statuses').mockReturnValue([]);

    expect(wiring.channelRelayStatuses()).toEqual([{ channelId: 'sl-1', phase: 'polling', attempts: 0 }]);

    stopAll.mockRestore();
    telegram.mockRestore();
  });

  it('does nothing for a channel that is not stored, and stops every relay for a delete', () => {
    repos.channelRepository.replace([] as never);
    const slackStop = vi.spyOn(wiring.slackRelay, 'stop').mockImplementation(() => {});
    const telegramStop = vi.spyOn(wiring.telegramRelay, 'stop').mockImplementation(() => {});

    wiring.startChannelRelay('gone');
    wiring.restartChannelRelay('gone');
    // A delete calls `stopChannelRelay` before the row is removed, so with no row every relay is
    // asked — an orphaned socket would otherwise keep answering.
    wiring.stopChannelRelay('gone');

    expect(slackStop).toHaveBeenCalledWith('gone');
    expect(telegramStop).toHaveBeenCalledWith('gone');

    slackStop.mockRestore();
    telegramStop.mockRestore();
  });

  it('starts a stored Slack channel with the Slack relay, not Telegram\u2019s', () => {
    const start = vi.spyOn(wiring.slackRelay, 'start').mockImplementation(() => {});
    const telegramStart = vi.spyOn(wiring.telegramRelay, 'start').mockImplementation(() => {});
    repos.channelRepository.replace([channel({ id: 'sl-2', platform: 'slack' })] as never);

    wiring.startChannelRelay('sl-2');

    expect(start).toHaveBeenCalledWith('sl-2');
    expect(telegramStart).not.toHaveBeenCalled();

    start.mockRestore();
    telegramStart.mockRestore();
  });

  it('wires an approved draft to the channel\u2019s own relay', async () => {
    const configure = vi.spyOn(wiring.channelService, 'configure').mockImplementation(() => {});
    const send = vi.spyOn(wiring.slackRelay, 'send').mockImplementation(async () => {});
    repos.channelRepository.replace([] as never);

    wiring.startAllChannelRelays({} as never);
    const config = configure.mock.calls[0]?.[1] as {
      sendReply?: (c: unknown, chatId: string, text: string) => Promise<unknown>;
    };
    expect(config.sendReply).toBeTypeOf('function');

    const slack = channel({ id: 'sl-3', platform: 'slack' });
    await config.sendReply!(slack, 'C1', 'hello');

    expect(send).toHaveBeenCalledWith(slack, 'C1', 'hello');

    // A platform with no relay refuses rather than silently dropping the message.
    await expect(config.sendReply!(channel({ id: 'wa-3', platform: 'whatsapp' }), 'C1', 'hello')).rejects.toThrow(
      /No relay for whatsapp/,
    );

    configure.mockRestore();
    send.mockRestore();
  });

  it('leaves a relay-less platform alone when pausing', async () => {
    repos.channelRepository.replace([channel({ id: 'wa-1', platform: 'whatsapp' })] as never);

    // No relay to pause: the call still runs, and nothing is started afterwards.
    await expect(wiring.withRelayPaused('wa-1', async () => 'ran')).resolves.toBe('ran');
  });
});

describe('the relay hosts', () => {
  it('reads a channel, saves a patch, and clears the error when told to', () => {
    const host = wiring.createTelegramRelayHost();
    repos.channelRepository.replace([channel({ id: 'h1', lastError: 'still broken' })] as never);

    expect(host.getChannel('h1')?.id).toBe('h1');
    expect(host.getChannel('nope')).toBeNull();

    host.saveChannel('h1', { chatId: '12345', chatTitle: 'Brandon' });
    expect(wiring.channelService.get('h1')?.chatId).toBe('12345');

    // A message records the error …
    host.setChannelError('h1', 'socket dropped');
    expect(wiring.channelService.get('h1')?.lastError).toBe('socket dropped');
    // … and `null` clears it, which is how a recovered relay stops showing one.
    host.setChannelError('h1', null);
    expect(wiring.channelService.get('h1')?.lastError).toBeUndefined();
  });

  it('decrypts the token on demand, and gives Slack its second one', () => {
    const host = wiring.createSlackRelayHost();

    // Nothing saved: an empty string, not a crash or the ciphertext.
    expect(host.resolveToken(channel() as never)).toBe('');
    expect(host.resolveAppToken(channel() as never)).toBe('');
  });

  it('records an inbound message through the service, transport and all', async () => {
    const host = wiring.createTelegramRelayHost();
    repos.channelRepository.replace([channel({ id: 'h2', behavior: 'respond', agentIds: ['a1'] })] as never);
    // The agent turn needs a registry; one fake adapter is enough for this assertion.
    const sam = { id: 'a1', name: 'Sam', model: 'test-model', skills: [] };
    repos.agentRepository.replace([sam] as never);
    wiring.channelService.configure(
      {
        findModel: async () => ({
          adapter: { chat: async () => 'the reply' },
          model: { id: 'test-model', runtime: 'ollama' },
        }),
      } as never,
      { defaultModel: 'test-model' },
    );
    const sent: Array<{ chatId: string; text: string }> = [];

    await host.handleInbound(
      wiring.channelService.get('h2')!,
      { messageId: 'm1', chatId: '12345', chatTitle: 'Brandon', text: 'hi' },
      { sendMessage: async (chatId, text) => void sent.push({ chatId, text }) },
    );

    // The row adopted the chat, the transcript recorded the message, and the reply went out.
    expect(wiring.channelService.get('h2')?.chatId).toBe('12345');
    const messages = wiring.channelService.messages('h2');
    expect(messages.map((entry) => entry.direction)).toEqual(['in', 'out']);
    expect(sent).toEqual([{ chatId: '12345', text: 'the reply' }]);
  });
});
