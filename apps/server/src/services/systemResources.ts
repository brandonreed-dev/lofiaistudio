import { cpus, freemem, totalmem, type CpuInfo } from 'os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, statfs } from 'fs/promises';
import { existsSync } from 'fs';
import { dirname, resolve } from 'path';
import type {
  SystemDiskResources,
  SystemGpuResources,
  SystemMemoryResources,
  SystemResources,
} from '@lofiaistudio/shared';
import { outputsDir } from './paths.js';

const execFileAsync = promisify(execFile);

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

/**
 * Parse `nvidia-smi --query-gpu=name,memory.total,memory.used --format=csv,noheader,nounits`.
 *
 * The first GPU is the one reported: a multi-GPU machine has no single "system VRAM" figure, and
 * summing them would claim a pool that a single model cannot use. Values are MiB in the CLI's
 * output and bytes here.
 */
export function parseNvidiaSmiGpu(output: string): SystemGpuResources | undefined {
  const line = output
    .split(/\r?\n/)
    .map((entry) => entry.trim())
    .find(Boolean);
  if (!line) return undefined;

  const [name, total, used] = line.split(',').map((part) => part.trim());
  const totalMib = Number(total);
  if (!Number.isFinite(totalMib) || totalMib <= 0) return undefined;
  const usedMib = Number(used);

  return {
    ...(name ? { name } : {}),
    totalBytes: Math.round(totalMib * 1024 * 1024),
    ...(Number.isFinite(usedMib) && usedMib >= 0 ? { usedBytes: Math.round(usedMib * 1024 * 1024) } : {}),
    source: 'nvidia-smi',
  };
}

async function readSysfsGpu(): Promise<SystemGpuResources | undefined> {
  // AMD's amdgpu driver exposes these; NVIDIA's proprietary driver does not.
  try {
    const total = Number((await readFile('/sys/class/drm/card0/device/mem_info_vram_total', 'utf8')).trim());
    if (!Number.isFinite(total) || total <= 0) return undefined;
    const used = Number((await readFile('/sys/class/drm/card0/device/mem_info_vram_used', 'utf8')).trim());
    return {
      totalBytes: total,
      ...(Number.isFinite(used) && used >= 0 ? { usedBytes: used } : {}),
      source: 'sysfs',
    };
  } catch {
    return undefined;
  }
}

/**
 * The host GPU's memory, from the best source this platform has.
 *
 * `nvidia-smi` is the one tool that reports both total and used for NVIDIA cards; AMD is read
 * from sysfs. macOS has no equivalent, so the field is absent and the panels say `—`.
 */
export async function readGpuResources(): Promise<SystemGpuResources | undefined> {
  try {
    const { stdout } = await execFileAsync(
      'nvidia-smi',
      ['--query-gpu=name,memory.total,memory.used', '--format=csv,noheader,nounits'],
      { timeout: 1500, windowsHide: true, maxBuffer: 1024 * 64 },
    );
    const parsed = parseNvidiaSmiGpu(stdout);
    if (parsed) return parsed;
  } catch {
    // No NVIDIA tool, or it refused; try the platform's own source.
  }
  return readSysfsGpu();
}

export interface SystemResourcesDeps {
  cpuInfo?: () => CpuInfo[];
  memory?: () => { totalBytes: number; freeBytes: number };
  disk?: () => Promise<SystemDiskResources | undefined>;
  gpu?: () => Promise<SystemGpuResources | undefined>;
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
  const gpu = deps.gpu ? await deps.gpu() : await readGpuResources();

  return {
    memory: memoryResources(memory.totalBytes, memory.freeBytes),
    cpu: {
      cores: afterInfo.length,
      ...(model ? { model } : {}),
      ...(usage !== undefined ? { usagePercent: Math.round(usage * 10) / 10 } : {}),
    },
    ...(disk ? { disk } : {}),
    ...(gpu ? { gpu } : {}),
    sampledAt: (deps.now ?? (() => new Date()))().toISOString(),
  };
}
