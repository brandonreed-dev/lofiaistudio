import { describe, expect, it } from 'vitest';
import { DEFAULT_RUNTIME_ENDPOINTS } from '@lofiaistudio/shared';
import type { AppSettings, Model, RuntimeStatus, StoragePathsInfo, SystemResources } from '@lofiaistudio/shared';
import {
  defaultsDraft,
  draftDirty,
  draftFromSettings,
  matchingRowIds,
  parseSettingsImport,
  sanitizeImportedSettings,
  settingsDiagnostics,
  settingsKpis,
  settingsPatchFromDraft,
  visibleSettingsRowIds,
} from './settingsHelpers';
import { RUNTIME_ENDPOINT_FIELDS, SETTINGS_ROWS } from './settingsCatalog';
import type { SettingsDraft } from './types';

/**
 * The Settings panel's pure logic.
 *
 * The write rules are the reason this file exists: `PUT /api/settings` **merges**, so a
 * patch that names the wrong keys silently clobbers somebody else's field, and a patch that
 * names an unchanged key makes a save look like it did something. Both are pinned here
 * rather than left to the panel test to imply.
 */

const STORED: AppSettings = {
  runtimes: {
    ollama: 'http://ollama.local:11434',
    comfyui: 'http://localhost:8188',
    unsloth: 'http://localhost:8888',
    unslothApiKey: 'sk-unsloth-secret',
    qwen3Audio: 'http://localhost:8001',
  },
  outputDir: 'C:/Users/brand/.lofiaistudio/outputs',
  modelsDir: 'D:/lofi-models',
  theme: 'dark',
  cloudProviders: [],
};

function runtime(overrides: Partial<RuntimeStatus> = {}): RuntimeStatus {
  return {
    type: 'ollama',
    connected: true,
    endpoint: 'http://localhost:11434',
    models: [],
    ...overrides,
  };
}

function model(overrides: Partial<Model> = {}): Model {
  return {
    id: 'gemma3:4b',
    name: 'gemma3:4b',
    modality: 'text',
    status: 'unloaded',
    runtime: 'ollama',
    ...overrides,
  };
}

const RESOURCES: SystemResources = {
  memory: { totalBytes: 32 * 1024 ** 3, freeBytes: 10 * 1024 ** 3, usedBytes: 22 * 1024 ** 3 },
  cpu: { cores: 16, usagePercent: 34 },
  disk: {
    path: 'C:/Users/brand/.lofiaistudio/outputs',
    totalBytes: 1000 * 1024 ** 3,
    freeBytes: 400 * 1024 ** 3,
    usedBytes: 600 * 1024 ** 3,
  },
  sampledAt: '2026-10-23T10:00:00.000Z',
};

const PATHS: StoragePathsInfo = {
  dataDir: 'C:/Users/brand/.lofiaistudio',
  databaseDir: 'C:/Users/brand/AppData/lofiaistudio',
  defaultDataDir: 'C:/Users/brand/.lofiaistudio',
  defaultDatabaseDir: 'C:/Users/brand/AppData/lofiaistudio',
  storePath: 'C:/Users/brand/AppData/lofiaistudio/lofiaistudio.db',
  encryptionKeyPath: 'C:/Users/brand/AppData/lofiaistudio/key',
  outputsDir: 'C:/Users/brand/.lofiaistudio/outputs',
  modelsDir: 'C:/Users/brand/.lofiaistudio/models',
  defaultModelsDir: 'C:/Users/brand/.lofiaistudio/models',
  overridden: false,
  envVars: {
    data: 'LOFIAISTUDIO_DATA_DIR',
    database: 'LOFIAISTUDIO_DB_DIR',
    master: 'LOFIAISTUDIO_CONFIG_DIR',
  },
};

