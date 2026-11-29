/**
 * Pure derivations for the Integrations panel.
 *
 * The panel is a **directory over seven sources**, so this module is where seven
 * differently-shaped reads become one list of rows. Everything here is pure and
 * unit-tested; the components only wire it to state.
 *
 * Two rules it keeps, both learned from the sibling panels:
 *
 * - **A row's state is derived, never assumed.** `status` comes from the source's
 *   own field (`RuntimeStatus.connected`, `Channel.enabled`, `SocialAccount.status`, …),
 *   so a green chip means the same thing the Servers/Inbox/Chat/Socials panels mean by it.
 * - **`unconfigured` is not `disabled`.** A provider with no key has never been
 *   set up; a channel the user switched off was. Collapsing them would make the
 *   "needs attention" figure lie.
 */

import {
  CLOUD_PROVIDERS,
  RUNTIME_LABELS,
  applyPatch,
  craftAppDefinition,
  socialPlatformDef,
} from '@lofiaistudio/shared';
import type {
  CalendarSource,
  CalendarSyncState,
  ChannelWithStatus,
  CloudProviderConfig,
  CraftAppsResponse,
  CraftDomain,
  EmailAccountConfig,
  Integration,
  RuntimeStatus,
  SocialAccount,
} from '@lofiaistudio/shared';
import { KIND_CAPABILITIES, KIND_META } from './integrationCatalog';
import type {
  IntegrationCapabilities,
  IntegrationCategory,
  IntegrationFilters,
  IntegrationKind,
  IntegrationRow,
  IntegrationSort,
  IntegrationSourceRecord,
  IntegrationStats,
  IntegrationStatus,
} from './types';

/** The six reads the panel merges, in the shape the query hooks return them. */
export interface IntegrationSourcesInput {
  /** Stored cloud provider configs (keys masked), from `GET /api/cloud-providers`. */
  cloudProviders: CloudProviderConfig[];
  runtimes: RuntimeStatus[];
  accounts: EmailAccountConfig[];
  calendarSync: CalendarSyncState[];
  channels: ChannelWithStatus[];
  socialAccounts: SocialAccount[];
  integrations: Integration[];
  /**
   * `GET /api/craft/apps` — the flag **in the body**, plus every app's install, config and session
   * state. `undefined` means the read has not arrived (or the build predates the route), which
   * contributes no rows rather than 17 rows of invented state.
   */
  craft: CraftAppsResponse | undefined;
}

export interface IntegrationDirectory {
  rows: IntegrationRow[];
  /** The raw record behind each row, keyed by row id — what the lightbox edits. */
  records: Record<string, IntegrationSourceRecord>;
}

/** `'<kind>:<sourceId>'` — stable across refetches. */
export function integrationRowId(kind: IntegrationKind, sourceId: string): string {
  return `${kind}:${sourceId}`;
}

/**
 * What a Craft app edits, as the row's subtitle.
 *
 * A local table rather than a shared one, for the same reason `CLOUD_PROVIDER_COLOURS` is: the
 * shared union is identity, and the words a directory uses to describe it are display.
 */
const CRAFT_DOMAIN_LABELS: Record<CraftDomain, string> = {
  image: 'Image',
  vector: 'Vector',
  audio: 'Audio',
  video: 'Video',
  layout: 'Layout',
  document: 'Document',
  presentation: 'Presentation',
  spreadsheet: 'Spreadsheet',
  cad: 'CAD',
  effects: 'Effects',
  lighting: 'Lighting',
  pdf: 'PDF',
  '3d': '3D',
  texture: 'Texture',
  material: 'Material',
  investigation: 'Investigation',
};

/** Split a row id back into its parts; `undefined` for anything malformed. */
export function parseIntegrationRowId(id: string): { kind: IntegrationKind; sourceId: string } | undefined {
  const index = id.indexOf(':');
  if (index <= 0) return undefined;
  const kind = id.slice(0, index) as IntegrationKind;
  const sourceId = id.slice(index + 1);
  if (!sourceId || !(kind in KIND_META)) return undefined;
  return { kind, sourceId };
}

