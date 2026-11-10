import { describe, expect, it } from 'vitest';
import {
  CRAFT_APP_IDS,
  CRAFT_APPS,
  craftAppConfigProblem,
  craftAppDefinition,
  craftArgv,
  craftGrantSummary,
  craftPermissionFields,
  craftRootProblem,
  craftToolName,
  craftToolNeedsApproval,
  defaultCraftAppConfig,
  isCraftAppId,
  type CraftLaunchConfig,
} from './craftApps.js';

/**
 * The Craft catalogue's contract tests.
 *
 * The table is a **third party's** flag vocabulary, so the risk here is not a logic bug — it is a
 * row that quietly stops matching the binary. Two things guard it:
 *
 * 1. **One exact argv test per app** (below). A typo in a flag name fails here, not at the first
 *    spawn attempt.
 * 2. `craftApps.contract.test.ts` re-reads each installed CLI's own `mcp --help` and asserts the
 *    flags this table claims are still there. That is the one that catches an ArtCraft update.
 */

describe('the catalogue', () => {
  it('lists 17 apps with a row for each, and every row names its own id', () => {
    expect(CRAFT_APP_IDS).toHaveLength(17);
    expect(Object.keys(CRAFT_APPS)).toHaveLength(17);
    for (const id of CRAFT_APP_IDS) {
      expect(CRAFT_APPS[id].id, `${id} must name itself`).toBe(id);
    }
  });

  it('uses only the two suites and a unique display name', () => {
    const names = new Set<string>();
    for (const id of CRAFT_APP_IDS) {
      const def = CRAFT_APPS[id];
      expect(['artcraft', 'craft-tools']).toContain(def.suite);
      expect(def.name.trim()).not.toBe('');
      expect(names.has(def.name), `${def.name} is listed twice`).toBe(false);
      names.add(def.name);
    }
  });

  it('gives every app an executable, an install folder and a domain', () => {
    for (const id of CRAFT_APP_IDS) {
      const def = CRAFT_APPS[id];
      expect(def.cli, `${id} cli`).toMatch(/-cli$/);
      expect(def.binary, `${id} binary`).toMatch(/^[a-z0-9-]+$/);
      // POSIX-separated so one string works on every platform; discovery joins it.
      expect(def.installDir).not.toMatch(/\\/);
      expect(def.domain.trim()).not.toBe('');
    }
  });

  it('does not list the deprecated solvecraft binary', () => {
    // `solvecraft-cli` prints "deprecated … use solidcraft-cli"; a second row would offer a
    // second connection to one app.
    expect(CRAFT_APP_IDS as readonly string[]).not.toContain('solvecraft');
  });

  it('guards ids and looks rows up by id', () => {
    expect(isCraftAppId('photocraft')).toBe(true);
    expect(isCraftAppId('solvecraft')).toBe(false);
    expect(isCraftAppId(42)).toBe(false);
    expect(craftAppDefinition('photocraft')?.name).toBe('PhotoCraft');
    expect(craftAppDefinition('nope')).toBeUndefined();
  });
});

/** A launch config with nothing granted, so each test states only what it is about. */
function launch(overrides: Partial<CraftLaunchConfig> = {}): CraftLaunchConfig {
  return { mode: 'headless', ...overrides };
}

/** Build an argv and fail loudly (rather than returning a reason) when the builder refused. */
function argvFor(appId: string, config: CraftLaunchConfig): string[] {
  const def = craftAppDefinition(appId);
  if (!def) throw new Error(`no such app: ${appId}`);
  const result = craftArgv(def, config);
  if (!result.ok) throw new Error(`${appId} refused: ${result.reason}`);
  return result.argv;
}