describe('draftFromSettings', () => {
  it('reads a stored record', () => {
    const draft = draftFromSettings(STORED);

    expect(draft.theme).toBe('dark');
    expect(draft.modelsDir).toBe('D:/lofi-models');
    expect(draft.runtimes.ollama).toBe('http://ollama.local:11434');
    expect(draft.runtimes.unslothApiKey).toBe('sk-unsloth-secret');
  });

  it('reads a custom System accent, and ignores a malformed one', () => {
    expect(draftFromSettings({ ...STORED, customTheme: { accent: '#abcdef' } }).customTheme).toEqual({
      accent: '#abcdef',
    });
    expect(draftFromSettings({ ...STORED, customTheme: { accent: 'purple' } as never }).customTheme).toBeNull();
  });

  it('falls back to the shared defaults when nothing has been stored', () => {
    const draft = draftFromSettings(undefined);

    expect(draft.theme).toBe('dark');
    expect(draft.customTheme).toBeNull();
    expect(draft.modelsDir).toBe('');
    expect(draft.runtimes.ollama).toBe(DEFAULT_RUNTIME_ENDPOINTS.ollama);
    expect(draft.runtimes.comfyui).toBe(DEFAULT_RUNTIME_ENDPOINTS.comfyui);
    expect(draft.runtimes.qwen3Audio).toBe(DEFAULT_RUNTIME_ENDPOINTS.qwen3Audio);
    // A blank key is the default, not a missing value.
    expect(draft.runtimes.unslothApiKey).toBe('');
  });

  it('ignores a value the union does not know rather than rendering it', () => {
    // A hand-edited store, or a record written before the validator existed.
    const draft = draftFromSettings({ ...STORED, theme: 'purple' as never });

    expect(draft.theme).toBe('dark');
  });

  it('treats a non-string endpoint as unset', () => {
    const draft = draftFromSettings({ ...STORED, runtimes: { ollama: 5 as never } });

    expect(draft.runtimes.ollama).toBe(DEFAULT_RUNTIME_ENDPOINTS.ollama);
  });
});

describe('defaultsDraft', () => {
  it('is the shared constants, and clears the models directory', () => {
    const draft = defaultsDraft();

    expect(draft.theme).toBe('dark');
    expect(draft.customTheme).toBeNull();
    expect(draft.runtimes.ollama).toBe(DEFAULT_RUNTIME_ENDPOINTS.ollama);
    // `''` is the server's own "go back to the default" contract; writing a literal path
    // would pin a stale one.
    expect(draft.modelsDir).toBe('');
  });
});

