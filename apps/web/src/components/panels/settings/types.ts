/**
 * Panel-local types for the Settings panel.
 *
 * These live here rather than in the helper modules so the pure helpers stay about
 * behaviour and the shared shapes have one home (see `docs/panel-refactor-pattern.md`,
 * "File layout"). `settingsStore` imports `SettingsCategoryId` from this file, the same
 * way `jobsStore` imports `JobsTab` from the Jobs panel's types.
 */

import type { AppSettings, Model, RuntimeStatus, SystemResources } from '@lofiaistudio/shared';

/**
 * The sections of the panel, in sidebar order.
 *
 * Every one is a real part of the stored record or of what the server reports — the
 * mock's other five sections (studio identity, GPU allocation, privacy switches, agent
 * sandboxing, developer ports) have no field behind them, so they are absent rather than
 * drawn as switches that would write nothing. See `docs/settings.md`.
 */
export type SettingsCategoryId = 'appearance' | 'runtimes' | 'storage' | 'cloud' | 'mobile' | 'about';

/**
 * The editable fields of `AppSettings.runtimes` — **derived from the type**, not a second list.
 *
 * `unslothApiKey` is a credential rather than an endpoint, but it travels with them: the server replaces
 * the whole `runtimes` object on a write, so the panel always sends every key together.
 *
 * Derived on purpose. As a hand-written union this was `'ollama' | 'comfyui' | 'unsloth' | 'unslothApiKey' |
 * 'qwen3Audio'`, and the panel rebuilt `runtimes` from that list — so saving anything from Settings
 * **deleted** a configured `openaiCompatible` endpoint, because the server replaces the object rather than
 * merging into it. A key added to the server can no longer be silently dropped here: this falls out of
 * `AppSettings`, and `RUNTIME_ENDPOINT_FIELDS` is a total `Record` over it.
 */
export type RuntimeEndpointKey = keyof AppSettings['runtimes'];

/** The endpoints as the panel holds them: every key present, possibly blank. */
export type RuntimeEndpoints = Record<RuntimeEndpointKey, string>;

/**
 * The **only** writable state the panel owns.
 *
 * A subset of `AppSettings` by construction: `outputDir` and `cloudProviders` are not
 * here because this panel does not own them, and a full-body write would clobber them
 * (`PUT /api/settings` merges at the top level).
 */
export interface SettingsDraft {
  theme: AppSettings['theme'];
  /** The accent applied while the theme is `system`; null means the built-in accent. */
  customTheme: { accent: string } | null;
  runtimes: RuntimeEndpoints;
  modelsDir: string;
}

/** The four figures at the top of the panel. */
export type SettingsKpiId = 'runtimes' | 'memory' | 'disk' | 'models';

export interface SettingsKpi {
  id: SettingsKpiId;
  label: string;
  /** The figure, or `'—'` when nothing was measured. */
  value: string;
  /** Why the figure covers less than everything, or what it is made of. */
  detail: string;
  /** 0–1 for the progress bar, or `null` when there is no denominator to divide by. */
  ratio: number | null;
  color: string;
}

/** What the inputs of the KPI row and the diagnostics dialog are read from. */
export interface SettingsSources {
  runtimes?: RuntimeStatus[] | undefined;
  resources?: SystemResources | undefined;
  /** Installed models, across every modality. */
  models?: Model[] | undefined;
}

/** What a storage row's value is read from, and how the row renders. */
export type StorageRowSource = 'dataDir' | 'databaseDir' | 'outputsDir' | 'storePath' | 'modelsDir' | 'envVars';

export interface StorageRowDef {
  id: string;
  label: string;
  description: string;
  source: StorageRowSource;
  /** A value the server reported, the one path this panel owns, or a footnote. */
  kind: 'read-only' | 'editable' | 'note';
}

/**
 * One searchable row.
 *
 * The search reads these rather than the rendered markup, so a row that exists can be
 * found, and `keywords` carries the terms a person types that the label does not contain
 * (a port number, "path", "disk").
 */
export interface SettingsRowDef {
  id: string;
  category: SettingsCategoryId;
  label: string;
  description: string;
  keywords?: string;
  /**
   * Which surface the row belongs to.
   *
   * The Mobile access category has two faces: the browser pairs a device, while the packaged
   * shell shows the device it is running on and can unpair it. Untagged rows are available on
   * both. The search is filtered by the same rule, so a row a surface cannot render is not a
   * search hit that leads to nothing.
   */
  availableFor?: 'shell' | 'browser';
}

export type DiagnosticStatus = 'pass' | 'warn' | 'fail';

/**
 * What every section receives.
 *
 * `patch` merges into the draft (the section never holds its own copy of a field), and
 * `visibleRows` is the set of catalogue row ids the current search matched — the one prop the
 * search needs to reach a row inside a section.
 */
export interface SettingsSectionProps {
  draft: SettingsDraft;
  patch: (next: Partial<SettingsDraft>) => void;
  visibleRows: ReadonlySet<string>;
}

/** One line of the diagnostics dialog: a check and what it found. */
export interface DiagnosticRow {
  id: string;
  label: string;
  status: DiagnosticStatus;
  detail: string;
}
