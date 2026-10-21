import { cpus, freemem, totalmem, type CpuInfo } from 'os';
import { statfs } from 'fs/promises';
import { existsSync } from 'fs';
import { dirname, resolve } from 'path';
import type { SystemDiskResources, SystemMemoryResources, SystemResources } from '@lofiaistudio/shared';
import { outputsDir } from './paths.js';

/**
 * Machine-wide resource readings for the Dashboard's Resources card.
 *
 * Everything here is measured, not estimated: RAM comes from `os`, CPU is the
 * busy share between two counter reads, and disk is `statfs` on the media root.
 * Fields the platform cannot answer are omitted rather than reported as zero.
 */

/** Window for the CPU counter delta. One request every 30s can afford 100ms. */
export const CPU_SAMPLE_MS = 100;

export interface CpuTimesSnapshot {
  idle: number;
  total: number;
}

/** Aggregate CPU jiffies across cores. */
export function cpuTimes(cpuInfo: CpuInfo[]): CpuTimesSnapshot {
  let idle = 0;
  let total = 0;
  for (const cpu of cpuInfo) {
    const { user, nice, sys, idle: cpuIdle, irq } = cpu.times;
    idle += cpuIdle;
    total += user + nice + sys + cpuIdle + irq;
  }
  return { idle, total };
}

/**
 * Busy share between two counter reads, 0–100. `undefined` when no time passed
 * (some platforms update the counters coarsely) rather than a made-up 0%.
 */
export function cpuUsagePercent(start: CpuTimesSnapshot, end: CpuTimesSnapshot): number | undefined {
  const total = end.total - start.total;
  if (total <= 0) return undefined;
  const idle = Math.max(0, end.idle - start.idle);
  const busy = Math.max(0, total - idle);
  return Math.min(100, (busy / total) * 100);
}

/** Normalize a total/free pair defensively: free never exceeds total, used never goes negative. */
export function memoryResources(totalBytes: number, freeBytes: number): SystemMemoryResources {
  const total = Math.max(0, totalBytes);
  const free = Math.max(0, Math.min(freeBytes, total));
  return { totalBytes: total, freeBytes: free, usedBytes: total - free };
}

/** Climb to the nearest existing directory, so a not-yet-created outputs dir still yields a filesystem. */
function nearestExistingPath(path: string): string {
  let current = resolve(path);
  for (;;) {
    if (existsSync(current)) return current;
    const parent = dirname(current);
    if (parent === current) return current;
    current = parent;
  }
}

/** Filesystem holding the media root; `undefined` when `statfs` is unsupported. */
export async function readDiskResources(path: string = outputsDir()): Promise<SystemDiskResources | undefined> {
  const measured = nearestExistingPath(path);
  try {
    const stats = await statfs(measured);
    const totalBytes = stats.blocks * stats.bsize;
    // `bavail` is what a non-privileged process can actually use; `bfree` includes
    // the reserved blocks, which would overstate the space the user has left.
    const freeBytes = Math.max(0, Math.min(stats.bavail * stats.bsize, totalBytes));
    return { path: measured, totalBytes, freeBytes, usedBytes: totalBytes - freeBytes };
  } catch {
    return undefined;
  }
}

export interface SystemResourcesDeps {
  cpuInfo?: () => CpuInfo[];
  memory?: () => { totalBytes: number; freeBytes: number };
  disk?: () => Promise<SystemDiskResources | undefined>;
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
  sampleMs?: number;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
}

export async function readSystemResources(deps: SystemResourcesDeps = {}): Promise<SystemResources> {
  const readCpuInfo = deps.cpuInfo ?? cpus;
  const sleep = deps.sleep ?? defaultSleep;

  const before = cpuTimes(readCpuInfo());
  await sleep(deps.sampleMs ?? CPU_SAMPLE_MS);
  const afterInfo = readCpuInfo();
  const usage = cpuUsagePercent(before, cpuTimes(afterInfo));
  const model = afterInfo[0]?.model?.trim();
  const memory = deps.memory ? deps.memory() : { totalBytes: totalmem(), freeBytes: freemem() };
  const disk = deps.disk ? await deps.disk() : await readDiskResources();

  return {
    memory: memoryResources(memory.totalBytes, memory.freeBytes),
    cpu: {
      cores: afterInfo.length,
      ...(model ? { model } : {}),
      ...(usage !== undefined ? { usagePercent: Math.round(usage * 10) / 10 } : {}),
    },
    ...(disk ? { disk } : {}),
    sampledAt: (deps.now ?? (() => new Date()))().toISOString(),
  };
}