describe('craftArgv — one exact argv per app', () => {
  it('PhotoCraft: headless with both roots', () => {
    expect(argvFor('photocraft', launch({ readRoots: ['/studio/out'], writeRoots: ['/studio/out'] }))).toEqual([
      'mcp',
      '--automation-read-root',
      '/studio/out',
      '--automation-write-root',
      '/studio/out',
    ]);
  });

  it('PhotoCraft: bridge with its token file flag', () => {
    expect(argvFor('photocraft', launch({ mode: 'bridge', bridgePort: 50886, bridgeToken: 'tok' }))).toEqual([
      'mcp',
      '--bridge',
      '50886',
      '--control-token-file',
      'tok',
    ]);
  });

  it('FigCraft: spells the bridge --attach', () => {
    expect(argvFor('figcraft', launch({ mode: 'bridge', bridgePort: 1234 }))).toEqual(['mcp', '--attach', '1234']);
  });

  it('SoundCraft: --connect with a bare port, and repeatable roots', () => {
    expect(argvFor('soundcraft', launch({ mode: 'bridge', bridgePort: 1234 }))).toEqual(['mcp', '--connect', '1234']);
    expect(argvFor('soundcraft', launch({ readRoots: ['/a', '/b'] }))).toEqual([
      'mcp',
      '--automation-read-root',
      '/a',
      '--automation-read-root',
      '/b',
    ]);
  });

  it('FilmCraft: an address-shaped bridge and no grant flags', () => {
    expect(argvFor('filmcraft', launch({ mode: 'bridge', bridgePort: 1234 }))).toEqual([
      'mcp',
      '--bridge',
      '127.0.0.1:1234',
    ]);
    // No grants in its contract: a root passed anyway must not become a flag it never printed.
    expect(argvFor('filmcraft', launch({ readRoots: ['/a'] }))).toEqual(['mcp']);
  });

  it('VectorCraft: --headless explicitly, and its default bridge port', () => {
    expect(argvFor('vectorcraft', launch())).toEqual(['mcp', '--headless']);
    expect(argvFor('vectorcraft', launch({ mode: 'bridge' }))).toEqual(['mcp', '--connect', '127.0.0.1:7979']);
  });

  it('DesignCraft: --connect with a bare port', () => {
    expect(argvFor('designcraft', launch({ mode: 'bridge', bridgePort: 1234 }))).toEqual(['mcp', '--connect', '1234']);
  });

  it('EffectCraft: --bridge with a bare port', () => {
    expect(argvFor('effectcraft', launch({ mode: 'bridge', bridgePort: 1234 }))).toEqual(['mcp', '--bridge', '1234']);
  });

  it('LightCraft: --library as its one grant, and its default bridge port', () => {
    expect(argvFor('lightcraft', launch({ workdir: '/pictures' }))).toEqual(['mcp', '--library', '/pictures']);
    expect(argvFor('lightcraft', launch({ mode: 'bridge' }))).toEqual(['mcp', '--connect', '127.0.0.1:7980']);
  });

  it('PdfCraft: headless roots, because it prints no bridge flag', () => {
    expect(argvFor('pdfcraft', launch({ readRoots: ['/docs'] }))).toEqual(['mcp', '--automation-read-root', '/docs']);
  });

  it('DeckCraft: --connect with a bare port', () => {
    expect(argvFor('deckcraft', launch({ mode: 'bridge', bridgePort: 1234 }))).toEqual(['mcp', '--connect', '1234']);
  });

  it('GridCraft: no grant flags at all', () => {
    expect(argvFor('gridcraft', launch())).toEqual(['mcp']);
    expect(argvFor('gridcraft', launch({ mode: 'bridge', bridgePort: 1234 }))).toEqual(['mcp', '--connect', '1234']);
  });

  it('WordCraft: --connect with an address', () => {
    expect(argvFor('wordcraft', launch({ mode: 'bridge', bridgePort: 1234 }))).toEqual([
      'mcp',
      '--connect',
      '127.0.0.1:1234',
    ]);
  });

  it('CADCraft: --connect with an address', () => {
    expect(argvFor('cadcraft', launch({ mode: 'bridge', bridgePort: 1234 }))).toEqual([
      'mcp',
      '--connect',
      '127.0.0.1:1234',
    ]);
  });

  it('TextureCraft: --read-root/--write-root, then --bridge with --token', () => {
    expect(argvFor('texturecraft', launch({ readRoots: ['/in'], writeRoots: ['/out'] }))).toEqual([
      'mcp',
      '--read-root',
      '/in',
      '--write-root',
      '/out',
    ]);
    expect(argvFor('texturecraft', launch({ mode: 'bridge', bridgePort: 1234, bridgeToken: 'tok' }))).toEqual([
      'mcp',
      '--bridge',
      '1234',
      '--token',
      'tok',
    ]);
  });

  it('MaterialCraft: the same vocabulary as TextureCraft', () => {
    expect(argvFor('materialcraft', launch({ readRoots: ['/in'] }))).toEqual(['mcp', '--read-root', '/in']);
    expect(argvFor('materialcraft', launch({ mode: 'bridge', bridgePort: 1234, bridgeToken: 'tok' }))).toEqual([
      'mcp',
      '--bridge',
      '1234',
      '--token',
      'tok',
    ]);
  });

  it('SolidCraft: --headless, repeated --allow-path, and never --allow-any-path', () => {
    expect(argvFor('solidcraft', launch({ paths: ['/a', '/b'] }))).toEqual([
      'mcp',
      '--headless',
      '--allow-path',
      '/a',
      '--allow-path',
      '/b',
    ]);
    expect(argvFor('solidcraft', launch({ mode: 'bridge', bridgePort: 1234, bridgeToken: 'tok' }))).toEqual([
      'mcp',
      '--connect',
      '127.0.0.1:1234',
      '--token',
      'tok',
    ]);
  });

  it('Craft Anything: a working folder, and never --allow-run', () => {
    expect(argvFor('craft-anything', launch({ workdir: '/investigations' }))).toEqual([
      'mcp',
      '--project',
      '/investigations',
    ]);
  });
});