describe('settingsPatchFromDraft', () => {
  const saved = draftFromSettings(STORED);

  it('sends nothing when nothing changed', () => {
    expect(settingsPatchFromDraft(saved, saved)).toEqual({});
  });

  it('sends only the fields this panel owns', () => {
    const patch = settingsPatchFromDraft({ ...saved, theme: 'light' }, saved);

    // The whole point: a full-body write would clobber outputDir and the cloud rows.
    expect(patch).toEqual({ theme: 'light' });
    expect('outputDir' in patch).toBe(false);
    expect('cloudProviders' in patch).toBe(false);
  });

  it('sends a changed custom System accent, and a null to clear it', () => {
    expect(settingsPatchFromDraft({ ...saved, customTheme: { accent: '#abcdef' } }, saved)).toEqual({
      customTheme: { accent: '#abcdef' },
    });
    expect(
      settingsPatchFromDraft({ ...saved, customTheme: null }, { ...saved, customTheme: { accent: '#abcdef' } }),
    ).toEqual({ customTheme: null });
  });

  it('sends the endpoints whole, because the server replaces the object', () => {
    const draft: SettingsDraft = {
      ...saved,
      runtimes: { ...saved.runtimes, comfyui: 'http://192.168.1.5:8188' },
    };

    const patch = settingsPatchFromDraft(draft, saved);

    expect(patch.runtimes).toEqual({
      ollama: saved.runtimes.ollama,
      comfyui: 'http://192.168.1.5:8188',
      unsloth: saved.runtimes.unsloth,
      unslothApiKey: saved.runtimes.unslothApiKey,
      qwen3Audio: saved.runtimes.qwen3Audio,
      // Carried through untouched: the server *replaces* `runtimes`, so a key this page forgot would be
      // deleted by saving a theme. That is exactly what happened to a configured OpenAI-compatible
      // endpoint before the key list was derived from `AppSettings`.
      openaiCompatible: saved.runtimes.openaiCompatible,
    });
  });

  it('preserves an endpoint this page never edited', () => {
    const configured: SettingsDraft = {
      ...draftFromSettings({
        theme: 'system',
        runtimes: { openaiCompatible: 'http://127.0.0.1:8080' },
        modelsDir: '',
        outputDir: '',
      }),
    };

    const patch = settingsPatchFromDraft({ ...configured, theme: 'dark' }, configured);

    // A theme-only save must not touch the endpoint at all…
    expect(patch.runtimes).toBeUndefined();
  });

  it('describes every runtime key the record can hold, so a save cannot drop one', () => {
    // Derived from the draft, so a key added to `AppSettings.runtimes` fails here until the panel can
    // render it — the failure that silently cleared `openaiCompatible`.
    const keys = Object.keys(draftFromSettings(undefined).runtimes).sort();

    expect(RUNTIME_ENDPOINT_FIELDS.map((field) => field.key).sort()).toEqual(keys);
  });

  it('trims the values it writes', () => {
    const patch = settingsPatchFromDraft({ ...saved, modelsDir: '  D:/weights  ' }, saved);

    expect(patch.modelsDir).toBe('D:/weights');
  });

  it('clears the models directory as an empty string, not by omitting it', () => {
    const patch = settingsPatchFromDraft({ ...saved, modelsDir: '' }, saved);

    expect(patch.modelsDir).toBe('');
  });

  it('treats a whitespace-only edit as no change at all', () => {
    const draft: SettingsDraft = {
      ...saved,
      modelsDir: `${saved.modelsDir}  `,
      runtimes: { ...saved.runtimes, ollama: `  ${saved.runtimes.ollama} ` },
    };

    expect(settingsPatchFromDraft(draft, saved)).toEqual({});
  });
});

describe('draftDirty', () => {
  const saved = draftFromSettings(STORED);

  it('is false for an unchanged draft', () => {
    expect(draftDirty(saved, saved)).toBe(false);
  });

  it('is true once a field the patch writes changes', () => {
    expect(draftDirty({ ...saved, theme: 'light' }, saved)).toBe(true);
  });
});

describe('sanitizeImportedSettings', () => {
  const base = draftFromSettings(STORED);

  it('reads the draft this page exports', () => {
    const result = sanitizeImportedSettings(
      { theme: 'light', modelsDir: 'E:/weights', runtimes: { ollama: 'http://box:11434' } },
      base,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.draft.theme).toBe('light');
    expect(result.draft.modelsDir).toBe('E:/weights');
    expect(result.draft.runtimes.ollama).toBe('http://box:11434');
    // Fields the file did not mention keep what was already in the form.
    expect(result.draft.runtimes.comfyui).toBe(base.runtimes.comfyui);
    expect(result.applied).toEqual(['theme', 'runtimes', 'modelsDir']);
  });

  it('reads a full settings record, ignoring the keys this page does not own', () => {
    const result = sanitizeImportedSettings(STORED, base);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.draft.theme).toBe('dark');
    expect(result.draft.modelsDir).toBe('D:/lofi-models');
    // `outputDir` / `cloudProviders` are not this panel's to write.
    expect('outputDir' in result.draft).toBe(false);
  });

  it('imports a valid custom System accent and rejects a malformed one', () => {
    const imported = sanitizeImportedSettings({ customTheme: { accent: '#123456' } }, base);
    expect(imported).toMatchObject({ ok: true, draft: { customTheme: { accent: '#123456' } } });
    expect(sanitizeImportedSettings({ customTheme: { accent: 'purple' } }, base)).toMatchObject({
      ok: false,
      problem: expect.stringMatching(/customTheme\.accent/),
    });
  });

  it('refuses a theme outside the union', () => {
    const result = sanitizeImportedSettings({ theme: 'purple' }, base);

    expect(result).toEqual({ ok: false, problem: 'theme must be one of: light, dark, system' });
  });

  it('refuses a non-string endpoint', () => {
    const result = sanitizeImportedSettings({ runtimes: { ollama: 5 } }, base);

    expect(result).toEqual({ ok: false, problem: 'runtimes.ollama must be a string.' });
  });

  it('refuses a blob that carries none of this page’s settings', () => {
    const result = sanitizeImportedSettings({ somethingElse: true }, base);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.problem).toMatch(/Nothing to import/);
  });

  it('refuses JSON that is not an object', () => {
    expect(sanitizeImportedSettings([1, 2], base).ok).toBe(false);
  });
});

