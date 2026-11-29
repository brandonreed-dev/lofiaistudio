import type { AppSettings, RuntimeStatus, StoragePathsInfo } from '@lofiaistudio/shared';
import { DEFAULT_RUNTIME_ENDPOINTS, RUNTIME_LABELS, modelSizeBytes } from '@lofiaistudio/shared';
import { formatBytes } from '@/components/ui/feedback';
import { RUNTIME_ENDPOINT_FIELDS, SETTINGS_CATEGORIES, SETTINGS_ROWS } from './settingsCatalog';
import type {
  DiagnosticRow,
  RuntimeEndpoints,
  SettingsDraft,
  SettingsKpi,
  SettingsRowDef,
  SettingsSources,
} from './types';

/**
 * The Settings panel's pure logic.
 *
 * Everything here is a function of its arguments — no store, no query, no JSX — so the
 * draft/save rules, the search and the figures are unit-tested rather than implied by the
 * markup (see `docs/panel-refactor-pattern.md`, rule 5).
 */

const THEMES: readonly AppSettings['theme'][] = ['light', 'dark', 'system'];
const HEX_COLOUR = /^#[0-9a-f]{6}$/i;

function customThemeFrom(value: unknown): { accent: string } | null {
  if (!isRecord(value) || typeof value.accent !== 'string' || !HEX_COLOUR.test(value.accent)) return null;
  return { accent: value.accent };
}

