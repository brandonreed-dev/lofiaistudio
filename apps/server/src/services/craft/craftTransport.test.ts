import { describe, expect, it } from 'vitest';
import { spawnCraftTransport } from './craftTransport.js';

/**
 * The spawned transport, over a fake child.
 *
 * The three things that break a stdio client in practice are all reachable here: a message split
 * across two chunks, a final line with no trailing newline, and a process that dies mid-session. The
 * fourth — a leaked child — is asserted on `killTree` rather than on a real pid.
 */

interface FakeChild {
  pid?: number;
  stdin: { written: string[]; ended: boolean; writable: boolean; write(chunk: string): boolean; end(): void };
  stdout: { setEncoding(encoding: string): void; on(event: 'data', handler: (chunk: string) => void): void };
  stderr: { setEncoding(encoding: string): void; on(event: 'data', handler: (chunk: string) => void): void };
  on(event: 'error' | 'exit', handler: (...args: never[]) => void): void;
}

interface Rig {
  /** What `spawn` was called with. */
  called: { cli: string; argv: readonly string[]; options: Record<string, unknown> } | undefined;
  stdout: (chunk: string) => void;
  stderr: (chunk: string) => void;
  exit: (code: number | null, signal?: string | null) => void;
  error: (error: Error) => void;
  child: FakeChild;
  killed: number[];
}

function rig(pid = 4242): Rig {
  const dataHandlers: ((chunk: string) => void)[] = [];
  const errHandlers: ((chunk: string) => void)[] = [];
  const exitHandlers: ((code: number | null, signal: string | null) => void)[] = [];
  const errorHandlers: ((error: Error) => void)[] = [];
  const killed: number[] = [];

  const child: FakeChild = {
    pid,
    stdin: {
      written: [],
      ended: false,
      writable: true,
      write(chunk: string) {
        this.written.push(chunk);
        return true;
      },
      end() {
        this.ended = true;
      },
    },
    stdout: {
      setEncoding() {},
      on(_event, handler) {
        dataHandlers.push(handler);
      },
    },
    stderr: {
      setEncoding() {},
      on(_event, handler) {
        errHandlers.push(handler);
      },
    },
    on(event, handler) {
      if (event === 'exit') exitHandlers.push(handler as never);
      if (event === 'error') errorHandlers.push(handler as never);
    },
  };

  return {
    called: undefined,
    child,
    killed,
    stdout(chunk) {
      for (const handler of dataHandlers) handler(chunk);
    },
    stderr(chunk) {
      for (const handler of errHandlers) handler(chunk);
    },
    exit(code, signal = null) {
      for (const handler of exitHandlers) handler(code, signal);
    },
    error(error) {
      for (const handler of errorHandlers) handler(error);
    },
  };
}

/** Build a transport over the rig, capturing the spawn call. */
function transportOver(options: { pid?: number; maxStderrLines?: number; cwd?: string } = {}) {
  const r = rig(options.pid);
  const transport = spawnCraftTransport('C:\\Program Files\\ArtCraft\\PhotoCraft\\photocraft-cli.exe', ['mcp'], {
    spawnFn: ((cli: string, argv: readonly string[], spawnOptions: Record<string, unknown>) => {
      r.called = { cli, argv, options: spawnOptions };
      return r.child;
    }) as unknown as typeof import('node:child_process').spawn,
    killTree: (pid) => r.killed.push(pid),
    ...(options.maxStderrLines !== undefined ? { maxStderrLines: options.maxStderrLines } : {}),
    ...(options.cwd !== undefined ? { cwd: options.cwd } : {}),
  });
  return { r, transport };
}

describe('spawnCraftTransport — the spawn', () => {
  it('spawns the CLI with an argv array, no shell, and a hidden window', () => {
    const { r } = transportOver({ cwd: 'C:\\out' });

    expect(r.called?.cli).toContain('photocraft-cli.exe');
    expect(r.called?.argv).toEqual(['mcp']);
    expect(r.called?.options['stdio']).toEqual(['pipe', 'pipe', 'pipe']);
    expect(r.called?.options['windowsHide']).toBe(true);
    expect(r.called?.options['cwd']).toBe('C:\\out');
    // A shell would split `C:\Program Files\…` on the space, and would be an injection surface.
    expect(r.called?.options['shell']).toBeUndefined();
  });
});

