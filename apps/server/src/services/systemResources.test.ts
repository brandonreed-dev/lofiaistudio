import { describe, expect, it, vi } from 'vitest';
import type { CpuInfo } from 'os';
import type { SystemDiskResources } from '@lofiaistudio/shared';
import {
  CPU_SAMPLE_MS,
  cpuTimes,
  cpuUsagePercent,
  memoryResources,
  parseNvidiaSmiGpu,
  readSystemResources,
} from './systemResources.js';

/**
 * The readings behind `GET /api/system/resources`.
 *
 * The calculations are pure so they can be pinned here; the OS calls are
 * injected, because a test that asserts this machine's RAM tells you nothing
 * about whether the route works on the next one.
 */

function cpu(model = 'Test CPU'): CpuInfo {
  return {
    model,
    speed: 3000,
    times: { user: 100, nice: 0, sys: 0, idle: 100, irq: 0 },
  };
}

describe('cpuTimes', () => {
  it('sums every counter across cores', () => {
    // Each core: 100 user + 0 nice + 0 sys + 100 idle + 0 irq = 200 total.
    expect(cpuTimes([cpu(), cpu()])).toEqual({ idle: 200, total: 400 });
  });

  it('counts nice and irq as busy time', () => {
    const info = cpu();
    info.times = { user: 10, nice: 20, sys: 30, idle: 40, irq: 5 };

    expect(cpuTimes([info])).toEqual({ idle: 40, total: 105 });
  });
});

describe('cpuUsagePercent', () => {
  it('reports the busy share between two reads', () => {
    // 300 jiffies elapsed, 200 of them idle => one third busy.
    expect(cpuUsagePercent({ idle: 100, total: 300 }, { idle: 300, total: 600 })).toBeCloseTo(100 / 3);
  });

  it('reports 0 when only idle time elapsed, and 100 when none did', () => {
    expect(cpuUsagePercent({ idle: 100, total: 100 }, { idle: 200, total: 200 })).toBe(0);
    expect(cpuUsagePercent({ idle: 100, total: 100 }, { idle: 100, total: 200 })).toBe(100);
  });

  it('returns undefined when the counters did not move', () => {
    // A coarse platform clock must not be rendered as an idle machine.
    expect(cpuUsagePercent({ idle: 100, total: 200 }, { idle: 100, total: 200 })).toBeUndefined();
  });
});

describe('memoryResources', () => {
  it('reports used as total minus free', () => {
    expect(memoryResources(16_000, 4_000)).toEqual({ totalBytes: 16_000, freeBytes: 4_000, usedBytes: 12_000 });
  });

  it('clamps a free figure above the total and a negative one', () => {
    expect(memoryResources(1_000, 2_000)).toEqual({ totalBytes: 1_000, freeBytes: 1_000, usedBytes: 0 });
    expect(memoryResources(1_000, -5)).toEqual({ totalBytes: 1_000, freeBytes: 0, usedBytes: 1_000 });
  });
});

describe('parseNvidiaSmiGpu', () => {
  it('reads the first GPU and converts MiB to bytes', () => {
    expect(parseNvidiaSmiGpu('NVIDIA RTX 4090, 24564, 1024\nNVIDIA RTX 4090, 24564, 0')).toEqual({
      name: 'NVIDIA RTX 4090',
      totalBytes: 24_564 * 1024 * 1024,
      usedBytes: 1024 * 1024 * 1024,
      source: 'nvidia-smi',
    });
  });

  it('keeps an unreported used figure absent rather than zero', () => {
    expect(parseNvidiaSmiGpu('GPU, 8192, [N/A]')).toEqual({
      name: 'GPU',
      totalBytes: 8192 * 1024 * 1024,
      source: 'nvidia-smi',
    });
  });

  it('answers nothing for empty or invalid output', () => {
    expect(parseNvidiaSmiGpu('')).toBeUndefined();
    expect(parseNvidiaSmiGpu('GPU, not-a-number, 0')).toBeUndefined();
    expect(parseNvidiaSmiGpu('GPU, 0, 0')).toBeUndefined();
  });
});

describe('readSystemResources', () => {
  const disk: SystemDiskResources = {
    path: '/outputs',
    totalBytes: 1_000_000,
    freeBytes: 250_000,
    usedBytes: 750_000,
  };

  it('samples CPU across a window and merges memory and disk', async () => {
    let reads = 0;
    const cpuInfo = () => {
      reads += 1;
      const info = cpu();
      // Second read is 200 jiffies later, 100 of them busy => 50%.
      info.times =
        reads === 1
          ? { user: 100, nice: 0, sys: 0, idle: 100, irq: 0 }
          : { user: 200, nice: 0, sys: 0, idle: 200, irq: 0 };
      return [info];
    };
    const sleep = vi.fn().mockResolvedValue(undefined);

    const resources = await readSystemResources({
      cpuInfo,
      sleep,
      memory: () => ({ totalBytes: 16_000, freeBytes: 4_000 }),
      disk: async () => disk,
      gpu: async () => undefined,
      now: () => new Date('2026-06-01T00:00:00.000Z'),
    });

    expect(sleep).toHaveBeenCalledWith(CPU_SAMPLE_MS);
    expect(resources).toEqual({
      memory: { totalBytes: 16_000, freeBytes: 4_000, usedBytes: 12_000 },
      cpu: { cores: 1, model: 'Test CPU', usagePercent: 50 },
      disk,
      sampledAt: '2026-06-01T00:00:00.000Z',
    });
  });

  it('omits the disk and an unmeasurable CPU share rather than inventing values', async () => {
    const resources = await readSystemResources({
      cpuInfo: () => [cpu('')],
      sleep: async () => undefined,
      memory: () => ({ totalBytes: 8_000, freeBytes: 2_000 }),
      disk: async () => undefined,
      gpu: async () => undefined,
      now: () => new Date('2026-06-01T00:00:00.000Z'),
    });

    expect(resources.disk).toBeUndefined();
    expect(resources.cpu).toEqual({ cores: 1 });
    expect('model' in resources.cpu).toBe(false);
    expect('usagePercent' in resources.cpu).toBe(false);
  });
});