describe('craftArgv — the rules that keep it safe', () => {
  it('refuses a bridge for an app whose CLI has none', () => {
    for (const id of ['pdfcraft', 'craft-anything']) {
      const def = craftAppDefinition(id);
      if (!def) throw new Error(id);
      const result = craftArgv(def, { mode: 'bridge', bridgePort: 1234 });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.reason).toContain('no bridge mode');
    }
  });

  it('refuses a bridge that names neither a port nor a default', () => {
    // PhotoCraft prints no default port, so the caller has to know it.
    const def = craftAppDefinition('photocraft');
    if (!def) throw new Error('photocraft');
    const result = craftArgv(def, { mode: 'bridge', bridgeToken: 'tok' });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain('port');
  });

  it('refuses a bridge that cannot present the token its CLI requires', () => {
    for (const id of ['photocraft', 'texturecraft', 'materialcraft', 'solidcraft']) {
      const def = craftAppDefinition(id);
      if (!def) throw new Error(id);
      const result = craftArgv(def, { mode: 'bridge', bridgePort: 1234 });
      expect(result.ok, id).toBe(false);
      if (!result.ok) expect(result.reason).toContain('control token');
    }
  });

  it('never puts a token on a headless command line', () => {
    // PhotoCraft's help says the token flags require --bridge, and the headless engines take
    // none — so a headless launch must not carry one it was never asked for.
    for (const id of ['photocraft', 'texturecraft', 'solidcraft']) {
      const argv = argvFor(id, { mode: 'headless', bridgeToken: 'leaked' });
      expect(argv, id).not.toContain('leaked');
      expect(argv, id).not.toContain('--token');
      expect(argv, id).not.toContain('--control-token');
      expect(argv, id).not.toContain('--control-token-file');
    }
  });

  it('reports the grants it omits in bridge mode instead of dropping them silently', () => {
    const def = craftAppDefinition('photocraft');
    if (!def) throw new Error('photocraft');
    const result = craftArgv(def, {
      mode: 'bridge',
      bridgePort: 1234,
      bridgeToken: 'tok',
      readRoots: ['/studio/out'],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.argv).not.toContain('--automation-read-root');
    expect(result.omitted).toEqual(['--automation-read-root', '--automation-write-root']);
  });

  it('reports nothing omitted when no grant was asked for', () => {
    const def = craftAppDefinition('photocraft');
    if (!def) throw new Error('photocraft');
    const result = craftArgv(def, { mode: 'bridge', bridgePort: 1234, bridgeToken: 'tok' });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.omitted).toEqual([]);
  });

  it('passes grants through in bridge mode where the CLI accepts them', () => {
    // SolidCraft and TextureCraft print no "conflicts with --connect" note, so their grants travel.
    const solid = { mode: 'bridge' as const, bridgePort: 1234, bridgeToken: 'tok', paths: ['/a'] };
    expect(argvFor('solidcraft', solid)).toContain('--allow-path');
    const texture = { mode: 'bridge' as const, bridgePort: 1234, bridgeToken: 'tok', readRoots: ['/in'] };
    expect(argvFor('texturecraft', texture)).toContain('--read-root');
  });

  it('never emits the escape hatches', () => {
    // `--allow-any-path` (SolidCraft) and `--allow-run` (Craft Anything) each remove the file or
    // execution boundary the grants exist to draw, so no configuration may produce them.
    const forbidden = ['--allow-any-path', '--allow-run', '--launch', '--deep', '--clean-room'];
    for (const id of CRAFT_APP_IDS) {
      const argv = argvFor(id, {
        mode: 'headless',
        readRoots: ['/r'],
        writeRoots: ['/w'],
        paths: ['/p'],
        workdir: '/work',
      });
      for (const flag of forbidden) expect(argv, `${id} must not emit ${flag}`).not.toContain(flag);
    }
  });

  it('rejects a port that is not a port', () => {
    const def = craftAppDefinition('figcraft');
    if (!def) throw new Error('figcraft');
    for (const port of [0, -1, 70000, 12.5]) {
      expect(craftArgv(def, { mode: 'bridge', bridgePort: port }).ok, String(port)).toBe(false);
    }
  });
});