/** Every endpoint blank, for a record that has never been read. */
const BLANK_ENDPOINTS: RuntimeEndpoints = {
  ollama: '',
  comfyui: '',
  unsloth: '',
  unslothApiKey: '',
  qwen3Audio: '',
  openaiCompatible: '',
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A stored string, or the fallback. Guards a hand-edited store, not just the type. */
function stringOr(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

/**
 * The editable subset of a stored record.
 *
 * Every value falls back rather than being trusted: a `theme` outside the union, a
 * non-string endpoint or an absent `runtimes` object would otherwise render an empty
 * control that silently writes the wrong thing back (`docs/agents.md`'s "a partial row is
 * a valid row"). `modelsDir` is deliberately `''` when unset — the empty string is the
 * server's own "use the default" contract, not a missing value.
 */
export function draftFromSettings(settings?: AppSettings): SettingsDraft {
  const stored = settings?.runtimes;
  const theme = settings?.theme;

  return {
    theme: THEMES.includes(theme as AppSettings['theme']) ? (theme as AppSettings['theme']) : 'dark',
    customTheme: customThemeFrom(settings?.customTheme),
    runtimes: {
      ollama: stringOr(stored?.ollama, DEFAULT_RUNTIME_ENDPOINTS.ollama),
      comfyui: stringOr(stored?.comfyui, DEFAULT_RUNTIME_ENDPOINTS.comfyui),
      unsloth: stringOr(stored?.unsloth, DEFAULT_RUNTIME_ENDPOINTS.unsloth),
      unslothApiKey: stringOr(stored?.unslothApiKey, ''),
      qwen3Audio: stringOr(stored?.qwen3Audio, DEFAULT_RUNTIME_ENDPOINTS.qwen3Audio),
      // No default on purpose: empty means "not configured", and the adapter then makes no network call
      // rather than probing a guessed address (`docs/context/servers.md`).
      openaiCompatible: stringOr(stored?.openaiCompatible, ''),
    },
    modelsDir: stringOr(settings?.modelsDir, ''),
  };
}

/**
 * What "Reset to defaults" produces.
 *
 * The shared constants, so a reset cannot disagree with what the server seeds. `modelsDir`
 * resets to `''` (the server's "go back to the default" value) rather than to a path: the
 * resolved default is the server's to know, and writing a literal would pin a stale one.
 */
export function defaultsDraft(): SettingsDraft {
  return {
    // Dark is the Studio's default (the shell hydrates the stored value on boot).
    theme: 'dark',
    customTheme: null,
    runtimes: {
      ollama: DEFAULT_RUNTIME_ENDPOINTS.ollama,
      comfyui: DEFAULT_RUNTIME_ENDPOINTS.comfyui,
      unsloth: DEFAULT_RUNTIME_ENDPOINTS.unsloth,
      unslothApiKey: '',
      qwen3Audio: DEFAULT_RUNTIME_ENDPOINTS.qwen3Audio,
      openaiCompatible: '',
    },
    modelsDir: '',
  };
}

/**
 * The patch to send for a draft.
 *
 * Two rules, both load-bearing:
 *
 * - **Owned keys only.** `PUT /api/settings` merges at the top level, so sending the whole
 *   record would clobber `outputDir` and the collection-owned cloud rows — the stale-write
 *   hazard `docs/integrations.md` documents for blank secrets. This panel sends `theme`,
 *   `modelsDir` and `runtimes`, and nothing else.
 * - **Changed keys only.** An untouched section is absent, so a save cannot revert a field
 *   somebody else changed while the page was open.
 *
 * `runtimes` is the exception: it is always sent **whole** when any of its five fields
 * changed, because the server replaces the object rather than merging into it — a partial
 * `runtimes` patch would drop the other four.
 *
 * Values are trimmed, and compared trimmed, so a stray trailing space is not a change.
 */
export function settingsPatchFromDraft(draft: SettingsDraft, saved: SettingsDraft): Partial<AppSettings> {
  const patch: Partial<AppSettings> = {};

  if (draft.theme !== saved.theme) patch.theme = draft.theme;

  const draftAccent = draft.customTheme?.accent ?? null;
  const savedAccent = saved.customTheme?.accent ?? null;
  if (draftAccent !== savedAccent) patch.customTheme = draft.customTheme;

  const modelsDir = draft.modelsDir.trim();
  if (modelsDir !== saved.modelsDir.trim()) patch.modelsDir = modelsDir;

  const endpointsChanged = RUNTIME_ENDPOINT_FIELDS.some(
    (field) => draft.runtimes[field.key].trim() !== saved.runtimes[field.key].trim(),
  );
  if (endpointsChanged) {
    const runtimes: RuntimeEndpoints = { ...BLANK_ENDPOINTS };
    for (const field of RUNTIME_ENDPOINT_FIELDS) runtimes[field.key] = draft.runtimes[field.key].trim();
    patch.runtimes = runtimes;
  }

  return patch;
}

/**
 * Is there anything to save?
 *
 * Asked of the *patch*, not the draft, so a field the payload never writes cannot make the
 * page look edited when saving it would change nothing (the `jobDraftDirty` rule).
 */
export function draftDirty(draft: SettingsDraft, saved: SettingsDraft): boolean {
  return Object.keys(settingsPatchFromDraft(draft, saved)).length > 0;
}

/** The outcome of reading an imported config file. */
export type ImportResult = { ok: true; draft: SettingsDraft; applied: string[] } | { ok: false; problem: string };

/**
 * Read a settings JSON blob into a draft.
 *
 * Accepts both shapes a person can have to hand — the **draft** this page exports, and a
 * full `GET /api/settings` record — because the three fields it owns sit at the same paths
 * in each. Keys it does not own (`outputDir`, `cloudProviders`) are ignored rather than
 * refused, so a full record imports cleanly; the dialog says only this page's fields apply.
 *
 * Nothing is saved here. The result is a **draft**, so an import travels the same
 * dirty → Save path as a typed edit and can be discarded — which is the whole reason the
 * import is not a second write path.
 */
export function sanitizeImportedSettings(raw: unknown, base: SettingsDraft): ImportResult {
  if (!isRecord(raw)) return { ok: false, problem: 'The imported JSON must be an object.' };

  const draft: SettingsDraft = { ...base, runtimes: { ...base.runtimes } };
  const applied: string[] = [];

  if ('theme' in raw) {
    if (!THEMES.includes(raw.theme as AppSettings['theme'])) {
      return { ok: false, problem: `theme must be one of: ${THEMES.join(', ')}` };
    }
    draft.theme = raw.theme as AppSettings['theme'];
    applied.push('theme');
  }

  if ('customTheme' in raw) {
    if (raw.customTheme !== null && !isRecord(raw.customTheme)) {
      return { ok: false, problem: 'customTheme must be an object or null.' };
    }
    if (
      isRecord(raw.customTheme) &&
      (typeof raw.customTheme.accent !== 'string' || !HEX_COLOUR.test(raw.customTheme.accent))
    ) {
      return { ok: false, problem: 'customTheme.accent must be a 6-digit hex colour.' };
    }
    draft.customTheme = customThemeFrom(raw.customTheme);
    applied.push('customTheme');
  }

  if ('runtimes' in raw) {
    if (!isRecord(raw.runtimes)) return { ok: false, problem: 'runtimes must be an object.' };
    for (const field of RUNTIME_ENDPOINT_FIELDS) {
      const value = raw.runtimes[field.key];
      if (value === undefined) continue;
      if (typeof value !== 'string') return { ok: false, problem: `runtimes.${field.key} must be a string.` };
      draft.runtimes[field.key] = value;
    }
    applied.push('runtimes');
  }

  if ('modelsDir' in raw) {
    if (typeof raw.modelsDir !== 'string') return { ok: false, problem: 'modelsDir must be a string.' };
    draft.modelsDir = raw.modelsDir;
    applied.push('modelsDir');
  }

  if (applied.length === 0) {
    return {
      ok: false,
      problem: 'Nothing to import — that JSON carries none of this page’s settings (theme, runtimes, modelsDir).',
    };
  }

  return { ok: true, draft, applied };
}

/** Parse and sanitise pasted JSON, reporting a readable reason when it cannot be read. */
export function parseSettingsImport(text: string, base: SettingsDraft): ImportResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    return { ok: false, problem: `That is not valid JSON: ${error instanceof Error ? error.message : 'parse failed'}` };
  }
  return sanitizeImportedSettings(raw, base);
}

