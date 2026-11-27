/**
 * The Integrations panel's catalogue: what each kind of row *is*, what it can
 * honestly do, and how it is coloured.
 *
 * One table per concern, all pure — the same shape as the Models panel's load
 * semantics and the Tasks board's `taskCatalog`. The capability table is the
 * important one: it is what stops the panel rendering a switch for a source that
 * has no stored flag, or a "Test" for a source with no endpoint to test.
 */

import type { CloudProvider } from '@lofiaistudio/shared';
import type {
  IntegrationCategory,
  IntegrationCapabilities,
  IntegrationEditorTab,
  IntegrationKind,
  IntegrationRow,
  IntegrationSort,
  IntegrationStatus,
} from './types';

/** How a kind's icon is named here; the badge component maps it to a Lucide icon. */
export type IntegrationIcon = 'cloud' | 'cpu' | 'mail' | 'calendar' | 'send' | 'megaphone' | 'plug' | 'craft';

export interface IntegrationKindMeta {
  /** The row's subtitle, e.g. `Cloud AI provider`. */
  label: string;
  /** The category pill's label. */
  categoryLabel: string;
  icon: IntegrationIcon;
  /** Fallback swatch, used where a source has no brand colour of its own. */
  colour: string;
}

export const KIND_META: Record<IntegrationKind, IntegrationKindMeta> = {
  cloud: { label: 'Cloud AI provider', categoryLabel: 'Cloud AI Providers', icon: 'cloud', colour: '#10a37f' },
  runtime: { label: 'Local runtime', categoryLabel: 'Local Engines & Models', icon: 'cpu', colour: '#6d4aff' },
  account: { label: 'Email account', categoryLabel: 'Inbox & Email', icon: 'mail', colour: '#ea4335' },
  calendar: { label: 'Calendar', categoryLabel: 'Calendars', icon: 'calendar', colour: '#4285f4' },
  channel: { label: 'Chat relay', categoryLabel: 'Chat & Relays', icon: 'send', colour: '#229ed9' },
  social: { label: 'Social account', categoryLabel: 'Social Accounts', icon: 'megaphone', colour: '#8c6cff' },
  'third-party': { label: 'Integration', categoryLabel: 'Third-party Integrations', icon: 'plug', colour: '#5e6ad2' },
  // The Craft suite is a family of desktop apps driven over MCP, so it gets its own colour rather
  // than the generic plug's: a user looking for PhotoCraft is looking for a *creative tool*.
  craft: { label: 'Craft app', categoryLabel: 'Craft Suite (ArtCraft)', icon: 'craft', colour: '#f97316' },
};

/**
 * Brand colours for every cloud provider the Studio ships a catalogue for.
 *
 * Deliberately this panel's own table rather than a shared one: `CLOUD_PROVIDERS`
 * carries identity and modalities (server code reads it), and colour is a display
 * concern that only exists here.
 */
export const CLOUD_PROVIDER_COLOURS: Record<CloudProvider, string> = {
  openai: '#10a37f',
  anthropic: '#d97757',
  deepseek: '#0066ff',
  'stability-ai': '#a855f7',
  elevenlabs: '#f59e0b',
  // Retired from `CLOUD_PROVIDERS`; the union keeps their ids so an old stored row still
  // type-checks, and this table keeps a colour for it.
  replicate: '#111827',
  'fal-ai': '#ec4899',
  'together-ai': '#2563eb',
  openrouter: '#6366f1',
  opencode: '#0ea5e9',
  'opencode-go': '#0284c7',
  cline: '#9d4edd',
};

/** Status → label and tone, shared by the grid card, the list row and the menu. */
export const STATUS_META: Record<IntegrationStatus, { label: string; tone: 'ok' | 'wr' | 'er' | 'plain' }> = {
  connected: { label: 'Connected', tone: 'ok' },
  attention: { label: 'Needs attention', tone: 'er' },
  disabled: { label: 'Disabled', tone: 'plain' },
  unconfigured: { label: 'Not configured', tone: 'wr' },
};

/**
 * What each kind can do — the panel's central honesty rule.
 *
 * | kind | primary | editable | tabs | toggle | remove |
 * | --- | --- | --- | --- | --- | --- |
 * | cloud | validate (only with a stored key) | yes | credentials | no | yes |
 * | runtime | reconnect | no (inspector) | credentials | no | no |
 * | account | sync | yes | credentials, sync | no | no |
 * | calendar | sync (account calendars only) | no (inspector) | credentials | no | no |
 * | channel | test | yes | credentials, sync | yes | yes |
 * | social | sync | no (inspector) | credentials | yes | no |
 * | third-party | — | yes | credentials, sync | yes | yes |
 *
 * A row with no stored flag gets no switch, and a row with no writable field gets
 * a read-only lightbox whose footer says why — rather than a form that would
 * write nothing.
 *
 * **Social is an inspector with two live controls.** Its sync and its switch are real
 * (`POST /api/social/accounts/:id/sync`, `PUT …/:id`), but its *form* is not: which
 * fields a social account has depends on the platform, and the Socials panel already
 * owns that editor. A generic credentials form here would be a second, worse one — and
 * removal is deliberately left out for the same reason, since disconnecting asks a
 * question this directory cannot.
 */
