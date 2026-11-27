// ============================================
// System Resource Types
// ============================================

/**
 * What the machine itself has available, as opposed to a runtime's own VRAM
 * report. Read from the host OS by `GET /api/system/resources`.
 */
export interface SystemMemoryResources {
  totalBytes: number;
  freeBytes: number;
  usedBytes: number;
}

export interface SystemCpuResources {
  cores: number;
  /** CPU model string, when the platform reports one. */
  model?: string;
  /** Busy share over the sampling window, 0–100. Absent when no counters moved. */
  usagePercent?: number;
}

export interface SystemDiskResources {
  /** The path whose filesystem was measured — the app's outputs directory. */
  path: string;
  totalBytes: number;
  freeBytes: number;
  usedBytes: number;
}

/**
 * A machine-wide GPU reading.
 *
 * Unlike `RuntimeStatus.vramUsage`, this is the host's GPU, not a runtime's own report — so the
 * Dashboard, Servers and Models panels can show one figure even when no runtime advertises
 * anything. It is absent when the platform has no reliable source (notably macOS), which the
 * panels render as `—` rather than zero.
 */
export interface SystemGpuResources {
  name?: string;
  totalBytes?: number;
  usedBytes?: number;
  source: 'nvidia-smi' | 'sysfs';
}

export interface SystemResources {
  memory: SystemMemoryResources;
  cpu: SystemCpuResources;
  /** Absent when the platform/filesystem cannot answer `statfs`. */
  disk?: SystemDiskResources;
  /** Absent when no GPU reading is available on this platform. */
  gpu?: SystemGpuResources;
  /** ISO timestamp of the sample. */
  sampledAt: string;
}