/** A one-line reason a row is not connected, verbatim from the source where possible. */
function reasonOr(value: string | undefined, fallback: string): string {
  return value?.trim() ? value : fallback;
}

/**
 * The kind's capabilities, minus its primary action.
 *
 * Used where the action exists for the kind but not for *this* row — a cloud
 * provider with no key has nothing to validate, and a built-in calendar has no
 * account to sync. Dropping the key (rather than setting it to `undefined`) is what
 * `exactOptionalPropertyTypes` requires, and it is what makes the card render no
 * button at all.
 */
function withoutPrimary(capabilities: IntegrationCapabilities): IntegrationCapabilities {
  const { primary: _primary, ...rest } = capabilities;
  return rest;
}

/** The two built-in calendars. `CalendarSourceId` in the shared package owns the pair. */
const BUILT_IN_CALENDARS: { id: 'local' | 'agents'; name: string; subtitle: string; colour: string }[] = [
  { id: 'local', name: 'Local', subtitle: 'Stays on this machine', colour: '#0fa97f' },
  { id: 'agents', name: 'Agents & workflows', subtitle: 'Scheduled runs', colour: '#e08a1e' },
];

/**
 * The cloud catalogue, merged with the stored configs.
 *
 * A provider with no stored row still appears — that is the point of the directory: you can see
 * what is available before adding a key. It reports `unconfigured`, not `disabled`, because
 * nothing has been turned off.
 *
 * Two catalogue facts change the row:
 *
 * - **`implemented: false`** (replicate, fal-ai) is a provider with no adapter. It keeps its row
 *   and its note, but offers no key field, no Validate and no switch — a key for a provider that
 *   cannot generate is a control that writes nothing.
 * - **`enabled: false`** on a stored row is the real off switch. The row reads `disabled` and the
 *   switch appears only once a key exists, so turning on a provider you never configured is not
 *   offered.
 */
function cloudRows(stored: CloudProviderConfig[]): IntegrationDirectory {
  const rows: IntegrationRow[] = [];
  const records: Record<string, IntegrationSourceRecord> = {};
  const storedById = new Map(stored.map((provider) => [provider.id, provider]));

  for (const provider of Object.values(CLOUD_PROVIDERS)) {
    const config = storedById.get(provider.id);
    const hasKey = Boolean(config?.apiKey);
    const id = integrationRowId('cloud', provider.id);

    if (!provider.implemented) {
      const note = 'note' in provider ? provider.note : 'No adapter yet.';
      rows.push({
        id,
        kind: 'cloud',
        sourceId: provider.id,
        name: provider.name,
        detail: note,
        status: 'unconfigured',
        statusLabel: 'No adapter yet',
        statusReason: note,
        modalities: [],
        // Nothing to store, validate or switch until an adapter exists.
        capabilities: { editable: false, tabs: [], remove: false, toggle: false },
      });
      records[id] = {
        kind: 'cloud',
        provider: config ?? { id: provider.id, name: provider.name, supportedModalities: [] },
      };
      continue;
    }

    const enabled = config?.enabled !== false;
    const status: IntegrationStatus = !hasKey ? 'unconfigured' : enabled ? 'connected' : 'disabled';
    rows.push({
      id,
      kind: 'cloud',
      sourceId: provider.id,
      name: provider.name,
      detail: config?.baseUrl || (hasKey ? 'API key stored' : 'No API key stored'),
      status,
      statusLabel: !hasKey ? 'No key' : enabled ? 'Key stored' : 'Disabled',
      ...(hasKey ? {} : { statusReason: 'Add an API key to route requests to this provider.' }),
      modalities: [...provider.supportedModalities],
      // Validate needs a key; the switch writes the stored `enabled` flag, so it needs one too.
      capabilities: hasKey
        ? { ...KIND_CAPABILITIES.cloud, toggle: true }
        : { ...withoutPrimary(KIND_CAPABILITIES.cloud), toggle: false },
      ...(hasKey ? { toggle: { checked: enabled, label: `Enable ${provider.name}` } } : {}),
    });
    records[id] = {
      kind: 'cloud',
      provider: config ?? {
        id: provider.id,
        name: provider.name,
        supportedModalities: [...provider.supportedModalities],
      },
    };
  }
  return { rows, records };
}

