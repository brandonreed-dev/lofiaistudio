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
    const watch = vi.spyOn(wiring.telegramRelay, 'watch').mockImplementation(() => {});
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
    const watch = vi.spyOn(wiring.telegramRelay, 'watch').mockImplementation(() => {});
    repos.channelRepository.replace([] as never);

    wiring.startAllChannelRelays({ type: 'ollama' } as never, { defaultModel: 'qwen3:4b' });

    expect(configure).toHaveBeenCalledWith({ type: 'ollama' }, { defaultModel: 'qwen3:4b' });
    configure.mockRestore();
    watch.mockRestore();
  });
});

describe('single-channel relay control', () => {
  it('starts, restarts and stops one channel', () => {
    const watch = vi.spyOn(wiring.telegramRelay, 'watch').mockImplementation(() => {});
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
    const status = vi.spyOn(wiring.telegramRelay, 'status').mockReturnValue({ phase: 'polling' } as never);
    const stop = vi.spyOn(wiring.telegramRelay, 'stop').mockImplementation(() => {});
    const watch = vi.spyOn(wiring.telegramRelay, 'watch').mockImplementation(() => {});

    const result = await wiring.withRelayPaused('ch-1', async () => 'done');

    expect(result).toBe('done');
    expect(stop).toHaveBeenCalledWith('ch-1');
    expect(watch).toHaveBeenCalledWith('ch-1');

    status.mockRestore();
    stop.mockRestore();
    watch.mockRestore();
  });

  it('leaves a channel that is not being polled alone', async () => {
    const status = vi.spyOn(wiring.telegramRelay, 'status').mockReturnValue(undefined);
    const stop = vi.spyOn(wiring.telegramRelay, 'stop').mockImplementation(() => {});
    const watch = vi.spyOn(wiring.telegramRelay, 'watch').mockImplementation(() => {});

    await wiring.withRelayPaused('ch-1', async () => undefined);

    expect(stop).not.toHaveBeenCalled();
    expect(watch).not.toHaveBeenCalled();

    status.mockRestore();
    stop.mockRestore();
    watch.mockRestore();
  });

  it('restarts the relay even when the call throws', async () => {
    // A discovery that failed must not leave the bot unpolled.
    const status = vi.spyOn(wiring.telegramRelay, 'status').mockReturnValue({ phase: 'polling' } as never);
    const stop = vi.spyOn(wiring.telegramRelay, 'stop').mockImplementation(() => {});
    const watch = vi.spyOn(wiring.telegramRelay, 'watch').mockImplementation(() => {});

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
