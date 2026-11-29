import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { defaultCraftAppConfig } from '@lofiaistudio/shared';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';

/**
 * Tests for the Craft wiring.
 *
 * `craftClient`, `craftTransport`, `craftDiscovery` and `craftRegistry` each have their own suite;
 * what nothing covered is this module — the one place that supplies the **real** dependencies and
 * the accessors a route will read. Everything with an outside effect is only reachable by launching
 * a process (`createTransport`, `createClient`), so those closures are not driven here; everything
 * the routes and `shutdown()` call is.
 *
 * The store is isolated **before** the dynamic import, because the module pulls in the repositories
 * and they open SQLite at import — the P-1 / B-9 pattern.
 */
let wiring: typeof import('./index.js');
let repos: typeof import('../repositories/index.js');
let root: string;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'lofi-craft-index-test-'));
  process.env['LOFIAISTUDIO_CONFIG_DIR'] = root;
  delete process.env['LOFIAISTUDIO_CRAFT'];
  wiring = await import('./index.js');
  repos = await import('../repositories/index.js');
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  delete process.env['LOFIAISTUDIO_CONFIG_DIR'];
  delete process.env['LOFIAISTUDIO_CRAFT'];
  await cleanupIsolatedStore(root);
});

describe('craftRegistry', () => {
  it('follows the flag at call time, so turning it on needs no restart', () => {
    expect(wiring.craftRegistry.available()).toBe(false);

    process.env['LOFIAISTUDIO_CRAFT'] = '1';
    expect(wiring.craftRegistry.available()).toBe(true);

    delete process.env['LOFIAISTUDIO_CRAFT'];
    expect(wiring.craftRegistry.available()).toBe(false);
  });

  it('reports an unconfigured app as idle while the flag is on', () => {
    process.env['LOFIAISTUDIO_CRAFT'] = '1';

    const state = wiring.craftRegistry.state('photocraft');

    expect(state.state).toBe('idle');
    expect(state.toolCount).toBe(0);

    delete process.env['LOFIAISTUDIO_CRAFT'];
  });

  it('lists no tools before a session exists', () => {
    expect(wiring.craftRegistry.tools('photocraft')).toEqual([]);
  });

  it('stops cleanly with nothing open, which is what shutdown relies on', async () => {
    await expect(wiring.stopCraftSessions()).resolves.toBeUndefined();
  });

  it('re-exports the flag reader the routes use', () => {
    expect(wiring.craftEnabled({})).toBe(false);
    expect(wiring.craftEnabled({ LOFIAISTUDIO_CRAFT: '1' })).toBe(true);
    expect(wiring.CRAFT_ENV_VAR).toBe('LOFIAISTUDIO_CRAFT');
  });
});

describe('craftServerDeps.defaultRoot', () => {
  it('creates the configured outputs subfolder for a root-taking app', async () => {
    const path = wiring.craftServerDeps.defaultRoot?.('wordcraft');

    expect(path).toBe(join(root, 'outputs'));
    expect(path && existsSync(path)).toBe(true);
  });
});

describe('craftDiscoveryDeps', () => {
  it('treats a file as installed and a missing path as not', () => {
    const file = join(root, 'probe-cli.exe');
    writeFileSync(file, 'stub');

    expect(wiring.craftDiscoveryDeps.exists?.(file)).toBe(true);
    expect(wiring.craftDiscoveryDeps.exists?.(join(root, 'missing.exe'))).toBe(false);
    // A folder is not a CLI: spawning one would fail with EACCES.
    expect(wiring.craftDiscoveryDeps.exists?.(root)).toBe(false);
  });

  it('reads a file, and returns undefined rather than throwing', () => {
    const file = join(root, 'instance.json');
    writeFileSync(file, '{"port":1234,"token":"tok"}');

    expect(wiring.craftDiscoveryDeps.readFile?.(file)).toContain('1234');
    expect(wiring.craftDiscoveryDeps.readFile?.(join(root, 'nope.json'))).toBeUndefined();
  });

  it('lists a directory, and returns an empty list rather than throwing', () => {
    const dir = join(root, 'config');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'a.txt'), 'x');

    expect(wiring.craftDiscoveryDeps.listDir?.(dir)).toContain('a.txt');
    expect(wiring.craftDiscoveryDeps.listDir?.(join(root, 'missing'))).toEqual([]);
  });
});