/** Every registered runtime, connected or not. An offline runtime still gets a row. */
function runtimeRows(runtimes: RuntimeStatus[]): IntegrationDirectory {
  const rows: IntegrationRow[] = [];
  const records: Record<string, IntegrationSourceRecord> = {};

  for (const runtime of runtimes) {
    const id = integrationRowId('runtime', runtime.type);
    rows.push({
      id,
      kind: 'runtime',
      sourceId: runtime.type,
      name: RUNTIME_LABELS[runtime.type] ?? runtime.type,
      detail: runtime.endpoint,
      status: runtime.connected ? 'connected' : 'attention',
      statusLabel: runtime.connected ? 'Connected' : 'Offline',
      ...(runtime.connected
        ? {}
        : { statusReason: `Nothing is answering at ${runtime.endpoint}. Start the runtime, then reconnect.` }),
      capabilities: KIND_CAPABILITIES.runtime,
    });
    records[id] = { kind: 'runtime', runtime };
  }
  return { rows, records };
}

/** Mailbox accounts. Only non-secret fields ever reach a row. */
function accountRows(accounts: EmailAccountConfig[]): IntegrationDirectory {
  const rows: IntegrationRow[] = [];
  const records: Record<string, IntegrationSourceRecord> = {};

  for (const account of accounts) {
    const id = integrationRowId('account', account.id);
    const status: IntegrationStatus =
      account.status === 'connected' ? 'connected' : account.status === 'needs_auth' ? 'attention' : 'disabled';
    rows.push({
      id,
      kind: 'account',
      sourceId: account.id,
      name: account.label || account.email,
      // The host, never the credential — this row is rendered, not sent anywhere.
      detail: account.email ? `${account.email} · ${account.imapHost}` : account.imapHost,
      status,
      statusLabel: status === 'connected' ? 'Connected' : status === 'attention' ? 'Needs sign-in' : 'Disconnected',
      ...(status === 'connected'
        ? {}
        : {
            statusReason:
              status === 'attention'
                ? reasonOr(account.lastError, 'The saved sign-in is no longer valid.')
                : 'Sync is turned off for this mailbox.',
          }),
      capabilities: KIND_CAPABILITIES.account,
    });
    records[id] = { kind: 'account', account };
  }
  return { rows, records };
}

/**
 * Calendars: the two built-ins plus one row per account that has a sync state.
 *
 * The built-ins always read `connected` because they are local (a file, and a
 * computed overlay) — there is no connection to lose. An account calendar reports
 * the server's own `CalendarSyncState`, so an account with no calendar path reads
 * `unconfigured` rather than pretending to sync.
 */