export const KIND_CAPABILITIES: Record<IntegrationKind, IntegrationCapabilities> = {
  // Cloud has a stored on/off flag now (`CloudProviderConfig.enabled`), so the base capability
  // says a switch exists; `cloudRows` narrows it to "only once a key is stored".
  cloud: { primary: 'validate', editable: true, tabs: ['credentials'], remove: true, toggle: true },
  runtime: { primary: 'reconnect', editable: false, tabs: ['credentials'], remove: false, toggle: false },
  account: { primary: 'sync', editable: true, tabs: ['credentials', 'sync'], remove: false, toggle: false },
  calendar: { primary: 'sync', editable: false, tabs: ['credentials'], remove: false, toggle: false },
  channel: { primary: 'test', editable: true, tabs: ['credentials', 'sync'], remove: true, toggle: true },
  social: { primary: 'sync', editable: false, tabs: ['credentials'], remove: false, toggle: true },
  'third-party': { editable: true, tabs: ['credentials', 'sync'], remove: true, toggle: true },
  /**
   * A Craft app: connect (there is a process to start), edit (the grants and the CLI path are
   * stored settings), and a `tools` tab that is not a form at all — it runs calls.
   *
   * `remove` stays false on purpose: there is no stored credential to delete, and "disconnect" is
   * its own action rather than a destructive one. The switch writes `enabled`, which is what the
   * agent's tool list and the registry both read.
   */
  craft: { primary: 'connect', editable: true, tabs: ['credentials', 'tools'], remove: false, toggle: true },
};

/** The tab strip's labels. */
export const EDITOR_TAB_LABELS: Record<IntegrationEditorTab, string> = {
  credentials: 'Credentials & Endpoints',
  sync: 'Sync Settings & Relay Rules',
  tools: 'Tools & Folder Grants',
};

/** The category pills, in the order the panel renders them. */
export const CATEGORY_PILLS: { id: IntegrationCategory; label: string; icon: IntegrationIcon }[] = [
  { id: 'all', label: 'All Integrations', icon: 'plug' },
  { id: 'cloud', label: KIND_META.cloud.categoryLabel, icon: 'cloud' },
  { id: 'runtime', label: KIND_META.runtime.categoryLabel, icon: 'cpu' },
  { id: 'account', label: KIND_META.account.categoryLabel, icon: 'mail' },
  { id: 'calendar', label: KIND_META.calendar.categoryLabel, icon: 'calendar' },
  { id: 'channel', label: KIND_META.channel.categoryLabel, icon: 'send' },
  { id: 'social', label: KIND_META.social.categoryLabel, icon: 'megaphone' },
  { id: 'third-party', label: KIND_META['third-party'].categoryLabel, icon: 'plug' },
  { id: 'craft', label: KIND_META.craft.categoryLabel, icon: 'craft' },
];

/** The sort select's options. Only fields a row really carries. */
export const INTEGRATION_SORTS: { id: IntegrationSort; label: string }[] = [
  { id: 'name', label: 'Name (A–Z)' },
  { id: 'status', label: 'Connection status' },
  { id: 'kind', label: 'Category' },
];

/** The status filter's options. */
export const STATUS_FILTER_OPTIONS: { id: IntegrationStatus | 'all'; label: string }[] = [
  { id: 'all', label: 'Status: All' },
  { id: 'connected', label: 'Connected / Active' },
  { id: 'attention', label: 'Needs attention' },
  { id: 'unconfigured', label: 'Not configured' },
  { id: 'disabled', label: 'Disabled' },
];

/** The swatch a row's avatar uses: a cloud provider's brand colour, else its kind's. */
export function rowColour(row: Pick<IntegrationRow, 'kind' | 'sourceId'>): string {
  if (row.kind === 'cloud') {
    return CLOUD_PROVIDER_COLOURS[row.sourceId as CloudProvider] ?? KIND_META.cloud.colour;
  }
  return KIND_META[row.kind].colour;
}

/** How many rows each pill would show. */
export function categoryCounts(rows: IntegrationRow[]): Record<IntegrationCategory, number> {
  const counts: Record<IntegrationCategory, number> = {
    all: rows.length,
    cloud: 0,
    runtime: 0,
    account: 0,
    calendar: 0,
    channel: 0,
    social: 0,
    'third-party': 0,
    craft: 0,
  };
  for (const row of rows) counts[row.kind] += 1;
  return counts;
}
