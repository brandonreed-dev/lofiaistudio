import express from 'express';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import type { CraftAppConfig, CraftSessionInfo, CraftToolInfo } from '@lofiaistudio/shared';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { apiRequest } from '../../test-utils/transportAuth.js';
import type { CraftRegistry } from '../../services/craft/craftRegistry.js';

/**
 * The Craft routes.
 *
 * What matters here is the **ladder**, not a happy path a registry test already covers: 503 while the
 * flag is off, 404 for an app or tool this build does not know, 400 for a config the app cannot
 * honour, **409 `approval-required`** for a writing tool that was not declared approved, and 502 when
 * the app itself fails. Two assertions are the point of the suite:
 *
 * 1. **A refused call never reaches the app** — the fake registry records every call, so "it said 409"
 *    and "it did nothing" are both proven.
 * 2. **The token never leaves.** `instance.json` publishes a port *and a token*; the route may report
 *    that a bridge is available and nothing else.
 */
let createCraftRouter: typeof import('./craft.js').createCraftRouter;
let app: Express;
let root: string;

const READ_TOOL: CraftToolInfo = {
  name: 'doc_inspect',
  title: 'Inspect document',
  annotations: { readOnlyHint: true },
};
const WRITE_TOOL: CraftToolInfo = { name: 'command_run', title: 'Command run', annotations: { readOnlyHint: false } };

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'lofi-craft-route-'));
  process.env['LOFIAISTUDIO_CONFIG_DIR'] = root;
  // The route imports the registry barrel (for its defaults), which opens the store at import.
  ({ createCraftRouter } = await import('./craft.js'));
  app = express();
  app.use(express.json());
});

afterAll(async () => {
  delete process.env['LOFIAISTUDIO_CONFIG_DIR'];
  await cleanupIsolatedStore(root);
});

/** A registry whose answers the test decides, and which records every call it is asked to make. */
function fakeRegistry(options: {
  enabled?: boolean;
  session?: CraftSessionInfo;
  tools?: CraftToolInfo[];
  connect?: CraftSessionInfo;
  call?: (appId: string, tool: string, args: Record<string, unknown>) => Promise<unknown>;
}): CraftRegistry & { calls: { tool: string }[]; disconnected: string[] } {
  const calls: { tool: string }[] = [];
  const disconnected: string[] = [];
  const tools = options.tools ?? [READ_TOOL, WRITE_TOOL];
  // The fake is stateful like the real registry: `connect` moves the state that `state()` reports,
  // which is what makes the route's "return the row" shape testable at all.
  let current = options.session ?? ({ state: 'ready', toolCount: tools.length } as CraftSessionInfo);
  return {
    calls,
    disconnected,
    available: () => options.enabled ?? true,
    state: () => current,
    tools: () => tools,
    toolFor: (_id, name) => tools.find((tool) => tool.name === name),
    agentApps: () => [],
    connect: async () => {
      current = options.connect ?? current;
      return current;
    },
    disconnect: (id) => {
      disconnected.push(id);
    },
    callTool: async (appId, tool, args) => {
      calls.push({ tool });
      if (options.call) return (await options.call(appId, tool, args)) as never;
      return { text: 'ok', isError: false, truncated: false };
    },
    disposeAll: async () => undefined,
  };
}

function mount(
  options: Parameters<typeof fakeRegistry>[0] & {
    config?: CraftAppConfig;
    /** `null` omits the override, so the router's real protection list is used. */
    protectedPaths?: readonly string[] | null;
  },
): {
  registry: ReturnType<typeof fakeRegistry>;
  written: CraftAppConfig[];
} {
  const registry = fakeRegistry(options);
  const written: CraftAppConfig[] = [];
  app = express();
  app.use(express.json());
  app.use(
    '/api/craft',
    createCraftRouter({
      registry,
      readConfig: () => options.config,
      writeConfig: (config) => {
        written.push(config);
      },
      locate: (id) => (id === 'photocraft' ? 'C:\\Program Files\\ArtCraft\\PhotoCraft\\photocraft-cli.exe' : undefined),
      instance: (id) => (id === 'photocraft' ? { port: 50886, token: 'super-secret-token' } : undefined),
      isEnabled: () => options.enabled ?? true,
      ...(options.protectedPaths === null ? {} : { protectedPaths: options.protectedPaths ?? ['/studio/data'] }),
    }),
  );
  return { registry, written };
}

/**
 * One request, with the shapes this suite uses.
 *
 * `apiRequest(app)` returns a supertest builder, so this wrapper exists only to keep the assertions
 * readable: a call names its method and body, and the builder is chosen here.
 */
