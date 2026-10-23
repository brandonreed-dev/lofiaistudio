import type { AppSettings, RuntimeProcessConfig, RuntimeServiceId } from '@lofiaistudio/shared';
import { RUNTIME_PROCESS_LIMITS, RUNTIME_SERVICES } from '@lofiaistudio/shared';

/**
 * The Configure tab's draft, and the patch it produces.
 *
 * Pure, and unit-tested, for the same reason the Settings panel's patch builder is: the
 * rules here are what stop a save from *erasing* something.
 *
 * `PUT /api/settings` merges (`{ ...current, ...patch }`) and the server replaces the
 * `runtimes` and `runtimeProcesses` objects wholesale rather than merging into them, so:
 *
 * - **`runtimes` travels whole** whenever one of its fields changed — a partial object would
 *   drop the other endpoints;
 * - **a blank API-key field is never sent** — the draft starts empty rather than holding the
 *   stored mask, so saving an endpoint cannot wipe a key (`docs/integrations.md` sets the
 *   same rule for a blank secret);
 * - **only the fields this tab owns** are named, so a save cannot clobber `outputDir` or the
 *   cloud rows, which belong to other surfaces.
 */

export interface ServerDraft {
  /** This service's endpoint (`runtimes.<endpointKey>`), trimmed. */
  endpoint: string;
  /** The launch command, stored verbatim. */
  command: string;
  /** Working directory; empty means "inherit the server's". */
  cwd: string;
  autoStart: boolean;
  restartOnCrash: boolean;
  healthIntervalSec: number;
  /**
   * The bearer key for a service that needs one (Unsloth). Starts empty on purpose: the
   * stored value is never returned by the API, so there is nothing to prefill.
   */
  apiKey: string;
}

/** The draft for a service, from the stored record. */
export function serverDraftFrom(service: RuntimeServiceId, settings: AppSettings | undefined): ServerDraft {
  const definition = RUNTIME_SERVICES[service];
  const endpoint = definition.endpointKey ? (settings?.runtimes?.[definition.endpointKey] ?? '') : '';
  const process: RuntimeProcessConfig = settings?.runtimeProcesses?.[service] ?? {};
  return {
    endpoint,
    command: process.command ?? '',
    cwd: process.cwd ?? '',
    autoStart: process.autoStart ?? false,
    restartOnCrash: process.restartOnCrash ?? false,
    healthIntervalSec: process.healthIntervalSec ?? RUNTIME_PROCESS_LIMITS.minHealthIntervalSec,
    apiKey: '',
  };
}

/** The stored health interval, clamped to the bounds the server accepts. */
export function clampHealthInterval(value: number): number {
  const { minHealthIntervalSec, maxHealthIntervalSec } = RUNTIME_PROCESS_LIMITS;
  if (!Number.isFinite(value)) return minHealthIntervalSec;
  return Math.min(maxHealthIntervalSec, Math.max(minHealthIntervalSec, Math.round(value)));
}

/** Absolute on Windows (`C:\…`, `\\server\share`) or POSIX (`/…`). */
export function isAbsolutePath(path: string): boolean {
  return /^([a-zA-Z]:[\\/]|\\\\|\/)/.test(path.trim());
}

/**
 * The patch a save should send: only what changed, and only what this tab owns.
 *
 * Returns `{}` when nothing changed, so the caller can skip the request entirely.
 */
export function serverPatchFromDraft(
  service: RuntimeServiceId,
  draft: ServerDraft,
  settings: AppSettings | undefined,
): Partial<AppSettings> {
  const definition = RUNTIME_SERVICES[service];
  const stored = serverDraftFrom(service, settings);
  const patch: Partial<AppSettings> = {};

  // ── The endpoint (and the key), as one whole object ──
  if (definition.endpointKey) {
    const endpointChanged = draft.endpoint.trim() !== stored.endpoint.trim();
    const keyChanged = definition.apiKeyKey !== null && draft.apiKey.trim() !== '';
    if (endpointChanged || keyChanged) {
      const next: AppSettings['runtimes'] = { ...(settings?.runtimes ?? {}) };
      if (endpointChanged) {
        // An emptied field clears the key: that is how a service is un-pointed, and the
        // adapter then reports itself as *not configured* rather than probing a stale URL.
        if (draft.endpoint.trim() === '') delete next[definition.endpointKey];
        else next[definition.endpointKey] = draft.endpoint.trim();
      }
      if (keyChanged && definition.apiKeyKey) next[definition.apiKeyKey] = draft.apiKey.trim();
      patch.runtimes = next;
    }
  }

  // ── The process config, as one whole object for this service ──
  const command = draft.command.trim();
  const cwd = draft.cwd.trim();
  const healthIntervalSec = clampHealthInterval(draft.healthIntervalSec);
  const processChanged =
    command !== stored.command.trim() ||
    cwd !== stored.cwd.trim() ||
    draft.autoStart !== stored.autoStart ||
    draft.restartOnCrash !== stored.restartOnCrash ||
    healthIntervalSec !== stored.healthIntervalSec;

  if (processChanged) {
    const next: RuntimeProcessConfig = {
      ...(command ? { command } : {}),
      ...(cwd ? { cwd } : {}),
      autoStart: draft.autoStart,
      restartOnCrash: draft.restartOnCrash,
      healthIntervalSec,
    };
    patch.runtimeProcesses = { ...(settings?.runtimeProcesses ?? {}), [service]: next };
  }

  return patch;
}

/** True when the draft differs from the stored record, compared as the *patch* would be. */
export function serverDraftDirty(
  service: RuntimeServiceId,
  draft: ServerDraft,
  settings: AppSettings | undefined,
): boolean {
  return Object.keys(serverPatchFromDraft(service, draft, settings)).length > 0;
}

/**
 * The first reason the server would refuse this draft, phrased for a person.
 *
 * Only the rules the validator enforces: a command over the limit, and a *relative* working
 * directory. An endpoint's URL shape is deliberately **not** checked — the server does not
 * enforce it either, and `Test` is what reports a scheme-less address.
 */
export function serverDraftProblem(draft: ServerDraft): string | undefined {
  if (draft.command.trim().length > RUNTIME_PROCESS_LIMITS.maxCommandLength) {
    return `The launch command is longer than ${RUNTIME_PROCESS_LIMITS.maxCommandLength} characters.`;
  }
  if (draft.cwd.trim() !== '' && !isAbsolutePath(draft.cwd)) {
    return 'The working directory must be an absolute path, or empty to use the server’s.';
  }
  if (draft.cwd.trim().length > RUNTIME_PROCESS_LIMITS.maxCwdLength) {
    return `The working directory is longer than ${RUNTIME_PROCESS_LIMITS.maxCwdLength} characters.`;
  }
  return undefined;
}

/** Why Start is unavailable, when it is. `undefined` means it is available. */
export function startBlockedReason(
  service: RuntimeServiceId,
  command: string,
  supervisionEnabled: boolean,
): string | undefined {
  const definition = RUNTIME_SERVICES[service];
  if (definition.kind !== 'external') {
    return `${definition.label} runs inside LoFi AI Studio, so there is no process to start.`;
  }
  if (!supervisionEnabled) {
    return 'Process supervision is off. Start the server with LOFIAISTUDIO_SUPERVISOR=1 to enable Start and Stop.';
  }
  if (command.trim() === '') {
    return 'No launch command is stored yet — add one in Configure, save, then start it.';
  }
  return undefined;
}