/**
 * The rows a search matches.
 *
 * Every whitespace-separated term must appear somewhere in the row's **section name**, label,
 * description or keywords — so "storage path" finds the storage rows (they live in "Storage
 * locations") and "11434" finds the Ollama endpoint. An empty query matches everything, and
 * `keywords` is what makes a term like "port" or "disk" work when the label does not contain
 * it.
 */
export function matchingRowIds(rows: readonly SettingsRowDef[], query: string): Set<string> {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return new Set(rows.map((row) => row.id));

  return new Set(
    rows
      .filter((row) => {
        const section = SETTINGS_CATEGORIES.find((category) => category.id === row.category)?.label ?? '';
        const haystack = `${section} ${row.label} ${row.description} ${row.keywords ?? ''}`.toLowerCase();
        return terms.every((term) => haystack.includes(term));
      })
      .map((row) => row.id),
  );
}

/** The row ids a query matches, over the panel's own catalogue. */
/**
 * The rows a surface can render.
 *
 * The browser and the packaged shell show different faces of Mobile access. Filtering the
 * catalogue at the search boundary means a shell row never becomes a browser search hit (or
 * vice versa) that renders nothing. Untagged rows are available everywhere.
 */
export function rowsForSurface(rows: readonly SettingsRowDef[], shell: boolean): SettingsRowDef[] {
  return rows.filter((row) => !row.availableFor || (row.availableFor === 'shell') === shell);
}

export function visibleSettingsRowIds(query: string, rows: readonly SettingsRowDef[] = SETTINGS_ROWS): Set<string> {
  return matchingRowIds(rows, query);
}

/**
 * The four figures at the top of the panel.
 *
 * Each is a measurement the Studio already makes, and each says what it covers:
 *
 * - **Runtimes** counts offline runtimes in the denominator, so a runtime that stopped
 *   answering cannot hide by being left out (`docs/navigation.md`).
 * - **Host memory** and **data drive** come from the server's own sample. VRAM is *not*
 *   shown: only ComfyUI reports it, and a host figure is not a VRAM figure.
 * - **Models on disk** sums only the sizes the runtimes reported, and says how many that
 *   covered (`docs/models.md`).
 *
 * A read that has not arrived yet is `—` with a caption saying so, never a zero: "0
 * installed" and "not read yet" are different claims.
 */
export function settingsKpis({ runtimes, resources, models }: SettingsSources): SettingsKpi[] {
  const known = runtimes ?? [];
  const connected = known.filter((runtime) => runtime.connected).length;
  const offline = known.length - connected;

  const memory = resources?.memory;
  const cpu = resources?.cpu;
  const disk = resources?.disk;

  const sized = (models ?? []).map(modelSizeBytes).filter((size): size is number => size !== undefined);
  const modelsTotal = sized.reduce((sum, size) => sum + size, 0);

  return [
    {
      id: 'runtimes',
      label: 'Runtimes connected',
      value: runtimes === undefined ? '—' : `${connected} / ${known.length}`,
      detail:
        runtimes === undefined
          ? 'Reading the runtime list…'
          : known.length === 0
            ? 'No runtimes registered'
            : offline === 0
              ? 'All reachable'
              : `${offline} offline`,
      ratio: known.length > 0 ? connected / known.length : null,
      color: '#6d4aff',
    },
    {
      id: 'memory',
      label: 'Host memory',
      value: memory ? `${formatBytes(memory.usedBytes)} / ${formatBytes(memory.totalBytes)}` : '—',
      detail:
        resources === undefined
          ? 'Reading host resources…'
          : memory
            ? `CPU ${cpu?.usagePercent === undefined ? 'share not reported' : `${cpu.usagePercent.toFixed(0)}%`} · ${formatBytes(memory.freeBytes)} free`
            : 'Not reported by this platform',
      ratio: memory && memory.totalBytes > 0 ? memory.usedBytes / memory.totalBytes : null,
      color: '#0ea5e9',
    },
    {
      id: 'disk',
      label: 'Data drive',
      value: disk ? `${formatBytes(disk.usedBytes)} / ${formatBytes(disk.totalBytes)}` : '—',
      detail:
        resources === undefined
          ? 'Reading host resources…'
          : disk
            ? `${formatBytes(disk.freeBytes)} free on ${disk.path}`
            : 'Not reported by this platform',
      ratio: disk && disk.totalBytes > 0 ? disk.usedBytes / disk.totalBytes : null,
      color: '#e08a1e',
    },
    {
      id: 'models',
      label: 'Models on disk',
      value: models === undefined ? '—' : sized.length > 0 ? formatBytes(modelsTotal) : `${models.length} installed`,
      detail:
        models === undefined
          ? 'Reading the model list…'
          : sized.length > 0
            ? `${sized.length} of ${models.length} reported a size`
            : models.length === 0
              ? 'No models installed'
              : 'No sizes reported',
      // There is no denominator to divide by: a share of what is unknown is not a figure.
      ratio: null,
      color: '#12a36b',
    },
  ];
}