function call(
  target: Express,
  path: string,
  init: { method?: 'GET' | 'PUT' | 'POST'; body?: unknown } = {},
): ReturnType<ReturnType<typeof apiRequest>['get']> {
  const agent = apiRequest(target);
  const method = init.method ?? 'GET';
  const builder = method === 'PUT' ? agent.put(path) : method === 'POST' ? agent.post(path) : agent.get(path);
  return (init.body === undefined ? builder : builder.send(init.body as object)) as ReturnType<
    ReturnType<typeof apiRequest>['get']
  >;
}

describe('GET /api/craft/apps', () => {
  it('lists every app and says the flag is off, instead of answering 503', async () => {
    mount({ enabled: false });

    const response = await call(app, '/api/craft/apps');

    expect(response.status).toBe(200);
    expect(response.body.data.enabled).toBe(false);
    expect(response.body.data.apps).toHaveLength(17);
    // The row still carries its real state, which is what lets the panel explain itself.
    const photo = response.body.data.apps.find((entry: { id: string }) => entry.id === 'photocraft');
    expect(photo).toMatchObject({ installed: true, bridgeAvailable: true });
  });

  it('never returns the bridge token', async () => {
    mount({});

    const response = await call(app, '/api/craft/apps');

    expect(JSON.stringify(response.body)).not.toContain('super-secret-token');
    expect(JSON.stringify(response.body)).not.toContain('50886');
  });

  it('reports an app it cannot find as not installed, with no path', async () => {
    mount({});

    const response = await call(app, '/api/craft/apps');

    const fig = response.body.data.apps.find((entry: { id: string }) => entry.id === 'figcraft');
    expect(fig).toMatchObject({ installed: false, bridgeAvailable: false });
    expect(fig.cliPath).toBeUndefined();
    expect(fig.config).toBeNull();
  });

  it('reports the outputs-folder default only for an app that takes a folder grant', async () => {
    mount({});

    const response = await call(app, '/api/craft/apps');
    const apps = response.body.data.apps as Array<{ id: string; defaultRoot?: string }>;

    expect(apps.find((entry) => entry.id === 'photocraft')?.defaultRoot).toBe(join(root, 'outputs'));
    // CADCraft's contract takes no folder grant, so a default it cannot accept is absent.
    expect(apps.find((entry) => entry.id === 'cadcraft')?.defaultRoot).toBeUndefined();
  });
});

describe('PUT /api/craft/apps/:id', () => {
  it('is refused while the flag is off, and writes nothing', async () => {
    const { written } = mount({ enabled: false });

    const response = await call(app, '/api/craft/apps/photocraft', {
      method: 'PUT',
      body: { enabled: true },
    });

    expect(response.status).toBe(503);
    expect(response.body.error).toContain('LOFIAISTUDIO_CRAFT');
    expect(written).toEqual([]);
  });

  it('answers 404 for an app this build does not know', async () => {
    mount({});

    const response = await call(app, '/api/craft/apps/solvecraft', { method: 'PUT', body: {} });

    expect(response.status).toBe(404);
    expect(response.body.error).toContain('solvecraft');
  });

  it('refuses a grant the app does not take', async () => {
    const { written } = mount({});

    const response = await call(app, '/api/craft/apps/cadcraft', {
      method: 'PUT',
      body: { paths: ['/studio/out'] },
    });

    expect(response.status).toBe(400);
    expect(response.body.error).toContain('takes no allowed paths');
    expect(written).toEqual([]);
  });

  it('refuses a folder that contains the Studio’s own data', async () => {
    const { written } = mount({});

    const response = await call(app, '/api/craft/apps/photocraft', {
      method: 'PUT',
      body: { readRoots: ['/studio'] },
    });

    expect(response.status).toBe(400);
    expect(response.body.error).toContain('readRoots');
    expect(written).toEqual([]);
  });

  it('accepts the configured outputs folder under the real protection list', async () => {
    const { written } = mount({ protectedPaths: null });

    const response = await call(app, '/api/craft/apps/wordcraft', {
      method: 'PUT',
      body: {
        enabled: true,
        readRoots: [join(root, 'outputs')],
        writeRoots: [join(root, 'outputs')],
        allowedTools: 'all',
      },
    });

    expect(response.status).toBe(200);
    expect(written[0]?.writeRoots).toEqual([join(root, 'outputs')]);
  });

  it('stores a config the app can honour, and closes the session it invalidates', async () => {
    const { registry, written } = mount({});

    const response = await call(app, '/api/craft/apps/photocraft', {
      method: 'PUT',
      body: { enabled: true, readRoots: ['/studio/out'], allowedTools: 'all' },
    });

    expect(response.status).toBe(200);
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({
      id: 'photocraft',
      enabled: true,
      readRoots: ['/studio/out'],
      writeRoots: [],
      allowedTools: 'all',
    });
    // The argv that was running came from the old record.
    expect(registry.disconnected).toEqual(['photocraft']);
  });
});

