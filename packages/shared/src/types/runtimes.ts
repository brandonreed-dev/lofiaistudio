// ============================================
// Runtime Status Types
// ============================================

import type { Model } from './models.js';
import type { RuntimeType } from './modality.js';
import type { RuntimeServiceId, RuntimeServiceKind } from '../runtimeServices.js';

/**
 * A file in a runtime's models directory that is not a model.
 *
 * Multimodal projectors, MTP draft heads and diffusion models land in the same folder as chat models, and
 * the two bugs that follow from hiding them are worse than the clutter: an embedding model offered to the
 * chat picker, or a video model loading into a text session. So the scan reports them with the reason it
 * read from their own header, and the panel shows that instead of nothing.
 */
export interface ExcludedModelFile {
  file: string;
  role: 'projector' | 'draft' | 'unknown';
  /** One sentence: what the file is and why this runtime does not list it as a model. */
  reason: string;
  /** For a projector or draft head that names a model installed here: that model's id. */
  parentId?: string;
}

export interface RuntimeStatus {
  type: RuntimeType;
  connected: boolean;
  endpoint: string;
  version?: string;
  vramUsage?: number;
  vramTotal?: number;
  models: Model[];
  /** Files that are not models, with the reason. Absent when the folder holds only models. */
  excluded?: ExcludedModelFile[];
}

// ============================================
// Process supervision (the Servers panel)
// ============================================

/**
 * Where a supervised service's process is.
 *
 * `starting` ends when the readiness probe answers — which is what makes the panel's
 * "Starting…" chip a fact rather than a spinner drawn over a `spawn()` call that
 * already returned. `restarting` is a crash waiting out its backoff.
 */
export type RuntimeProcessState = 'stopped' | 'starting' | 'running' | 'stopping' | 'crashed' | 'restarting';

/**
 * One service's process state, as `GET /api/runtimes/supervisor` reports it.
 *
 * Deliberately **not** folded into `RuntimeStatus`: five panels read that payload and
 * none of them has an opinion about processes, and `connected` (a health probe) is a
 * different question from `state` (a process Studio may or may not own). Keeping them
 * apart also means a supervised service that is `running` but not answering stays
 * visible as exactly that.
 */
export interface SupervisorServiceStatus {
  service: RuntimeServiceId;
  label: string;
  kind: RuntimeServiceKind;
  /** Every adapter this process serves (the qwen3 pair shares one). */
  adapters: RuntimeType[];
  state: RuntimeProcessState;
  /** The command as stored, so the panel can show what would run. */
  command?: string;
  pid?: number;
  startedAt?: string;
  stoppedAt?: string;
  /** How many times this process has been relaunched after a crash. */
  restarts: number;
  lastExitCode?: number;
  lastError?: string;
}

export interface SupervisorSnapshot {
  /**
   * False when `LOFIAISTUDIO_SUPERVISOR` is off. The panel must then hide Start/Stop
   * rather than offer a control the server would refuse.
   */
  enabled: boolean;
  services: SupervisorServiceStatus[];
}

export type RuntimeLogLevel = 'info' | 'warn' | 'error';

export interface RuntimeLogLine {
  /** Monotonic per service; the cursor a poller passes back as `since`. */
  seq: number;
  at: string;
  level: RuntimeLogLevel;
  text: string;
}

export interface RuntimeLogPage {
  service: RuntimeServiceId;
  lines: RuntimeLogLine[];
  /** Pass as `since` next time. Equal to the request's `since` when nothing was new. */
  nextSince: number;
}

/**
 * The answer to a reachability probe.
 *
 * `reachable` means **the endpoint answered at all** — a 401 or a 404 is a running
 * server, and reporting that as unreachable would send the user hunting for a process
 * that is already up. Only a transport failure is `reachable: false`.
 */
export interface RuntimeProbeResult {
  reachable: boolean;
  /** HTTP status, when there was an answer. */
  status?: number;
  latencyMs: number;
  /** Why the probe could not reach the endpoint (connection refused, timeout, DNS). */
  error?: string;
}

/**
 * One address from the discovery table, with what the probe found.
 *
 * `configured` means the service's resolved endpoint is *this* URL already, so the panel
 * can offer "use this one" only where it would change something.
 */
export interface RuntimeDiscoveryRow {
  port: number;
  label: string;
  service: RuntimeServiceId;
  /** The full URL that was probed. */
  url: string;
  reachable: boolean;
  status?: number;
  latencyMs: number;
  configured: boolean;
  /** A launch command to suggest for this address, when Studio knows one. */
  commandHint: string;
  error?: string;
}