/** One runtime's own report, as the diagnostics dialog shows it. */
function runtimeDetail(runtime: RuntimeStatus): string {
  const parts = [runtime.endpoint];
  if (runtime.version) parts.push(`v${runtime.version}`);
  parts.push(`${runtime.models.length} model${runtime.models.length === 1 ? '' : 's'}`);
  return parts.join(' · ');
}

/**
 * The diagnostics dialog's rows.
 *
 * Each reports what was **measured** and nothing more: the last runtime probe, the paths
 * the server resolved, and the host sample. The endpoint checks read the *draft*, because
 * what is worth knowing before saving is whether the values in the form point anywhere —
 * so a blank endpoint is a warning rather than a failure, since an install with no Unsloth
 * is a perfectly normal install.
 */
export function settingsDiagnostics(
  { runtimes, resources }: SettingsSources,
  draft: SettingsDraft,
  storagePaths?: StoragePathsInfo,
): DiagnosticRow[] {
  const rows: DiagnosticRow[] = [];

  if (runtimes === undefined) {
    rows.push({ id: 'runtimes', label: 'Runtimes', status: 'warn', detail: 'Reading the runtime list…' });
  } else if (runtimes.length === 0) {
    rows.push({ id: 'runtimes', label: 'Runtimes', status: 'warn', detail: 'No runtime status reported yet.' });
  } else {
    for (const runtime of runtimes) {
      rows.push({
        id: `runtime-${runtime.type}`,
        label: RUNTIME_LABELS[runtime.type] ?? runtime.type,
        status: runtime.connected ? 'pass' : 'fail',
        detail: runtime.connected ? runtimeDetail(runtime) : `${runtime.endpoint} — no response`,
      });
    }
  }

  rows.push(
    storagePaths
      ? {
          id: 'storage-roots',
          label: 'Storage roots',
          status: 'pass',
          detail: `${storagePaths.dataDir} · ${
            storagePaths.overridden ? 'pinned by the environment' : 'default location'
          }`,
        }
      : {
          id: 'storage-roots',
          label: 'Storage roots',
          status: 'warn',
          detail: 'Reading the resolved paths…',
        },
  );

  const modelsDirSet = draft.modelsDir.trim().length > 0;
  rows.push({
    id: 'models-dir',
    label: 'Models directory',
    status: modelsDirSet ? 'warn' : 'pass',
    detail: `${storagePaths?.modelsDir ?? 'not reported'} · ${
      modelsDirSet ? 'moved from the default by this page' : 'using the default'
    }`,
  });

  const blankEndpoints = RUNTIME_ENDPOINT_FIELDS.filter((field) => draft.runtimes[field.key].trim() === '');
  rows.push({
    id: 'settings-record',
    label: 'Settings record',
    status: blankEndpoints.length > 0 ? 'warn' : 'pass',
    detail: `theme: ${draft.theme} · ${blankEndpoints.length} of ${RUNTIME_ENDPOINT_FIELDS.length} endpoints blank${
      blankEndpoints.length > 0 ? ` (${blankEndpoints.map((field) => field.label).join(', ')})` : ''
    }`,
  });

  rows.push(
    resources
      ? {
          id: 'host',
          label: 'Host resources',
          status: resources.disk ? 'pass' : 'warn',
          detail: `RAM ${formatBytes(resources.memory.usedBytes)} of ${formatBytes(resources.memory.totalBytes)} · ${
            resources.cpu.usagePercent === undefined
              ? 'CPU share not reported'
              : `CPU ${resources.cpu.usagePercent.toFixed(0)}%`
          } · ${resources.disk ? `${formatBytes(resources.disk.freeBytes)} free` : 'disk space not reported'}`,
        }
      : {
          id: 'host',
          label: 'Host resources',
          status: 'warn',
          detail: 'Reading host resources…',
        },
  );

  return rows;
}
