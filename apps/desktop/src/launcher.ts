/** The path the launcher polls for readiness (token-exempt; see `transportSecurity.ts`). */
export const HEALTH_PATH = '/health';

/** The narrow child-process surface the launcher needs — utilityProcess or `spawn` both satisfy it. */
export interface ChildLike {
  /** Stop the child. `utilityProcess.kill()` sends SIGTERM (POSIX) / terminates (Windows). */
  kill(): void;
}

export interface LaunchDeps {
  /** Start the server child with `env`; return a handle the launcher can signal. */
  start(entry: string, env: NodeJS.ProcessEnv): ChildLike;
  /** True when the loopback server answers (a 200 `/health`). */
  isHealthy(url: string): Promise<boolean>;
  now(): number;
  sleep(ms: number): Promise<void>;
}

export interface LaunchOutcome {
  url: string;
  port: number;
  stop(): void;
}

export interface WaitOptions {
  timeoutMs?: number;
  intervalMs?: number;
}

/**
 * Poll `/health` until the server answers, or fail with an actionable message.
 * The server is a separate process so node-llama-cpp's engine startup (which can
 * freeze a single event loop for minutes — see `scripts/dev.mjs`) cannot stall
 * the window: this loop is what turns "spawned" into "ready".
 */
export async function waitForHealth(
  deps: Pick<LaunchDeps, 'isHealthy' | 'now' | 'sleep'>,
  healthUrl: string,
  options: WaitOptions = {},
): Promise<void> {
  const timeoutMs = options.timeoutMs ?? 60_000;
  const intervalMs = options.intervalMs ?? 250;
  const deadline = deps.now() + timeoutMs;

  for (;;) {
    if (await deps.isHealthy(healthUrl)) return;
    if (deps.now() >= deadline) {
      throw new Error(`Server did not answer ${healthUrl} within ${timeoutMs}ms`);
    }
    await deps.sleep(intervalMs);
  }
}

/**
 * Launch the server, wait for it, and answer the loopback origin the window
 * loads. The token travels in the child's environment — it is never written to
 * disk and never appears in the URL.
 */
export async function launchServer(
  deps: LaunchDeps,
  entry: string,
  port: number,
  env: NodeJS.ProcessEnv,
): Promise<LaunchOutcome> {
  const child = deps.start(entry, env);
  const url = `http://127.0.0.1:${port}`;
  await waitForHealth(deps, `${url}${HEALTH_PATH}`);
  return {
    url,
    port,
    stop: () => child.kill(),
  };
}
