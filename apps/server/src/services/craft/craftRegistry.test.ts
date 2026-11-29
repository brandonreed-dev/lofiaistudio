import { describe, expect, it, vi } from 'vitest';
import { defaultCraftAppConfig, type CraftAppConfig, type CraftToolInfo } from '@lofiaistudio/shared';
import type { CraftClient, CraftTransport } from './craftClient.js';
import { CRAFT_ENV_VAR, craftEnabled, createCraftRegistry, type CraftSessionDeps } from './craftRegistry.js';

/**
 * The session state machine, with no process anywhere.
 *
 * Every outside effect is injected, which is what makes the interesting cases reachable: an app that
 * is not installed, a bridge with no running app, a handshake that fails, and a session that goes
 * quiet. The one thing that is *not* mocked is the argv — it comes from the real `craftArgv`, so a
 * test here also proves the catalogue reaches the process correctly.
 */

interface Harness {
  deps: CraftSessionDeps;
  /** Every transport created, in order. */
  transports: { cliPath: string; argv: string[]; transport: CraftTransport; disposed: () => boolean }[];
  /** Every client created, in order. */
  clients: { client: CraftClient; calls: { tool: string; args: Record<string, unknown> }[] }[];
  /** Set what `readConfig` returns. */
  configure: (config: CraftAppConfig | undefined) => void;
  /** Set what `instance` returns. */
  instance: (value: { port: number; token: string } | undefined) => void;
  /** Set where the CLI is. */
  locate: (path: string | undefined) => void;
  /** Set whether the handshake succeeds. */
  fails: (error: Error | undefined) => void;
  /** Turn the flag on or off. */
  enabled: (value: boolean) => void;
}

function harness(overrides: Partial<CraftSessionDeps> = {}): Harness {
  let config: CraftAppConfig | undefined;
  let instance: { port: number; token: string } | undefined;
  let cliPath: string | undefined = 'C:\\Program Files\\ArtCraft\\PhotoCraft\\photocraft-cli.exe';
  let failure: Error | undefined;
  let enabled = true;

  const transports: Harness['transports'] = [];
  const clients: Harness['clients'] = [];

  const deps: CraftSessionDeps = {
    readConfig: () => config,
    locate: () => cliPath,
    instance: () => instance,
    createTransport: (path, argv) => {
      let disposed = false;
      const transport: CraftTransport = {
        send() {},
        onLine: () => () => undefined,
        onClose: () => () => undefined,
        close: () => {
          disposed = true;
        },
        stderrTail: () => ['error: engine not ready'],
      };
      transports.push({ cliPath: path, argv, transport, disposed: () => disposed });
      return transport;
    },
    createClient: (transport) => {
      const calls: { tool: string; args: Record<string, unknown> }[] = [];
      let closed = false;
      const tools: CraftToolInfo[] = [{ name: 'doc_open', annotations: { readOnlyHint: true } }];
      const client: CraftClient = {
        initialize: async () => {
          if (failure) throw failure;
          return { name: 'photocraft', version: '0.22.0' };
        },
        listTools: async () => tools,
        tools: () => tools,
        serverInfo: () => ({ name: 'photocraft' }),
        callTool: async (tool, args = {}) => {
          calls.push({ tool, args });
          return { text: 'ok', isError: false, truncated: false };
        },
        // The real client's `dispose()` closes its transport; the fake must do the same, or the
        // registry looks like it leaks a child process when it does not.
        dispose: () => {
          closed = true;
          transport.close();
        },
        get closed() {
          return closed;
        },
      };
      clients.push({ client, calls });
      return client;
    },
    isEnabled: () => enabled,
    ...overrides,
  };

  return {
    deps,
    transports,
    clients,
    configure: (value) => {
      config = value;
    },
    instance: (value) => {
      instance = value;
    },
    locate: (value) => {
      cliPath = value;
    },
    fails: (error) => {
      failure = error;
    },
    enabled: (value) => {
      enabled = value;
    },
  };
}

/** A stored config for one app, with the defaults and whatever the test cares about. */
function config(overrides: Partial<CraftAppConfig> = {}): CraftAppConfig {
  return { ...defaultCraftAppConfig('photocraft', '2026-01-01T00:00:00.000Z'), enabled: true, ...overrides };
}