function calendarRows(syncStates: CalendarSyncState[], accounts: EmailAccountConfig[]): IntegrationDirectory {
  const rows: IntegrationRow[] = [];
  const records: Record<string, IntegrationSourceRecord> = {};

  for (const builtIn of BUILT_IN_CALENDARS) {
    const id = integrationRowId('calendar', builtIn.id);
    rows.push({
      id,
      kind: 'calendar',
      sourceId: builtIn.id,
      name: builtIn.name,
      detail: builtIn.subtitle,
      status: 'connected',
      statusLabel: 'Built in',
      // A built-in calendar is not an account, so there is nothing to sync.
      capabilities: withoutPrimary(KIND_CAPABILITIES.calendar),
    });
    const source: CalendarSource = {
      id: builtIn.id,
      name: builtIn.name,
      subtitle: builtIn.subtitle,
      color: builtIn.colour,
      kind: builtIn.id,
      connected: true,
    };
    records[id] = { kind: 'calendar', source };
  }

  const accountsById = new Map(accounts.map((account) => [account.id, account]));
  for (const sync of syncStates) {
    const id = integrationRowId('calendar', sync.accountId);
    const account = accountsById.get(sync.accountId);
    const name = account?.label || account?.email || sync.providerCalendarName || sync.accountId;
    const status: IntegrationStatus = sync.connected
      ? 'connected'
      : sync.needsCalendarAuth
        ? 'attention'
        : 'unconfigured';
    rows.push({
      id,
      kind: 'calendar',
      sourceId: sync.accountId,
      name,
      detail: sync.providerCalendarName ? `Synced with ${sync.providerCalendarName}` : `${sync.provider} · not synced`,
      status,
      statusLabel: status === 'connected' ? 'Synced' : status === 'attention' ? 'Needs sign-in' : 'Not synced',
      ...(status === 'connected'
        ? {}
        : {
            statusReason:
              status === 'attention'
                ? reasonOr(sync.lastError, 'This provider needs its own calendar consent.')
                : 'Connect this calendar to sync it.',
          }),
      capabilities: KIND_CAPABILITIES.calendar,
    });
    const source: CalendarSource = {
      id: sync.accountId,
      name,
      subtitle: sync.providerCalendarName ?? `${sync.provider} · not synced`,
      color: KIND_META.calendar.colour,
      kind: 'account',
      connected: sync.connected,
    };
    records[id] = { kind: 'calendar', source, sync };
  }
  return { rows, records };
}

/**
 * Chat relays.
 *
 * The relay phase is the server's, so a channel that is reconnecting says so
 * instead of reading as live. `enabled` is a real stored flag, which is why this
 * kind (and third-party) are the only two that get a switch.
 */
function channelRows(channels: ChannelWithStatus[]): IntegrationDirectory {
  const rows: IntegrationRow[] = [];
  const records: Record<string, IntegrationSourceRecord> = {};

  for (const channel of channels) {
    const id = integrationRowId('channel', channel.id);
    const phase = channel.relay.phase;
    const status: IntegrationStatus = !channel.enabled
      ? 'disabled'
      : phase === 'polling' || phase === 'connecting'
        ? 'connected'
        : 'attention';
    const label = !channel.enabled
      ? 'Disabled'
      : phase === 'polling'
        ? 'Live'
        : phase === 'connecting'
          ? 'Connecting'
          : phase === 'retrying'
            ? 'Reconnecting'
            : 'Stopped';
    rows.push({
      id,
      kind: 'channel',
      sourceId: channel.id,
      name: channel.name,
      detail: channel.chatTitle ? `${channel.workspace} · ${channel.chatTitle}` : channel.workspace,
      status,
      statusLabel: label,
      ...(status === 'attention'
        ? { statusReason: reasonOr(channel.lastError ?? channel.relay.lastError, 'The relay is not running.') }
        : {}),
      capabilities: KIND_CAPABILITIES.channel,
      toggle: { checked: channel.enabled, label: `Enable ${channel.name}` },
    });
    records[id] = { kind: 'channel', channel };
  }
  return { rows, records };
}

/**
 * The social accounts — a **broadcast identity**, not a mailbox.
 *
 * Two of the four states map onto the directory's vocabulary and two split: a connected
 * account is `connected`, a paused one is `disabled` (the user switched it off), and a
 * credential the platform refused is `attention` — the red state the Socials card shows
 * as "Needs sign-in". `unchecked` is `unconfigured`, because nothing has called it yet.
 *
 * The audience figure is deliberately **not** the subtitle: this directory lists what is
 * wired up, and a follower count in a row that also shows cloud keys would read as a
 * figure of the same kind. The handle is the identity; the audience is the panel's.
 */