describe('permission fields', () => {
  it('offers read/write roots only where the app takes both', () => {
    expect(craftPermissionFields(CRAFT_APPS.photocraft).map((f) => f.id)).toEqual(['readRoots', 'writeRoots']);
    expect(craftPermissionFields(CRAFT_APPS.texturecraft).map((f) => f.flag)).toEqual(['--read-root', '--write-root']);
  });

  it('offers one path field for SolidCraft, because its grant is one direction', () => {
    expect(craftPermissionFields(CRAFT_APPS.solidcraft).map((f) => f.id)).toEqual(['paths']);
  });

  it('offers a working folder for LightCraft and Craft Anything', () => {
    expect(craftPermissionFields(CRAFT_APPS.lightcraft)[0]?.id).toBe('workdir');
    expect(craftPermissionFields(CRAFT_APPS['craft-anything'])[0]?.flag).toBe('--project');
  });

  it('offers nothing for an app that prints no grant flag, and says why', () => {
    for (const id of ['filmcraft', 'gridcraft', 'cadcraft'] as const) {
      expect(craftPermissionFields(CRAFT_APPS[id]), id).toEqual([]);
      expect(craftGrantSummary(CRAFT_APPS[id]), id).toContain('no file-grant flag');
    }
  });

  it('describes every grant kind in a sentence', () => {
    for (const id of CRAFT_APP_IDS) {
      expect(craftGrantSummary(CRAFT_APPS[id]).trim().length, id).toBeGreaterThan(20);
    }
  });
});

describe('craftRootProblem', () => {
  it('accepts an ordinary folder', () => {
    expect(craftRootProblem('/home/me/studio/out')).toBeUndefined();
    expect(craftRootProblem('C:\\Users\\brand\\Pictures')).toBeUndefined();
  });

  it('refuses a blank value and a non-string', () => {
    expect(craftRootProblem('')).toBe('Enter a folder.');
    expect(craftRootProblem('   ')).toBe('Enter a folder.');
    expect(craftRootProblem(undefined)).toBe('A folder must be text.');
  });

  it('refuses a traversal', () => {
    expect(craftRootProblem('/home/me/../../etc')).toContain('..');
    expect(craftRootProblem('C:\\Users\\..\\Windows')).toContain('..');
  });

  it('refuses a drive root, which would make the grant meaningless', () => {
    expect(craftRootProblem('/')).toContain('drive root');
    expect(craftRootProblem('\\')).toContain('drive root');
    expect(craftRootProblem('C:\\')).toContain('drive root');
    expect(craftRootProblem('D:')).toContain('drive root');
  });

  it('refuses a null character', () => {
    expect(craftRootProblem('/tmp/\0evil')).toContain('null');
  });
});

