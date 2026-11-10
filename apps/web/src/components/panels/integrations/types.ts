/**
 * Panel-local types for the Integrations directory.
 *
 * The panel is a **directory over eight sources** rather than a list of one
 * collection: cloud providers, local runtimes, email accounts, calendars, chat
 * relays, social accounts, the generic `integrations` collection, and the Craft
 * suite (an MCP client host). Each source has its own state shape and its own
 * writable fields, so everything the UI branches on is derived into the two shapes
 * below — `IntegrationRow` for display and `IntegrationCapabilities` for what a row
 * may honestly offer.
 */

import type {
  CalendarSource,
  CalendarSyncState,
  ChannelBehavior,
  ChannelWithStatus,
  CloudProvider,
  CloudProviderConfig,
  CraftAppState,
  CraftToolScope,
  EmailAccountConfig,
  Integration,
  Modality,
  RuntimeStatus,
  SocialAccount,
} from '@lofiaistudio/shared';

/** The eight sources the panel reads. */
export type IntegrationKind =
  'cloud' | 'runtime' | 'account' | 'calendar' | 'channel' | 'social' | 'third-party' | 'craft';

/** How the rows are laid out. Persisted (see `integrationsStore`). */
export type IntegrationViewMode = 'grid' | 'list';

/**
 * A row's real state.
 *
 * `unconfigured` is deliberately distinct from `disabled`: a provider with no
 * key has never been set up, while a channel the user turned off was. Collapsing
 * them would make the "needs attention" figure lie.
 */
export type IntegrationStatus = 'connected' | 'attention' | 'disabled' | 'unconfigured';

/** The category pills' axis: `all`, or one of the six sources. */
export type IntegrationCategory = 'all' | IntegrationKind;

/** The status filter axis. */
export type IntegrationStatusFilter = 'all' | IntegrationStatus;

/** The sort axis. Only fields the row really carries. */
export type IntegrationSort = 'name' | 'status' | 'kind';

export interface IntegrationFilters {
  search: string;
  status: IntegrationStatusFilter;
  sort: IntegrationSort;
}

/** The lightbox's tabs. A kind only gets the tabs it has real fields for. */
export type IntegrationEditorTab = 'credentials' | 'sync' | 'tools';

/**
 * What a row can do.
 *
 * Derived per kind from what the endpoints actually support — the same rule the
 * Models panel's `loadSemantics` follows. A control that cannot act is not
 * rendered, so a `role="switch"` never announces an operable control that does
 * nothing.
 */
export interface IntegrationCapabilities {
  /** The one prominent action, when the source has one. */
  primary?: IntegrationActionId;
  /** Whether the lightbox has editable fields (false = it is an inspector). */
  editable: boolean;
  /** Which lightbox tabs exist for this kind. */
  tabs: IntegrationEditorTab[];
  /** Whether the ⋯ menu may offer a removal. */
  remove: boolean;
  /** Whether a stored on/off flag exists to switch. */
  toggle: boolean;
}

export type IntegrationActionId =
  | 'validate'
  | 'configure'
  | 'sync'
  | 'test'
  | 'discover'
  | 'reconnect'
  | 'connect'
  | 'disconnect'
  | 'toggle'
  | 'remove'
  | 'copy'
  | 'open-inbox'
  | 'open-chat'
  | 'open-servers'
  | 'open-calendar'
  | 'open-socials';

/** A row of the directory: everything the card, the list row and the menu render. */
export interface IntegrationRow {
  /** `'<kind>:<sourceId>'` — stable across refetches, and what the drawer routes on. */
  id: string;
  kind: IntegrationKind;
  /** The source's own id (`openai`, `ollama`, an account id, a channel id). */
  sourceId: string;
  name: string;
  /** The secondary line: an endpoint, a mailbox, a key mask, a calendar count. */
  detail: string;
  status: IntegrationStatus;
  statusLabel: string;
  /** Why it is not connected, verbatim from the source where possible. */
  statusReason?: string;
  /** Cloud providers only: what the provider supports (a real, static fact). */
  modalities?: Modality[];
  capabilities: IntegrationCapabilities;
  /** Only where a stored flag exists: the switch's current value. */
  toggle?: { checked: boolean; label: string };
}