function socialRows(accounts: SocialAccount[]): IntegrationDirectory {
  const rows: IntegrationRow[] = [];
  const records: Record<string, IntegrationSourceRecord> = {};

  for (const account of accounts) {
    const id = integrationRowId('social', account.id);
    const status: IntegrationStatus = !account.enabled
      ? 'disabled'
      : account.status === 'connected'
        ? 'connected'
        : account.status === 'unchecked'
          ? 'unconfigured'
          : 'attention';
    const label = !account.enabled
      ? 'Paused'
      : account.status === 'connected'
        ? 'Connected'
        : account.status === 'needs_reauth'
          ? 'Needs sign-in'
          : account.status === 'error'
            ? 'Error'
            : 'Not checked';

    rows.push({
      id,
      kind: 'social',
      sourceId: account.id,
      name: account.name,
      detail: [
        socialPlatformDef(account.platform)?.label ?? account.platform,
        account.target ? `r/${account.target}` : account.handle,
      ]
        .filter(Boolean)
        .join(' · '),
      status,
      statusLabel: label,
      ...(status === 'attention' || status === 'unconfigured'
        ? { statusReason: reasonOr(account.lastError, 'Sync it from here, or open Socials to reconnect.') }
        : {}),
      capabilities: KIND_CAPABILITIES.social,
      toggle: { checked: account.enabled, label: `Enable ${account.name}` },
    });
    records[id] = { kind: 'social', account };
  }

  return { rows, records };
}

/**
 * The generic `integrations` collection — whatever rows exist, in whatever
 * category they were filed under.
 *
 * This is the one kind the panel can create as well as edit, which is why it has
 * no primary action: there is nothing to ping, and the mock's "import issues"
 * flow has no implementation behind it.
 */
function thirdPartyRows(integrations: Integration[]): IntegrationDirectory {
  const rows: IntegrationRow[] = [];
  const records: Record<string, IntegrationSourceRecord> = {};

  for (const integration of integrations) {
    const id = integrationRowId('third-party', integration.id);
    const status: IntegrationStatus =
      integration.status === 'connected'
        ? 'connected'
        : integration.status === 'needs_config'
          ? 'attention'
          : 'disabled';
    rows.push({
      id,
      kind: 'third-party',
      sourceId: integration.id,
      name: integration.name,
      detail: [integration.category, integration.environment].filter(Boolean).join(' · '),
      status,
      statusLabel:
        status === 'connected' ? 'Connected' : status === 'attention' ? 'Needs configuration' : 'Disconnected',
      ...(status === 'connected' ? {} : { statusReason: 'Set its credentials in the editor to connect it.' }),
      capabilities: KIND_CAPABILITIES['third-party'],
      toggle: { checked: integration.status === 'connected', label: `Connect ${integration.name}` },
    });
    records[id] = { kind: 'third-party', integration };
  }
  return { rows, records };
}

/**
 * The Craft suite: one row per app, in the state the route reported.
 *
 * Five things decide a row, and **the order matters** — a flag that is off is not the same problem
 * as an app that is not installed, and a disabled app is not a broken one. Each answers with the
 * status the directory already has words for:
 *
 * | situation | status | label |
 * | --- | --- | --- |
 * | the integration flag is off | `disabled` | Integration off |
 * | the CLI is not on this machine | `unconfigured` | Not installed |
 * | installed, but the app's own switch is off | `disabled` | Not enabled |
 * | the session refused to start | `attention` | Will not start |
 * | enabled, no session yet (it opens on the first call) | `connected` | Enabled |
 * | a session is up | `connected` | Connected — *N tools* |
 *
 * `unconfigured` for "not installed" is the honest reuse: the row has never been set up **here**,
 * which is exactly what the status means, and the reason says which half is missing.
 */