describe('craftAppConfigProblem', () => {
  const photo = CRAFT_APPS.photocraft;

  it('accepts a config the app can honour', () => {
    expect(
      craftAppConfigProblem(photo, {
        enabled: true,
        mode: 'headless',
        readRoots: ['/out'],
        writeRoots: ['/out'],
        allowedTools: 'read-only',
      }),
    ).toBeUndefined();
  });

  it('accepts a bridge only where the app has one', () => {
    expect(craftAppConfigProblem(photo, { mode: 'bridge' })).toBeUndefined();
    expect(craftAppConfigProblem(CRAFT_APPS.pdfcraft, { mode: 'bridge' })).toContain('no bridge mode');
  });

  it('refuses a grant the app does not take, and says what it does take', () => {
    expect(craftAppConfigProblem(CRAFT_APPS.cadcraft, { writeRoots: ['/w'] })).toContain('takes no write roots');
    expect(craftAppConfigProblem(photo, { paths: ['/p'] })).toContain('takes no allowed paths');
    expect(craftAppConfigProblem(photo, { workdir: '/w' })).toContain('takes no working folder');
  });

  it('treats an empty list as "not set", so one stored shape serves every contract', () => {
    expect(craftAppConfigProblem(photo, { paths: [], workdir: undefined })).toBeUndefined();
    expect(craftAppConfigProblem(CRAFT_APPS.cadcraft, { readRoots: [], writeRoots: [] })).toBeUndefined();
  });

  it('judges the working folder of the apps that have one', () => {
    expect(craftAppConfigProblem(CRAFT_APPS.lightcraft, { workdir: '/pictures' })).toBeUndefined();
    expect(craftAppConfigProblem(CRAFT_APPS['craft-anything'], { workdir: '/' })).toContain('drive root');
  });

  it('refuses more entries than the CLI accepts', () => {
    // PhotoCraft's help shows one occurrence of each root flag; SoundCraft states otherwise.
    expect(craftAppConfigProblem(photo, { readRoots: ['/a', '/b'] })).toContain('a single read root');
    expect(craftAppConfigProblem(CRAFT_APPS.soundcraft, { readRoots: ['/a', '/b'] })).toBeUndefined();
  });

  it('refuses a malformed field, naming it', () => {
    expect(craftAppConfigProblem(photo, { enabled: 'false' })).toContain('enabled');
    expect(craftAppConfigProblem(photo, { mode: 'attached' })).toContain('mode must be');
    expect(craftAppConfigProblem(photo, { allowedTools: 'everything' })).toContain('allowedTools');
    expect(craftAppConfigProblem(photo, { bridgePort: '1234' })).toContain('bridgePort');
    expect(craftAppConfigProblem(photo, { readRoots: '/out' })).toContain('must be a list');
    expect(craftAppConfigProblem(photo, { readRoots: ['/'] })).toContain('drive root');
    expect(craftAppConfigProblem(photo, { cliPath: 42 })).toContain('cliPath');
  });
});

describe('craftToolNeedsApproval', () => {
  it('does not ask about a tool that declares itself read-only', () => {
    expect(craftToolNeedsApproval({ annotations: { readOnlyHint: true } })).toBe(false);
  });

  it('asks about an unannotated tool — silence is not a promise', () => {
    expect(craftToolNeedsApproval({})).toBe(true);
    expect(craftToolNeedsApproval({ annotations: {} })).toBe(true);
    expect(craftToolNeedsApproval({ annotations: { readOnlyHint: false } })).toBe(true);
  });

  it('asks about a destructive tool even if it also claims read-only', () => {
    expect(craftToolNeedsApproval({ annotations: { readOnlyHint: true, destructiveHint: true } })).toBe(true);
  });
});

describe('craftToolName', () => {
  it('namespaces a tool under its app, so doc_new cannot collide', () => {
    expect(craftToolName('photocraft', 'doc_new')).toBe('c_photocraft_doc_new');
    expect(craftToolName('craft-anything', 'web_site_open')).toBe('c_craft_anything_web_site_open');
  });

  it('is unique for a tool name every app shares', () => {
    const names = new Set(CRAFT_APP_IDS.map((id) => craftToolName(id, 'doc_new')));
    expect(names.size).toBe(CRAFT_APP_IDS.length);
  });
});

describe('defaultCraftAppConfig', () => {
  it('starts disabled, headless, with no grants and read-only tools', () => {
    expect(defaultCraftAppConfig('photocraft', '2026-01-01T00:00:00.000Z')).toEqual({
      id: 'photocraft',
      enabled: false,
      mode: 'headless',
      readRoots: [],
      writeRoots: [],
      paths: [],
      allowedTools: 'read-only',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
  });

  it('passes its own validator for every app', () => {
    for (const id of CRAFT_APP_IDS) {
      expect(craftAppConfigProblem(CRAFT_APPS[id], { ...defaultCraftAppConfig(id, 'now') }), id).toBeUndefined();
    }
  });
});