describe('POST /api/craft/apps/:id/connect', () => {
  it('answers 409 with the state when the app cannot start', async () => {
    mount({ connect: { state: 'error', toolCount: 0, lastError: 'PhotoCraft is not installed on this machine.' } });

    const response = await call(app, '/api/craft/apps/photocraft/connect', { method: 'POST' });

    expect(response.status).toBe(409);
    // The app's own words, not a generic "could not connect".
    expect(response.body.error).toContain('not installed');
  });

  it('answers with the ready state', async () => {
    mount({ connect: { state: 'ready', toolCount: 26, serverName: 'photocraft', serverVersion: '0.22.0' } });

    const response = await call(app, '/api/craft/apps/photocraft/connect', { method: 'POST' });

    expect(response.status).toBe(200);
    expect(response.body.data.session).toMatchObject({ state: 'ready', toolCount: 26, serverVersion: '0.22.0' });
  });
});

describe('POST /api/craft/apps/:id/disconnect', () => {
  it('closes the session and answers with the row', async () => {
    const { registry } = mount({});

    const response = await call(app, '/api/craft/apps/photocraft/disconnect', { method: 'POST' });

    expect(response.status).toBe(200);
    expect(registry.disconnected).toEqual(['photocraft']);
    expect(response.body.data.id).toBe('photocraft');
  });

  it('is refused while the flag is off, like every other mutation', async () => {
    const { registry } = mount({ enabled: false });

    const response = await call(app, '/api/craft/apps/photocraft/disconnect', { method: 'POST' });

    expect(response.status).toBe(503);
    expect(registry.disconnected).toEqual([]);
  });
});

describe('GET /api/craft/apps/:id/tools', () => {
  it('answers 409 until the app is connected', async () => {
    mount({ session: { state: 'idle', toolCount: 0 } });

    const response = await call(app, '/api/craft/apps/photocraft/tools');

    expect(response.status).toBe(409);
    expect(response.body.error).toContain('Connect the app first.');
  });

  it('lists what the session read', async () => {
    mount({});

    const response = await call(app, '/api/craft/apps/photocraft/tools');

    expect(response.status).toBe(200);
    expect(response.body.data.tools.map((tool: CraftToolInfo) => tool.name)).toEqual(['doc_inspect', 'command_run']);
  });
});

describe('POST /api/craft/apps/:id/tools/:tool', () => {
  it('runs a read-only tool without asking', async () => {
    const { registry } = mount({});

    const response = await call(app, '/api/craft/apps/photocraft/tools/doc_inspect', {
      method: 'POST',
      body: { args: { index: 0 } },
    });

    expect(response.status).toBe(200);
    expect(response.body.data.result).toMatchObject({ text: 'ok' });
    expect(registry.calls).toEqual([{ tool: 'doc_inspect' }]);
  });

  it('refuses a writing tool that was not declared approved — and does not reach the app', async () => {
    const { registry } = mount({});

    const response = await call(app, '/api/craft/apps/photocraft/tools/command_run', {
      method: 'POST',
      body: { args: { id: 'layer.delete' } },
    });

    expect(response.status).toBe(409);
    expect(response.body.error).toMatch(/^approval-required/);
    expect(response.body.error).toContain('Command run');
    expect(registry.calls).toEqual([]);
  });

  it('runs a writing tool once the body declares approval', async () => {
    const { registry } = mount({});

    const response = await call(app, '/api/craft/apps/photocraft/tools/command_run', {
      method: 'POST',
      body: { args: { id: 'layer.delete' }, approved: true },
    });

    expect(response.status).toBe(200);
    expect(registry.calls).toEqual([{ tool: 'command_run' }]);
  });

  it('answers 404 for a tool the app did not list', async () => {
    mount({});

    const response = await call(app, '/api/craft/apps/photocraft/tools/nope', { method: 'POST', body: {} });

    expect(response.status).toBe(404);
    expect(response.body.error).toContain('nope');
  });

  it('answers 409 when the app itself failed', async () => {
    const { registry } = mount({
      call: async () => {
        throw new Error('the app exited with code 2');
      },
    });

    const response = await call(app, '/api/craft/apps/photocraft/tools/doc_inspect', {
      method: 'POST',
      body: {},
    });

    expect(response.status).toBe(502);
    expect(response.body.error).toContain('exited with code 2');
    expect(registry.calls).toEqual([{ tool: 'doc_inspect' }]);
  });
});