/**
 * The raw record behind a row.
 *
 * Kept beside the rows rather than on them so `IntegrationRow` stays a display
 * shape, and so the lightbox can build a draft from the record it is editing
 * without re-fetching anything.
 */
export type IntegrationSourceRecord =
  | { kind: 'cloud'; provider: CloudProviderConfig }
  | { kind: 'runtime'; runtime: RuntimeStatus }
  | { kind: 'account'; account: EmailAccountConfig }
  /** A built-in calendar has no sync state; an account calendar may not either yet. */
  | { kind: 'calendar'; source: CalendarSource; sync?: CalendarSyncState }
  | { kind: 'channel'; channel: ChannelWithStatus }
  | { kind: 'social'; account: SocialAccount }
  | { kind: 'third-party'; integration: Integration }
  /**
   * A Craft app. The record is the route's own row (`CraftAppState`), because that is where the
   * install probe, the stored config and the live session state already agree with each other.
   */
  | { kind: 'craft'; app: CraftAppState };

/** The panel's figures. Every one is counted, never estimated. */
export interface IntegrationStats {
  total: number;
  connected: number;
  attention: number;
  disabled: number;
  unconfigured: number;
  /** Cloud providers with a stored key, out of the known catalogue. */
  keysStored: number;
  cloudTotal: number;
  /** Channels whose relay is live, out of the channels that exist. */
  channelsLive: number;
  channelTotal: number;
}

/** The result of an action just run, shown on the row that ran it. */
export interface IntegrationActionResult {
  ok: boolean;
  message: string;
  /** Wall-clock round trip measured in the browser — never an invented ping. */
  latencyMs?: number;
}

/** The mail-account half of the draft (the fields the API accepts). */
export interface AccountDraft {
  label: string;
  email: string;
  imapHost: string;
  imapPort: string;
  imapSecurity: 'ssl' | 'starttls' | 'none';
  imapUsername: string;
  /** Write-only: empty means "leave the stored password alone". */
  imapPassword: string;
  smtpHost: string;
  smtpPort: string;
  smtpSecurity: 'ssl' | 'starttls' | 'none';
  smtpUsername: string;
  /** Write-only, same rule as `imapPassword`. */
  smtpPassword: string;
  syncEnabled: boolean;
  syncIntervalMinutes: string;
}

/**
 * The Craft half of the draft: one group, because the config is one object.
 *
 * The three grant lists are text, one folder per line, for the same reason the JSON textarea is
 * text: the draft is what the user is typing, and only `craftPatch` turns it into the `string[]`
 * the route takes.
 */
export interface CraftDraft {
  enabled: boolean;
  /** Always explicit: an app that defaults to attaching must not be attached to by omission. */
  mode: 'headless' | 'bridge';
  cliPath: string;
  readRoots: string;
  writeRoots: string;
  paths: string;
  workdir: string;
  allowedTools: CraftToolScope;
}

/**
 * The lightbox's draft: every writable field, for every kind.
 *
 * Grouped by the kind that owns each field rather than split per kind, because a
 * kind's tab reads several groups and a flat record keeps the dirty compare and
 * the patch builder in one place. **Secrets are the exception to "draft mirrors
 * record":** `apiKey`, `botToken` and the two passwords start empty and are only
 * sent when the user typed one — see `integrationEditorHelpers.ts`.
 */
export interface IntegrationDraft {
  // cloud
  apiKey: string;
  baseUrl: string;
  // account
  account: AccountDraft;
  // channel
  botToken: string;
  behavior: ChannelBehavior;
  enabled: boolean;
  // third-party
  name: string;
  category: string;
  environment: string;
  clientSideId: string;
  configJson: string;
  status: Integration['status'];
  // craft
  craft: CraftDraft;
}

/** Re-exported so the panel's parts do not each import from `@lofiaistudio/shared`. */
export type { ChannelWithStatus, CloudProvider, CloudProviderConfig, EmailAccountConfig, Integration, RuntimeStatus };