describe('craftEnabled', () => {
  it('is off unless the flag asks for it', () => {
    expect(craftEnabled({})).toBe(false);
    expect(craftEnabled({ [CRAFT_ENV_VAR]: '' })).toBe(false);
    expect(craftEnabled({ [CRAFT_ENV_VAR]: '0' })).toBe(false);
    for (const value of ['1', 'true', 'TRUE', ' yes ']) {
      expect(craftEnabled({ [CRAFT_ENV_VAR]: value }), value).toBe(true);
    }
  });
});

describe('createCraftRegistry — opening a session', () => {
  it('reports the flag as unavailable rather than hiding the rows', async () => {
    const h = harness();
    h.enabled(false);
    const registry = createCraftRegistry(h.deps);

    expect(registry.available()).toBe(false);
    expect(registry.state('photocraft')).toMatchObject({ state: 'error' });
    expect(registry.state('photocraft').lastError).toContain(CRAFT_ENV_VAR);
    await expect(registry.connect('photocraft')).resolves.toMatchObject({ state: 'error' });
    expect(h.transports).toHaveLength(0);
  });

  it('says so when the app is not installed, rather than failing to spawn', async () => {
    const h = harness();
    h.locate(undefined);
    const registry = createCraftRegistry(h.deps);

    const state = await registry.connect('photocraft');

    expect(state.state).toBe('error');
    expect(state.lastError).toContain('not installed');
    expect(h.transports).toHaveLength(0);
  });

  it('starts a headless session with the grants the config carries', async () => {
    const h = harness();
    h.configure(config({ readRoots: ['C:\\out'], writeRoots: ['C:\\out'] }));
    const registry = createCraftRegistry(h.deps);

    const state = await registry.connect('photocraft');

    expect(state).toMatchObject({ state: 'ready', toolCount: 1, serverName: 'photocraft', serverVersion: '0.22.0' });
    expect(h.transports).toHaveLength(1);
    expect(h.transports[0]?.cliPath).toContain('photocraft-cli.exe');
    expect(h.transports[0]?.argv).toEqual([
      'mcp',
      '--automation-read-root',
      'C:\\out',
      '--automation-write-root',
      'C:\\out',
    ]);
    expect(state.argv).toEqual(h.transports[0]?.argv);
  });

  it('uses the default outputs folder when the config has no root grant', async () => {
    const defaultRoot = vi.fn(() => 'C:/studio/outputs');
    const h = harness({ defaultRoot });
    h.configure(config());
    const registry = createCraftRegistry(h.deps);

    await registry.connect('photocraft');

    expect(defaultRoot).toHaveBeenCalledWith('photocraft');
    expect(h.transports[0]?.argv).toEqual([
      'mcp',
      '--automation-read-root',
      'C:/studio/outputs',
      '--automation-write-root',
      'C:/studio/outputs',
    ]);
  });

  it('keeps an explicit grant instead of the default', async () => {
    const defaultRoot = vi.fn(() => 'C:/studio/outputs');
    const h = harness({ defaultRoot });
    h.configure(config({ readRoots: ['C:/read'], writeRoots: ['C:/write'] }));
    const registry = createCraftRegistry(h.deps);

    await registry.connect('photocraft');

    expect(defaultRoot).not.toHaveBeenCalled();
    expect(h.transports[0]?.argv).toEqual([
      'mcp',
      '--automation-read-root',
      'C:/read',
      '--automation-write-root',
      'C:/write',
    ]);
  });

  it('does not create a default root for a bridge that refuses roots', async () => {
    const defaultRoot = vi.fn(() => 'C:/studio/outputs');
    const h = harness({ defaultRoot });
    h.configure(config({ mode: 'bridge' }));
    h.instance({ port: 50886, token: 'tok' });
    const registry = createCraftRegistry(h.deps);

    await registry.connect('photocraft');

    expect(defaultRoot).not.toHaveBeenCalled();
    expect(h.transports[0]?.argv).toEqual(['mcp', '--bridge', '50886', '--control-token-file', 'tok']);
  });

  it('refuses a bridge when the app is not running, naming the reason', async () => {
    const h = harness();
    h.configure(config({ mode: 'bridge' }));
    const registry = createCraftRegistry(h.deps);

    const state = await registry.connect('photocraft');

    expect(state.state).toBe('error');
    expect(state.lastError).toContain('not running');
    expect(h.transports).toHaveLength(0);
  });

  it('bridges to a running app with the token the app published', async () => {
    const h = harness();
    h.configure(config({ mode: 'bridge' }));
    h.instance({ port: 50886, token: 'tok' });
    const registry = createCraftRegistry(h.deps);

    const state = await registry.connect('photocraft');

    expect(state.state).toBe('ready');
    // PhotoCraft takes a token *file*, so the path is shown and the secret is not on the argv.
    expect(h.transports[0]?.argv).toEqual(['mcp', '--bridge', '50886', '--control-token-file', 'tok']);
  });

  it('hides an inline token from the argv the panel shows', async () => {
    const h = harness();
    h.configure({ ...defaultCraftAppConfig('solidcraft', '2026-01-01T00:00:00.000Z'), mode: 'bridge' });
    h.instance({ port: 1234, token: 'super-secret' });
    const registry = createCraftRegistry(h.deps);

    const state = await registry.connect('solidcraft');

    // The child still receives the real value…
    expect(h.transports[0]?.argv).toContain('super-secret');
    // …but the state the route returns does not.
    expect(state.argv).toContain('•••••');
    expect(JSON.stringify(state)).not.toContain('super-secret');
  });

  it('refuses a bridge for an app whose CLI has none', async () => {
    const h = harness();
    h.configure({ ...defaultCraftAppConfig('pdfcraft', '2026-01-01T00:00:00.000Z'), mode: 'bridge' });
    h.instance({ port: 1234, token: 'tok' });
    const registry = createCraftRegistry(h.deps);

    const state = await registry.connect('pdfcraft');

    expect(state.state).toBe('error');
    expect(state.lastError).toContain('no bridge mode');
    expect(h.transports).toHaveLength(0);
  });

  it('closes a session whose handshake failed, so the next connect starts clean', async () => {
    const h = harness();
    h.fails(new Error('engine not ready'));
    const registry = createCraftRegistry(h.deps);

    const state = await registry.connect('photocraft');

    expect(state.state).toBe('error');
    expect(state.lastError).toContain('engine not ready');
    expect(h.transports[0]?.disposed()).toBe(true);
    expect(registry.state('photocraft').state).toBe('idle');
  });

  it('connects once, however many callers ask', async () => {
    const h = harness();
    const registry = createCraftRegistry(h.deps);

    await Promise.all([registry.connect('photocraft'), registry.connect('photocraft')]);
    await registry.connect('photocraft');

    expect(h.transports).toHaveLength(1);
    expect(h.clients).toHaveLength(1);
  });
});

