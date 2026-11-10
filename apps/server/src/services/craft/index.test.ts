import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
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
let root: string;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'lofi-craft-index-test-'));
  process.env['LOFIAISTUDIO_CONFIG_DIR'] = root;
  delete process.env['LOFIAISTUDIO_CRAFT'];
  wiring = await import('./index.js');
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
});