describe('parseSettingsImport', () => {
  const base = draftFromSettings(STORED);

  it('reports the parse error instead of silently doing nothing', () => {
    const result = parseSettingsImport('{ not json', base);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.problem).toMatch(/not valid JSON/);
  });

  it('reads pasted JSON', () => {
    const result = parseSettingsImport('{"theme":"light"}', base);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.draft.theme).toBe('light');
  });
});

describe('matchingRowIds', () => {
  it('matches everything for an empty query', () => {
    expect(matchingRowIds(SETTINGS_ROWS, '').size).toBe(SETTINGS_ROWS.length);
    expect(matchingRowIds(SETTINGS_ROWS, '   ').size).toBe(SETTINGS_ROWS.length);
  });

  it('matches a label', () => {
    const ids = matchingRowIds(SETTINGS_ROWS, 'theme');

    expect(ids.has('theme')).toBe(true);
    expect(ids.has('storage-models')).toBe(false);
  });

  it('matches a keyword the label does not contain', () => {
    // "port" is not in "Ollama" — the keywords are what make the mock's example searches work.
    expect(matchingRowIds(SETTINGS_ROWS, 'port').has('runtime-ollama')).toBe(true);
    expect(matchingRowIds(SETTINGS_ROWS, 'disk').has('storage-models')).toBe(true);
  });

  it('matches a port number from the placeholder', () => {
    expect(matchingRowIds(SETTINGS_ROWS, '11434').has('runtime-ollama')).toBe(true);
  });

  it('requires every term, so a two-word query narrows', () => {
    const ids = matchingRowIds(SETTINGS_ROWS, 'storage path');

    expect(ids.has('storage-models')).toBe(true);
    expect(ids.has('theme')).toBe(false);
  });

  it('matches nothing for a term no row carries', () => {
    expect(matchingRowIds(SETTINGS_ROWS, 'vram').size).toBe(0);
  });

  it('matches a section name, so "storage" finds the storage rows', () => {
    const ids = matchingRowIds(SETTINGS_ROWS, 'appearance');

    expect(ids.has('theme')).toBe(true);
    expect(ids.has('cloud-providers')).toBe(false);
  });

  it('is exposed over the panel’s own catalogue', () => {
    expect(visibleSettingsRowIds('').size).toBe(SETTINGS_ROWS.length);
  });
});