describe('createCraftRegistry — using and closing a session', () => {
  it('lists the tools it read, and none before it connected', async () => {
    const h = harness();
    const registry = createCraftRegistry(h.deps);

    expect(registry.tools('photocraft')).toEqual([]);
    await registry.connect('photocraft');
    expect(registry.tools('photocraft').map((tool) => tool.name)).toEqual(['doc_open']);
  });

  it('opens the session on the first tool call, so an agent needs no Connect first', async () => {
    const h = harness();
    const registry = createCraftRegistry(h.deps);

    const result = await registry.callTool('photocraft', 'doc_open', { path: 'a.pcraft' });

    expect(result.text).toBe('ok');
    expect(h.transports).toHaveLength(1);
    expect(h.clients[0]?.calls).toEqual([{ tool: 'doc_open', args: { path: 'a.pcraft' } }]);
  });

  it('refuses a call with the session reason rather than a bare failure', async () => {
    const h = harness();
    h.enabled(false);
    const registry = createCraftRegistry(h.deps);

    await expect(registry.callTool('photocraft', 'doc_open')).rejects.toThrow(CRAFT_ENV_VAR);
  });

  it('closes a session that has gone quiet, and reopens on demand', async () => {
    const h = harness({ idleMs: 5 });
    const registry = createCraftRegistry(h.deps);
    await registry.connect('photocraft');

    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(h.transports[0]?.disposed()).toBe(true);
    expect(registry.state('photocraft').state).toBe('idle');

    await registry.connect('photocraft');
    expect(h.transports).toHaveLength(2);
  });

  it('disposes everything at shutdown, and is safe with nothing open', async () => {
    const h = harness();
    const registry = createCraftRegistry(h.deps);
    await registry.disposeAll(); // nothing open: no throw

    await registry.connect('photocraft');
    await registry.connect('figcraft');

    await registry.disposeAll();

    expect(h.transports.map((entry) => entry.disposed())).toEqual([true, true]);
    expect(registry.state('photocraft').state).toBe('idle');
  });

  it('disconnects one session without touching the others', async () => {
    const h = harness();
    const registry = createCraftRegistry(h.deps);
    await registry.connect('photocraft');
    await registry.connect('figcraft');

    registry.disconnect('photocraft');

    expect(h.transports.map((entry) => entry.disposed())).toEqual([true, false]);
    expect(registry.state('figcraft').state).toBe('ready');
  });
});

