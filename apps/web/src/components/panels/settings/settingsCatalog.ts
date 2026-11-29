import type { RuntimeEndpointKey, SettingsCategoryId, SettingsRowDef, StorageRowDef } from './types';

/**
 * The Settings panel's presentation tables.
 *
 * One table per kind of row, and the **searchable text is derived from the same tables
 * the sections render** — a row added to a section but not to a table would be
 * invisible to the search, so the two cannot drift.
 *
 * Colours are literal hex rather than CSS variables because they are *data* colours (a
 * KPI card's identity) that must read the same in both themes — the `jobCatalog` rule.
 */

export interface SettingsCategoryDef {
  id: SettingsCategoryId;
  label: string;
  /** The one-line summary under the sidebar entry's title. */
  description: string;
}

/**
 * The five sections, in sidebar order.
 *
 * Every one is backed by something real: the stored record (`appearance`, `runtimes`,
 * `storage`), the cloud-provider collection (`cloud`) or the server's own report
 * (`about`). The mock's other sections have no field behind them and are absent.
 */
export const SETTINGS_CATEGORIES: readonly SettingsCategoryDef[] = [
  {
    id: 'appearance',
    label: 'Appearance',
    description: 'How the Studio looks on this machine.',
  },
  {
    id: 'runtimes',
    label: 'Runtime endpoints',
    description: 'Where the local engines are reachable.',
  },
  {
    id: 'storage',
    label: 'Storage locations',
    description: 'Where the Studio keeps its data and weights.',
  },
  {
    id: 'cloud',
    label: 'Cloud providers',
    description: 'Keys for the providers a request can opt into.',
  },
  {
    id: 'mobile',
    label: 'Mobile access',
    description: 'Reach this Studio from a phone on your network.',
  },
  {
    id: 'about',
    label: 'About',
    description: 'Licence, storage backend and encryption.',
  },
];

/** The theme choices, in the order the segmented control shows them. */
export const THEME_OPTIONS: readonly {
  value: 'light' | 'dark' | 'system';
  label: string;
  hint: string;
}[] = [
  { value: 'light', label: 'Light', hint: 'Always light.' },
  { value: 'dark', label: 'Dark', hint: 'Always dark.' },
  { value: 'system', label: 'System', hint: 'Follow this machine’s setting.' },
];

/** One runtime endpoint field, and the row that edits it. */
export interface RuntimeEndpointFieldDef {
  key: RuntimeEndpointKey;
  label: string;
  description: string;
  placeholder: string;
  /** A credential rather than an address: rendered as a password field. */
  secret?: boolean;
}

/**
 * The five `AppSettings.runtimes` fields.
 *
 * The server replaces the whole `runtimes` object on a write, so the panel always sends
 * all five together — including the key, which is why it is listed beside the endpoints
 * rather than hidden in a credentials dialog.
 */
export const RUNTIME_ENDPOINT_FIELDS: readonly RuntimeEndpointFieldDef[] = [
  {
    key: 'ollama',
    label: 'Ollama',
    description: 'Local GGUF model runner for text, image and audio models.',
    placeholder: 'http://localhost:11434',
  },
  {
    key: 'comfyui',
    label: 'ComfyUI',
    description: 'Node-based image, video and 3D workflows.',
    placeholder: 'http://localhost:8188',
  },
  {
    key: 'unsloth',
    label: 'Unsloth',
    description: 'Unsloth Desktop’s OpenAI-compatible local API.',
    placeholder: 'http://localhost:8888',
  },
  {
    key: 'unslothApiKey',
    label: 'Unsloth key',
    description: 'Only needed when the Unsloth app requires one. Blank on keyless installs.',
    placeholder: 'sk-unsloth-… (optional)',
    secret: true,
  },
  {
    key: 'qwen3Audio',
    label: 'Qwen3 Audio',
    description: 'Speech-to-text and text-to-speech service.',
    placeholder: 'http://localhost:8001',
  },
  {
    key: 'openaiCompatible',
    label: 'OpenAI-compatible server',
    description:
      'LM Studio, llama.cpp --server or vLLM. Empty means not configured; one at a time, since the runtime is keyed by type.',
    placeholder: 'http://127.0.0.1:8080',
  },
];

/** The row id for one endpoint field. Shared by the section and the search table. */
export function runtimeRowId(key: RuntimeEndpointKey): string {
  return `runtime-${key}`;
}

/**
 * The storage rows, in order.
 *
 * `kind` decides how the row renders — a value the server reported (read-only), the one
 * path the panel owns (editable), or the environment footnote — so this table is the only
 * place the section's contents are listed.
 */