function craftRows(response: CraftAppsResponse | undefined): IntegrationDirectory {
  const rows: IntegrationRow[] = [];
  const records: Record<string, IntegrationSourceRecord> = {};
  if (!response) return { rows, records };

  for (const app of response.apps) {
    const def = craftAppDefinition(app.id);
    if (!def) continue;

    const id = integrationRowId('craft', app.id);
    const config = app.config;
    const enabled = config?.enabled === true;
    const session = app.session;

    let status: IntegrationStatus;
    let statusLabel: string;
    let statusReason: string | undefined;

    if (!response.enabled) {
      status = 'disabled';
      statusLabel = 'Integration off';
      statusReason = 'The Craft integration is off. Set LOFIAISTUDIO_CRAFT=1 to use it.';
    } else if (!app.installed) {
      status = 'unconfigured';
      statusLabel = 'Not installed';
      statusReason = `${def.name} is not on this machine. Install it, or point this row at its CLI.`;
    } else if (!enabled) {
      status = 'disabled';
      statusLabel = 'Not enabled';
      statusReason = 'Switch this app on to let a chat call it.';
    } else if (session.state === 'error') {
      status = 'attention';
      statusLabel = 'Will not start';
      statusReason = session.lastError ?? `${def.name} refused to start.`;
    } else if (session.state === 'ready') {
      status = 'connected';
      statusLabel = 'Connected';
    } else {
      // Enabled, no session yet. The registry opens one on the first call (and an agent opens one for
      // an explicit grant), so the row is usable — but it is not *connected*, and saying just
      // "Enabled" is what made a bridge-mode WordCraft look ready when it was not.
      status = 'connected';
      statusLabel = session.state === 'connecting' ? 'Starting…' : 'Enabled';
      statusReason =
        'Enabled, but no session is open yet. An agent opens an app it has been granted; press Connect to list its tools now.';
    }

    const capabilities = KIND_CAPABILITIES.craft;
    rows.push({
      id,
      kind: 'craft',
      sourceId: app.id,
      name: def.name,
      detail: `${CRAFT_DOMAIN_LABELS[def.domain]} · ${def.suite === 'artcraft' ? 'ArtCraft' : 'Craft Tools'}`,
      status,
      statusLabel,
      ...(statusReason ? { statusReason } : {}),
      capabilities:
        app.installed && enabled && response.enabled
          ? // There is a process to start, or one to close. Both are honest primaries.
            { ...capabilities, primary: session.state === 'ready' ? 'disconnect' : 'connect' }
          : withoutPrimary(capabilities),
      ...(app.installed && response.enabled ? { toggle: { checked: enabled, label: `Enable ${def.name}` } } : {}),
    });
    records[id] = { kind: 'craft', app };
  }
  return { rows, records };
}

/** Merge all eight sources into one directory. */
export function buildIntegrationDirectory(sources: IntegrationSourcesInput): IntegrationDirectory {
  const parts = [
    cloudRows(sources.cloudProviders),
    runtimeRows(sources.runtimes),
    accountRows(sources.accounts),
    calendarRows(sources.calendarSync, sources.accounts),
    channelRows(sources.channels),
    socialRows(sources.socialAccounts),
    thirdPartyRows(sources.integrations),
    craftRows(sources.craft),
  ];
  return {
    rows: parts.flatMap((part) => part.rows),
    records: Object.assign({}, ...parts.map((part) => part.records)) as Record<string, IntegrationSourceRecord>,
  };
}

/** The result of a `POST /api/cloud-providers/:id/validate` call, kept per row. */
export interface CloudValidation {
  valid: boolean;
  /** Wall-clock round trip measured in the browser. Never an invented ping figure. */
  latencyMs?: number;
}

/**
 * Overlay the last validation result onto the cloud rows.
 *
 * A stored key is only *assumed* good until it has been checked, so this is what
 * turns "Key stored" into "Key valid" or "Key rejected" — and a rejected key is
 * the one case where a cloud row becomes `attention` rather than `connected`.
 */