describe('createCraftRegistry — what an agent may use', () => {
  it('names only apps that are enabled and already have a session', async () => {
    const h = harness();
    h.configure(config({ enabled: true, allowedTools: 'read-only' }));
    const registry = createCraftRegistry(h.deps);

    // Enabled but never connected: no tools, because listing them would mean starting the engine.
    expect(registry.agentApps()).toEqual([]);

    await registry.connect('photocraft');
    expect(registry.agentApps()).toMatchObject([{ id: 'photocraft', name: 'PhotoCraft', allowedTools: 'read-only' }]);
  });

  it('leaves out a disabled app even when its session is ready', async () => {
    const h = harness();
    h.configure(config({ enabled: true }));
    const registry = createCraftRegistry(h.deps);
    await registry.connect('photocraft');

    h.configure(config({ enabled: false }));

    expect(registry.agentApps()).toEqual([]);
    // …and the session is still usable from the panel: the switch governs agents, not the app.
    expect(registry.state('photocraft').state).toBe('ready');
  });

  it('names nothing at all while the flag is off', async () => {
    const h = harness();
    const registry = createCraftRegistry(h.deps);
    h.enabled(false);

    expect(registry.agentApps()).toEqual([]);
  });

  it('resolves one tool only from a ready session', async () => {
    const h = harness();
    const registry = createCraftRegistry(h.deps);

    expect(registry.toolFor('photocraft', 'doc_open')).toBeUndefined();

    await registry.connect('photocraft');
    expect(registry.toolFor('photocraft', 'doc_open')).toMatchObject({ name: 'doc_open' });
    expect(registry.toolFor('photocraft', 'nope')).toBeUndefined();
  });
});

describe('createCraftRegistry — the call record', () => {
  it('reports the app, the tool and a duration — and never the arguments', async () => {
    const seen: unknown[] = [];
    const h = harness({ onCall: (call) => seen.push(call) });
    const registry = createCraftRegistry(h.deps);

    await registry.callTool('photocraft', 'doc_open', { path: 'C:\\secret\\mail.psd' });

    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ appId: 'photocraft', tool: 'doc_open', ok: true });
    expect(typeof (seen[0] as { durationMs: unknown }).durationMs).toBe('number');
    // A path is an argument, and an activity row is stored and rendered.
    expect(JSON.stringify(seen)).not.toContain('mail.psd');
  });

  it('reports a failed call with its reason', async () => {
    const seen: { ok: boolean; error?: string }[] = [];
    const h = harness({ onCall: (call) => seen.push(call) });
    h.enabled(false);
    const registry = createCraftRegistry(h.deps);

    await expect(registry.callTool('photocraft', 'doc_open')).rejects.toThrow(CRAFT_ENV_VAR);
    expect(seen[0]?.ok).toBe(false);
    expect(seen[0]?.error).toContain(CRAFT_ENV_VAR);
  });

  it('lets a throwing listener fail nothing', async () => {
    const h = harness({
      onCall: () => {
        throw new Error('the activity store is closed');
      },
    });
    const registry = createCraftRegistry(h.deps);

    await expect(registry.callTool('photocraft', 'doc_open')).resolves.toMatchObject({ text: 'ok' });
  });
});
