import { spawn } from 'node:child_process';
import { createKillTree } from '../runtimes/processSupervisor.js';
import type { CraftTransport } from './craftClient.js';

/**
 * The spawned transport: one `<app>-cli mcp …` child, its stdout read as JSON-RPC lines.
 *
 * Four rules, each because the alternative is a stuck session or a leaked process:
 *
 * 1. **No shell.** `spawn(cli, argv)` with an argument array — a path with a space is the normal
 *    case on Windows (`C:\Program Files\ArtCraft\…`), and a shell string would break it (and would
 *    be an injection surface for a user-supplied `cliPath`).
 * 2. **Lines are split across chunk boundaries.** A pipe delivers arbitrary slices; a JSON message
 *    that arrives in two chunks is the common case, not the edge case.
 * 3. **stderr is kept, bounded.** A CLI's refusal is usually one line, and it is what the error
 *    message quotes — but an app that prints progress must not grow a buffer without limit.
 * 4. **Closing ends the tree.** `stdin.end()` is the polite shutdown for a stdio server; a tree kill
 *    follows, because a headless engine that ignored EOF would keep its handles and the event loop
 *    (the reasoning `stopSupervisedRuntimes` records).
 */

/** Lines kept from stderr: enough for the reason, short enough to never grow. */
export const MAX_STDERR_LINES = 200;

export interface CraftSpawnOptions {
  /** Injected so a test drives the parser and the lifecycle without a process. */
  spawnFn?: typeof spawn;
  /** Injected tree kill. Defaults to the supervisor's, which is the one implementation we have. */
  killTree?: (pid: number) => void;
  /** The folder the CLI runs in. */
  cwd?: string;
  maxStderrLines?: number;
}

/** The slice of a child process this module reads. */
interface CraftChild {
  pid?: number;
  stdin: { write(chunk: string): boolean; end(): void; writable?: boolean };
  stdout: { setEncoding(encoding: string): void; on(event: 'data', handler: (chunk: string) => void): void };
  stderr: { setEncoding(encoding: string): void; on(event: 'data', handler: (chunk: string) => void): void };
  on(event: 'error', handler: (error: Error) => void): void;
  on(event: 'exit', handler: (code: number | null, signal: string | null) => void): void;
  kill?: (signal?: string) => void;
}

export function spawnCraftTransport(
  cliPath: string,
  argv: readonly string[],
  options: CraftSpawnOptions = {},
): CraftTransport {
  const spawnFn = options.spawnFn ?? spawn;
  const killTree = options.killTree ?? createKillTree();
  const maxStderr = options.maxStderrLines ?? MAX_STDERR_LINES;

  const lineHandlers = new Set<(line: string) => void>();
  const closeHandlers = new Set<(error?: Error) => void>();
  const stderr: string[] = [];

  let closed = false;
  let remainder = '';
  let stderrRemainder = '';

  const child = (options.cwd
    ? spawnFn(cliPath, [...argv], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, cwd: options.cwd })
    : spawnFn(cliPath, [...argv], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })) as unknown as CraftChild;

  function emitLine(line: string): void {
    if (!line.trim()) return;
    for (const handler of lineHandlers) handler(line);
  }

  function finish(error?: Error): void {
    if (closed) return;
    closed = true;
    // A final line without a trailing newline is still a message.
    const trailing = remainder.trim();
    remainder = '';
    if (trailing) emitLine(trailing);
    for (const handler of closeHandlers) handler(error);
    lineHandlers.clear();
    closeHandlers.clear();
  }

  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk: string) => {
    remainder += chunk;
    const lines = remainder.split(/\r?\n/);
    remainder = lines.pop() ?? '';
    for (const line of lines) emitLine(line);
  });

  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk: string) => {
    stderrRemainder += chunk;
    const lines = stderrRemainder.split(/\r?\n/);
    stderrRemainder = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.trim()) continue;
      stderr.push(line);
      if (stderr.length > maxStderr) stderr.splice(0, stderr.length - maxStderr);
    }
  });

  child.on('error', (error: Error) => {
    // ENOENT lands here: the path was discovered but is not runnable (or was removed since).
    finish(error);
  });

  child.on('exit', (code: number | null, signal: string | null) => {
    if (closed) return;
    const reason =
      signal !== null
        ? `the app was stopped (${signal})`
        : code === 0
          ? undefined
          : `the app exited with code ${String(code)}`;
    finish(reason ? new Error(reason) : undefined);
  });

  return {
    send(message) {
      if (closed) throw new Error('The Craft session is closed.');
      if (child.stdin.writable === false) throw new Error('The Craft app is no longer accepting input.');
      child.stdin.write(`${JSON.stringify(message)}\n`);
    },

    onLine(handler) {
      lineHandlers.add(handler);
      return () => lineHandlers.delete(handler);
    },

    onClose(handler) {
      closeHandlers.add(handler);
      return () => closeHandlers.delete(handler);
    },

    close() {
      if (closed) return;
      const pid = child.pid;
      try {
        child.stdin.end();
      } catch {
        // Already ended; the tree kill below is what matters.
      }
      if (typeof pid === 'number' && pid > 0) killTree(pid);
      // Report the close now rather than waiting for an exit event a force kill may skip.
      finish(new Error('the app was closed by the Studio'));
    },

    stderrTail() {
      const tail = stderrRemainder.trim() ? [...stderr, stderrRemainder.trim()] : [...stderr];
      return tail.slice(-5);
    },
  };
}