export function applyValidationResults(
  rows: IntegrationRow[],
  validations: Record<string, CloudValidation>,
): IntegrationRow[] {
  return rows.map((row) => {
    if (row.kind !== 'cloud') return row;
    const result = validations[row.id];
    if (!result) return row;
    // `applyPatch` (not a spread) so a cleared `statusReason` is *deleted* rather
    // than left as an explicit `undefined` — the same rule the panels' own state
    // patches follow under `exactOptionalPropertyTypes`.
    return result.valid
      ? applyPatch(row, { status: 'connected', statusLabel: 'Key valid', statusReason: undefined })
      : applyPatch(row, {
          status: 'attention',
          statusLabel: 'Key rejected',
          statusReason: 'The provider refused this key. Check it, or add a new one.',
        });
  });
}

/** Every figure the KPI row shows, counted from the rows themselves. */
export function integrationStats(rows: IntegrationRow[]): IntegrationStats {
  const stats: IntegrationStats = {
    total: rows.length,
    connected: 0,
    attention: 0,
    disabled: 0,
    unconfigured: 0,
    keysStored: 0,
    cloudTotal: 0,
    channelsLive: 0,
    channelTotal: 0,
  };
  for (const row of rows) {
    stats[row.status] += 1;
    if (row.kind === 'cloud') {
      stats.cloudTotal += 1;
      if (row.status === 'connected') stats.keysStored += 1;
    }
    if (row.kind === 'channel') {
      stats.channelTotal += 1;
      if (row.toggle?.checked && row.status === 'connected') stats.channelsLive += 1;
    }
  }
  return stats;
}

/**
 * A caption naming *which* connections need attention, so the card's count is
 * actionable rather than a bare number.
 */
export function attentionCaption(rows: IntegrationRow[]): string {
  const failing = rows.filter((row) => row.status === 'attention');
  if (failing.length === 0) return 'Every connection is answering.';

  const byKind = new Map<IntegrationKind, number>();
  for (const row of failing) byKind.set(row.kind, (byKind.get(row.kind) ?? 0) + 1);

  const parts = [...byKind.entries()].map(([kind, count]) => {
    const noun = count === 1 ? KIND_META[kind].label.toLowerCase() : `${KIND_META[kind].label.toLowerCase()}s`;
    return `${count} ${noun}`;
  });
  return parts.join(' · ');
}

/** Filter by category pill, then by the filter bar's search and status axes. */
export function filterIntegrationRows(
  rows: IntegrationRow[],
  category: IntegrationCategory,
  filters: IntegrationFilters,
): IntegrationRow[] {
  const query = filters.search.trim().toLowerCase();
  return rows.filter((row) => {
    if (category !== 'all' && row.kind !== category) return false;
    if (filters.status !== 'all' && row.status !== filters.status) return false;
    if (!query) return true;
    return (
      row.name.toLowerCase().includes(query) ||
      row.detail.toLowerCase().includes(query) ||
      row.statusLabel.toLowerCase().includes(query) ||
      KIND_META[row.kind].label.toLowerCase().includes(query)
    );
  });
}

/**
 * Sort order for the status axis: what needs looking at comes first, then what
 * works, then what was never set up, then what the user turned off. Sorting
 * alphabetically by status would put "Connected" first, which buries the rows
 * that need attention.
 */
const STATUS_ORDER: Record<IntegrationStatus, number> = {
  attention: 0,
  connected: 1,
  unconfigured: 2,
  disabled: 3,
};

/** Sort by name, status severity, or category — all fields a row really carries. */
export function sortIntegrationRows(rows: IntegrationRow[], sort: IntegrationSort): IntegrationRow[] {
  const sorted = [...rows];
  sorted.sort((a, b) => {
    if (sort === 'status') {
      const byStatus = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
      if (byStatus !== 0) return byStatus;
    }
    if (sort === 'kind') {
      const byKind = KIND_META[a.kind].categoryLabel.localeCompare(KIND_META[b.kind].categoryLabel);
      if (byKind !== 0) return byKind;
    }
    return a.name.localeCompare(b.name);
  });
  return sorted;
}

/** The row with this id, if it is still in the list. */
export function rowById(rows: IntegrationRow[], id: string | null): IntegrationRow | undefined {
  if (!id) return undefined;
  return rows.find((row) => row.id === id);
}