describe('craftReadOnlyAccess', () => {
  it('offers nothing while the flag is off, so a room turn is unchanged', () => {
    delete process.env['LOFIAISTUDIO_CRAFT'];

    expect(wiring.craftReadOnlyAccess()).toBeUndefined();
  });

  it('offers nothing when the flag is on but no app holds a session', () => {
    process.env['LOFIAISTUDIO_CRAFT'] = '1';

    // Enabled apps are not enough: listing tools means asking the app, so nothing is offered until
    // someone connects one.
    expect(wiring.craftReadOnlyAccess()).toBeUndefined();

    delete process.env['LOFIAISTUDIO_CRAFT'];
  });

  it('narrows a writing app to reading tools, and hands back one call function', () => {
    const spy = vi.spyOn(wiring.craftRegistry, 'agentApps').mockReturnValue([
      {
        id: 'photocraft',
        name: 'PhotoCraft',
        allowedTools: 'all',
        tools: [
          { name: 'doc_inspect', annotations: { readOnlyHint: true } },
          { name: 'command_run', annotations: { readOnlyHint: false } },
        ],
      },
    ]);

    const access = wiring.craftReadOnlyAccess();

    // The app allowed everything; a surface nobody can approve for still gets reads only.
    expect(access?.apps).toEqual([expect.objectContaining({ id: 'photocraft', allowedTools: 'read-only' })]);
    expect(typeof access?.call).toBe('function');
    spy.mockRestore();
  });

  it('is no Craft tools rather than a failed run when the directory cannot be read', () => {
    const spy = vi.spyOn(wiring.craftRegistry, 'agentApps').mockImplementation(() => {
      throw new Error('the store is closed');
    });

    // A room turn or a scheduled task must not fail because the config could not be read.
    expect(wiring.craftReadOnlyAccess()).toBeUndefined();
    spy.mockRestore();
  });

  it('applies the agent grant before narrowing to reads', () => {
    const photo = {
      id: 'photocraft' as const,
      name: 'PhotoCraft',
      allowedTools: 'all' as const,
      tools: [{ name: 'doc_inspect', annotations: { readOnlyHint: true } }],
    };
    const fig = {
      id: 'figcraft' as const,
      name: 'FigCraft',
      allowedTools: 'all' as const,
      tools: [{ name: 'doc_inspect', annotations: { readOnlyHint: true } }],
    };
    vi.spyOn(wiring.craftRegistry, 'agentApps').mockReturnValue([photo, fig]);

    expect(wiring.craftReadOnlyAccess(['figcraft'])?.apps.map((app) => app.id)).toEqual(['figcraft']);
    expect(wiring.craftReadOnlyAccess([])).toBeUndefined();
  });
});

describe('craftAccessForAgent', () => {
  function seed(id: 'photocraft' | 'figcraft', overrides: Record<string, unknown> = {}) {
    repos.craftAppRepository.add({
      ...defaultCraftAppConfig(id, '2026-01-01T00:00:00.000Z'),
      enabled: true,
      allowedTools: 'all',
      ...overrides,
    } as never);
  }

  function installLocate() {
    return vi.spyOn(wiring.craftServerDeps, 'locate').mockReturnValue('C:/craft/photo-cli.exe');
  }

  it('opens an explicitly granted app and reports it ready', async () => {
    process.env['LOFIAISTUDIO_CRAFT'] = '1';
    seed('photocraft');
    installLocate();
    vi.spyOn(wiring.craftRegistry, 'state').mockReturnValue({ state: 'idle', toolCount: 0 });
    const connect = vi.spyOn(wiring.craftRegistry, 'connect').mockResolvedValue({ state: 'ready', toolCount: 1 });
    vi.spyOn(wiring.craftRegistry, 'tools').mockReturnValue([
      { name: 'doc_inspect', annotations: { readOnlyHint: true } },
    ]);

    const report = await wiring.craftAccessForAgent(['photocraft'], { ensure: true });

    expect(connect).toHaveBeenCalledWith('photocraft');
    expect(report.unavailable).toEqual([]);
    expect(report.ready).toEqual([
      {
        id: 'photocraft',
        name: 'PhotoCraft',
        allowedTools: 'all',
        tools: [{ name: 'doc_inspect', annotations: { readOnlyHint: true } }],
      },
    ]);
  });

  it('carries a failed open back as the reason to relay', async () => {
    process.env['LOFIAISTUDIO_CRAFT'] = '1';
    seed('photocraft');
    installLocate();
    vi.spyOn(wiring.craftRegistry, 'state').mockReturnValue({ state: 'idle', toolCount: 0 });
    vi.spyOn(wiring.craftRegistry, 'connect').mockResolvedValue({
      state: 'error',
      toolCount: 0,
      lastError: 'WordCraft is not running, or is not publishing a control port.',
    });

    const report = await wiring.craftAccessForAgent(['photocraft'], { ensure: true });

    expect(report.ready).toEqual([]);
    expect(report.unavailable[0]?.reason).toContain('not running');
  });

  it('reports a disabled app without trying to spawn it', async () => {
    process.env['LOFIAISTUDIO_CRAFT'] = '1';
    seed('figcraft', { enabled: false });
    const connect = vi.spyOn(wiring.craftRegistry, 'connect');

    const report = await wiring.craftAccessForAgent(['figcraft'], { ensure: true });

    expect(report.unavailable[0]?.reason).toContain('not enabled');
    expect(connect).not.toHaveBeenCalled();
  });

  it('reports the flag rather than a missing app when the integration is off', async () => {
    delete process.env['LOFIAISTUDIO_CRAFT'];
    seed('photocraft');

    const report = await wiring.craftAccessForAgent(['photocraft'], { ensure: true });

    expect(report.unavailable[0]?.reason).toContain('ArtCraft integration is off');
  });

  it('treats an empty grant as none, and an absent one as the legacy ready list', async () => {
    expect(await wiring.craftAccessForAgent([], { ensure: true })).toEqual({ ready: [], unavailable: [] });

    const app = {
      id: 'photocraft' as const,
      name: 'PhotoCraft',
      allowedTools: 'all' as const,
      tools: [],
    };
    vi.spyOn(wiring.craftRegistry, 'agentApps').mockReturnValue([app]);
    const connect = vi.spyOn(wiring.craftRegistry, 'connect');

    const report = await wiring.craftAccessForAgent(undefined, { ensure: true });

    expect(report.ready).toEqual([app]);
    expect(connect).not.toHaveBeenCalled();
  });
});