describe('settingsKpis', () => {
  it('says a read has not arrived instead of claiming a zero', () => {
    const kpis = settingsKpis({});

    for (const kpi of kpis) {
      expect(kpi.value).toBe('—');
      expect(kpi.ratio).toBeNull();
    }
    expect(kpis[0]?.detail).toBe('Reading the runtime list…');
    expect(kpis[3]?.detail).toBe('Reading the model list…');
  });

  it('counts offline runtimes in the denominator', () => {
    const kpis = settingsKpis({
      runtimes: [runtime(), runtime({ type: 'comfyui', connected: false })],
    });

    expect(kpis[0]?.value).toBe('1 / 2');
    expect(kpis[0]?.detail).toBe('1 offline');
    expect(kpis[0]?.ratio).toBe(0.5);
  });

  it('says so when nothing is registered', () => {
    expect(settingsKpis({ runtimes: [] })[0]?.detail).toBe('No runtimes registered');
  });

  it('reports the host sample, and leaves VRAM out of it', () => {
    const kpis = settingsKpis({ resources: RESOURCES });

    expect(kpis[1]?.value).toBe('22.0 GB / 32.0 GB');
    expect(kpis[1]?.detail).toMatch(/CPU 34%/);
    expect(kpis[2]?.value).toBe('600 GB / 1000 GB');
    expect(kpis[2]?.detail).toMatch(/400 GB free/);
  });

  it('reports a missing disk reading as missing, not as zero', () => {
    const { disk: _disk, ...withoutDisk } = RESOURCES;
    const kpis = settingsKpis({ resources: { ...withoutDisk } });

    expect(kpis[2]?.value).toBe('—');
    expect(kpis[2]?.detail).toBe('Not reported by this platform');
  });

  it('covers the models it could size', () => {
    const kpis = settingsKpis({
      models: [model({ metadata: { fileSize: 2 * 1024 ** 3 } }), model({ metadata: { size: 1024 ** 3 } }), model()],
    });

    expect(kpis[3]?.value).toBe('3.0 GB');
    expect(kpis[3]?.detail).toBe('2 of 3 reported a size');
  });

  it('distinguishes an empty model list from an unsized one', () => {
    expect(settingsKpis({ models: [] })[3]?.detail).toBe('No models installed');
    expect(settingsKpis({ models: [model()] })[3]?.detail).toBe('No sizes reported');
    expect(settingsKpis({ models: [model()] })[3]?.value).toBe('1 installed');
  });
});

describe('settingsDiagnostics', () => {
  const draft = draftFromSettings(STORED);

  it('reports one row per runtime, with its own endpoint', () => {
    const rows = settingsDiagnostics(
      { runtimes: [runtime({ version: '0.3.0', models: [] }), runtime({ type: 'comfyui', connected: false })] },
      draft,
      PATHS,
    );

    expect(rows.find((row) => row.id === 'runtime-ollama')?.status).toBe('pass');
    expect(rows.find((row) => row.id === 'runtime-ollama')?.detail).toBe('http://localhost:11434 · v0.3.0 · 0 models');
    expect(rows.find((row) => row.id === 'runtime-comfyui')?.status).toBe('fail');
    expect(rows.find((row) => row.id === 'runtime-comfyui')?.detail).toMatch(/no response/);
  });

  it('warns about a blank endpoint without calling it a failure', () => {
    const rows = settingsDiagnostics({}, { ...draft, runtimes: { ...draft.runtimes, unsloth: '' } }, PATHS);

    const record = rows.find((row) => row.id === 'settings-record');
    expect(record?.status).toBe('warn');
    expect(record?.detail).toMatch(/2 of 6 endpoints blank \(Unsloth, OpenAI-compatible server\)/);
  });

  it('flags a moved models directory', () => {
    const moved = settingsDiagnostics({}, draft, PATHS).find((row) => row.id === 'models-dir');
    const fallback = settingsDiagnostics({}, { ...draft, modelsDir: '' }, PATHS).find((row) => row.id === 'models-dir');

    expect(moved?.status).toBe('warn');
    expect(moved?.detail).toMatch(/moved from the default/);
    expect(fallback?.status).toBe('pass');
    expect(fallback?.detail).toContain(PATHS.modelsDir);
  });

  it('says what it is still reading rather than reporting a pass', () => {
    const rows = settingsDiagnostics({}, draft);

    expect(rows.find((row) => row.id === 'storage-roots')?.status).toBe('warn');
    expect(rows.find((row) => row.id === 'host')?.status).toBe('warn');
    expect(rows.find((row) => row.id === 'models-dir')?.detail).toMatch(/not reported/);
  });
});
