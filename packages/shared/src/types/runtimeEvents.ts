// ============================================
// Runtime Event Types
// ============================================

import type { RuntimeServiceId } from '../runtimeServices.js';

/**
 * What happened to a runtime service.
 *
 * Two observers write these rows and they answer different questions, which is why
 * `source` is recorded rather than inferred:
 *
 * - `supervisor` — a **process** transition: Studio launched it, stopped it, or it died.
 * - `watchdog` — a **connectivity** transition: the health probe's answer changed.
 *
 * A service can be `running` *and* `offline` at the same time (it started but never
 * answered), so the two are not the same event and must not be collapsed into one row.
 */
export type RuntimeEventType = 'started' | 'stopped' | 'crashed' | 'restarted' | 'online' | 'offline';

export type RuntimeEventSource = 'supervisor' | 'watchdog';

/**
 * One recorded runtime lifecycle transition — the `runtimeEvents` collection.
 *
 * This is what makes the Servers panel's Events list and its incidents figure real, and
 * what an uptime strip can honestly be derived from. It exists because nothing recorded a
 * runtime's history: `GET /api/runtimes` reports the *current* state, and the watchdog kept
 * its previous answer in memory only.
 *
 * Pruned by `RUNTIME_EVENT_RETENTION_DAYS` (30 by default) — see `docs/servers.md`.
 */
export interface RuntimeEvent {
  id: string;
  service: RuntimeServiceId;
  type: RuntimeEventType;
  /** ISO timestamp of the transition. */
  at: string;
  /** Why, when there is a why: the exit code, the failure reason, the endpoint. */
  detail?: string;
  source: RuntimeEventSource;
  /** The adapter that reported a connectivity change (`watchdog` rows only). */
  runtime?: string;
}
