import { createLogger } from './logger.js';

const log = createLogger('background');

/**
 * The one place a background interval is created.
 *
 * Five modules hand-rolled the same four lines — "start an interval, `unref()` it,
 * keep the disposer, clear it on shutdown" (`imapWatcher`, `processSupervisor`, the
 * task scheduler, `agentRunRetention`, `usageRetention`) — and
 * `docs/refactor/05-duplication.md` §8 recorded that a sixth copy would be the point
 * to extract it. The Socials queue tick is that sixth copy, so the helper lands with
 * it and the email scheduler moves onto it.
 *
 * Three rules are the reason this exists, and each one was a bug in at least one of
 * the hand-rolled copies:
 *
 *  - **`unref()`.** A pending interval must not keep the process (or a CLI run, or a
 *    test worker) alive. Every timer in this server does it, and forgetting it once
 *    is enough to hang shutdown.
 *  - **The first run is immediate.** A caller that waits a full interval for its
 *    first tick misses whatever came due while the server was off — the email
 *    scheduler's `void tick()` notes exactly that.
 *  - **A rejection is logged, never thrown.** A failed tick must not kill the
 *    interval: the next tick retries. Swallowing it silently is worse than either,
 *    which is why the default on-error path logs.
 */
export interface BackgroundTaskOptions {
  /** A name for the log line when a tick fails. */
  label: string;
  intervalMs: number;
  /** The work to run on each tick. A rejection is logged and the interval survives. */
  run: () => void | Promise<void>;
  /** Run once immediately instead of waiting for the first interval. Default `true`. */
  runImmediately?: boolean;
}

/**
 * Start a repeating background task and return its disposer.
 *
 * The disposer is safe to call twice, which matters because shutdown and a test's
 * `afterEach` can both reach it.
 */
export function startBackgroundTask(options: BackgroundTaskOptions): () => void {
  const { label, intervalMs, run, runImmediately = true } = options;

  const tick = async (): Promise<void> => {
    try {
      await run();
    } catch (error) {
      // Never rethrow: an unhandled rejection here would take the process down and
      // leave the interval stopped, so a transient failure would become permanent.
      log.error({ err: error }, `${label} tick failed:`);
    }
  };

  const timer = setInterval(() => void tick(), intervalMs);
  timer.unref?.();
  if (runImmediately) void tick();

  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
  };
}
