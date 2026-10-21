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

export interface SystemResources {
  memory: SystemMemoryResources;
  cpu: SystemCpuResources;
  /** Absent when the platform/filesystem cannot answer `statfs`. */
  disk?: SystemDiskResources;
  /** ISO timestamp of the sample. */
  sampledAt: string;
}