export const STORAGE_ROWS: readonly StorageRowDef[] = [
  {
    id: 'storage-media',
    label: 'Media root',
    description: 'Models, outputs, uploads and workflows.',
    source: 'dataDir',
    kind: 'read-only',
  },
  {
    id: 'storage-database',
    label: 'Database & encryption key',
    description: 'Kept outside the media root so the store can be backed up without the weights.',
    source: 'databaseDir',
    kind: 'read-only',
  },
  {
    id: 'storage-outputs',
    label: 'Generated media',
    description: 'Where renders, clips and transcripts are written.',
    source: 'outputsDir',
    kind: 'read-only',
  },
  {
    id: 'storage-store',
    label: 'Store file',
    description: 'The database holding every collection.',
    source: 'storePath',
    kind: 'read-only',
  },
  {
    id: 'storage-models',
    label: 'Models directory',
    description:
      'Where downloaded weights live. Downloads follow a new path immediately; the built-in engines read it when they start.',
    source: 'modelsDir',
    kind: 'editable',
  },
  {
    id: 'storage-env',
    label: 'Environment overrides',
    description: 'These come from the server’s environment and need a restart to change.',
    source: 'envVars',
    kind: 'note',
  },
];

/** One About row. `source` decides whether a value is interpolated into the row. */
export interface AboutRowDef {
  id: string;
  label: string;
  description: string;
  source?: 'storePath' | 'github';
}

export const ABOUT_ROWS: readonly AboutRowDef[] = [
  {
    id: 'about-license',
    label: 'Licence',
    description: 'MIT.',
  },
  {
    id: 'about-storage',
    label: 'Storage backend',
    description: 'SQLite, in the platform data directory.',
    source: 'storePath',
  },
  {
    id: 'about-encryption',
    label: 'Encryption at rest',
    description:
      'AES-256-GCM through the key provider. A stored provider key is never returned by the API — only a mask.',
  },
  {
    id: 'about-source',
    label: 'Source',
    description: 'The project repository.',
    source: 'github',
  },
];

/** The cloud section's single row; the grid itself belongs to the Integrations panel. */
export const CLOUD_ROW: SettingsRowDef = {
  id: 'cloud-providers',
  category: 'cloud',
  label: 'Cloud providers',
  description:
    'A provider with a stored key can be chosen per request. Configure opens the same editor the Integrations page uses.',
  keywords: 'api key openai anthropic deepseek openrouter token',
};

/**
 * The Mobile access rows.
 *
 * Rows rather than free-form markup so the panel's search can find them like every other
 * setting — the catalogue is what the search reads, and a section that rendered text outside
 * it would be invisible to "phone", "pair" or "lan".
 */
export const MOBILE_ROWS: readonly SettingsRowDef[] = [
  {
    id: 'mobile-host',
    category: 'mobile',
    label: 'Address on your network',
    description: 'Where a phone on the same network opens this Studio. Needs LAN mode.',
    keywords: 'phone android ios iphone ipad address ip url lan wifi host',
    availableFor: 'browser',
  },
  {
    id: 'mobile-pair',
    category: 'mobile',
    label: 'Pair a device',
    description: 'Mints a personal API token for one device. Shown once; revoke it in Users.',
    keywords: 'pair token credential device qr sign in login mobile',
    availableFor: 'browser',
  },
  {
    id: 'mobile-device',
    category: 'mobile',
    label: 'This device',
    description: 'The Studio, account and pairing this app is using.',
    keywords: 'phone android app connected address account paired device token pairing id',
    availableFor: 'shell',
  },
  {
    id: 'mobile-unpair',
    category: 'mobile',
    label: 'Unpair this device',
    description: "Revokes this app's paired token, or forgets the Studio, and returns to the connect screen.",
    keywords: 'unpair revoke disconnect sign out forget phone device token session',
    availableFor: 'shell',
  },
];

/**
 * Every searchable row, derived from the tables above.
 *
 * A row that is rendered but missing here would be unfindable, which is why this is
 * built from the same arrays the sections map over rather than written out again.
 */
export const SETTINGS_ROWS: readonly SettingsRowDef[] = [
  {
    id: 'theme',
    category: 'appearance',
    label: 'Theme',
    description: 'Light, dark, or follow this machine. Applied immediately, saved with the rest.',
    keywords: 'appearance colour color dark light system mode',
  },
  {
    id: 'custom-theme',
    category: 'appearance',
    label: 'System accent',
    description: 'The accent used while the theme follows this machine.',
    keywords: 'appearance colour color accent system custom theme',
  },
  ...RUNTIME_ENDPOINT_FIELDS.map<SettingsRowDef>((field) => ({
    id: runtimeRowId(field.key),
    category: 'runtimes',
    label: field.label,
    description: field.description,
    keywords: `${field.placeholder} port url endpoint address ${field.secret ? 'secret token credential' : ''}`.trim(),
  })),
  ...STORAGE_ROWS.map<SettingsRowDef>((row) => ({
    id: row.id,
    category: 'storage',
    label: row.label,
    description: row.description,
    keywords: 'path folder directory disk drive weight',
  })),
  CLOUD_ROW,
  ...MOBILE_ROWS,
  ...ABOUT_ROWS.map<SettingsRowDef>((row) => ({
    id: row.id,
    category: 'about',
    label: row.label,
    description: row.description,
    keywords: 'licence license version encryption key vault repository',
  })),
];