describe('spawnCraftTransport — reading lines', () => {
  it('delivers two messages that arrive in one chunk', () => {
    const { r, transport } = transportOver();
    const lines: string[] = [];
    transport.onLine((line) => lines.push(line));

    r.stdout('{"a":1}\n{"b":2}\n');

    expect(lines).toEqual(['{"a":1}', '{"b":2}']);
  });

  it('reassembles a message split across chunks', () => {
    const { r, transport } = transportOver();
    const lines: string[] = [];
    transport.onLine((line) => lines.push(line));

    r.stdout('{"jsonrpc":"2.0","id":1,');
    r.stdout('"result":{"ok":true}}\n');

    expect(lines).toEqual(['{"jsonrpc":"2.0","id":1,"result":{"ok":true}}']);
  });

  it('treats CRLF as a line ending, and drops blank lines', () => {
    const { r, transport } = transportOver();
    const lines: string[] = [];
    transport.onLine((line) => lines.push(line));

    r.stdout('{"a":1}\r\n\r\n{"b":2}\r\n');

    expect(lines).toEqual(['{"a":1}', '{"b":2}']);
  });

  it('delivers a final line that never got its newline', () => {
    const { r, transport } = transportOver();
    const lines: string[] = [];
    transport.onLine((line) => lines.push(line));

    r.stdout('{"a":1}');
    r.exit(0);

    expect(lines).toEqual(['{"a":1}']);
  });

  it('stops delivering to a handler that unsubscribed', () => {
    const { r, transport } = transportOver();
    const lines: string[] = [];
    const off = transport.onLine((line) => lines.push(line));

    r.stdout('{"a":1}\n');
    off();
    r.stdout('{"b":2}\n');

    expect(lines).toEqual(['{"a":1}']);
  });
});

describe('spawnCraftTransport — the lifecycle', () => {
  it('writes each message as one JSON line', () => {
    const { r, transport } = transportOver();

    transport.send({ jsonrpc: '2.0', id: 1, method: 'initialize' });

    expect(r.child.stdin.written).toEqual(['{"jsonrpc":"2.0","id":1,"method":"initialize"}\n']);
  });

  it('refuses to send after the app has gone', () => {
    const { r, transport } = transportOver();
    r.exit(1);

    expect(() => transport.send({ jsonrpc: '2.0', id: 1 })).toThrow(/closed/i);
  });

  it('reports a non-zero exit with its code', () => {
    const { r, transport } = transportOver();
    const seen: (Error | undefined)[] = [];
    transport.onClose((error) => seen.push(error));

    r.exit(2);

    expect(seen).toHaveLength(1);
    expect(seen[0]?.message).toContain('code 2');
  });

  it('reports a clean exit with no error', () => {
    const { r, transport } = transportOver();
    const seen: (Error | undefined)[] = [];
    transport.onClose((error) => seen.push(error));

    r.exit(0);

    expect(seen).toEqual([undefined]);
  });

  it('reports a spawn failure (ENOENT) as the close reason', () => {
    const { r, transport } = transportOver();
    const seen: (Error | undefined)[] = [];
    transport.onClose((error) => seen.push(error));

    r.error(new Error('spawn photocraft-cli.exe ENOENT'));

    expect(seen[0]?.message).toContain('ENOENT');
  });

  it('closes stdin and kills the tree, so nothing is left holding a handle', () => {
    const { r, transport } = transportOver({ pid: 777 });

    transport.close();

    expect(r.child.stdin.ended).toBe(true);
    expect(r.killed).toEqual([777]);
  });

  it('is idempotent: a second close does not kill twice or notify twice', () => {
    const { r, transport } = transportOver({ pid: 777 });
    let closes = 0;
    transport.onClose(() => {
      closes += 1;
    });

    transport.close();
    transport.close();

    expect(r.killed).toEqual([777]);
    expect(closes).toBe(1);
  });

  it('keeps the last stderr lines, bounded, for the failure message', () => {
    const { r, transport } = transportOver({ maxStderrLines: 3 });

    for (let index = 0; index < 10; index += 1) r.stderr(`error ${index}\n`);
    r.stderr('error: unknown flag --bridge'); // a half-line, still pending

    const tail = transport.stderrTail();
    expect(tail.length).toBeLessThanOrEqual(5);
    expect(tail.at(-1)).toBe('error: unknown flag --bridge');
    expect(tail).not.toContain('error 0');
  });
});
