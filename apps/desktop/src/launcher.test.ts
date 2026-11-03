import { describe, expect, it } from 'vitest';
import { DEFAULT_PORT, launchServer, waitForHealth } from './launcher';

describe('waitForHealth', () => {
  it('resolves immediately when the server is already healthy', async () => {
    await expect(
      waitForHealth(
        { isHealthy: async () => true, now: () => 0, sleep: async () => {} },
        'http://127.0.0.1:3001/health',
      ),
    ).resolves.toBeUndefined();
  });

  it('polls until the server answers', async () => {
    let healthy = false;
    const calls: string[] = [];
    await waitForHealth(
      {
        isHealthy: async (url) => {
          calls.push(url);
          if (calls.length === 3) healthy = true;
          return healthy;
        },
        now: () => calls.length,
        sleep: async () => {},
      },
      'http://127.0.0.1:3001/health',
    );
    expect(calls).toHaveLength(3);
  });

  it('throws once the deadline is reached', async () => {
    let t = 0;
    await expect(
      waitForHealth(
        { isHealthy: async () => false, now: () => (t += 100), sleep: async () => {} },
        'http://127.0.0.1:3001/health',
        { timeoutMs: 1000, intervalMs: 10 },
      ),
    ).rejects.toThrow(/did not answer/);
  });
});

describe('launchServer', () => {
  it('starts the child with the given env and returns the loopback origin', async () => {
    let receivedEntry: string | undefined;
    let receivedEnv: NodeJS.ProcessEnv | undefined;
    let killed = false;

    const outcome = await launchServer(
      {
        start: (entry, env) => {
          receivedEntry = entry;
          receivedEnv = env;
          return {
            kill: () => {
              killed = true;
            },
          };
        },
        isHealthy: async () => true,
        now: () => 0,
        sleep: async () => {},
      },
      '/app/server/dist/index.js',
      DEFAULT_PORT,
      { LOFIAISTUDIO_LAUNCH_TOKEN: 'token-123' },
    );

    expect(receivedEntry).toBe('/app/server/dist/index.js');
    expect(receivedEnv?.LOFIAISTUDIO_LAUNCH_TOKEN).toBe('token-123');
    expect(outcome.url).toBe(`http://127.0.0.1:${DEFAULT_PORT}`);
    expect(outcome.port).toBe(DEFAULT_PORT);

    outcome.stop();
    expect(killed).toBe(true);
  });
});
