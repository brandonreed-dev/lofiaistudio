/**
 * The Integrations lightbox's pure half: draft ↔ record, the write patch, the
 * dirty compare and the validation problem.
 *
 * This module exists for the same reason `agentEditorHelpers.ts` does — a payload
 * built inside JSX is a payload nobody can test — and it guards three specific
 * hazards, all of which are real in this app:
 *
 * 1. **A blank secret must never be sent.** `PUT /api/inbox/accounts/:id` merges
 *    `{ ...existing, ...updates }`, so `{ imapPassword: undefined }` *erases* the
 *    stored password. The same shape applies to a cloud key (`PUT
 *    /api/cloud-providers/:id`) and a channel token. Every secret field is
 *    therefore omitted unless the user typed one.
 * 2. **An empty key field is not a key.** Saving a base URL must not wipe the key
 *    that is already stored, which is why the draft starts with `apiKey: ''`
 *    rather than the masked value.
 * 3. **A secret never leaves the client.** `integrationCopyPayload` strips them,
 *    so "Copy config JSON" cannot put a key on the clipboard.
 */

import {
  craftAppConfigProblem,
  craftAppDefinition,
  craftPermissionFields,
  craftRootProblem,
} from '@lofiaistudio/shared';
import type { IntegrationDraft, IntegrationSourceRecord } from './types';

/** The draft every kind starts from, before the record is folded in. */
export const EMPTY_DRAFT: IntegrationDraft = {
  apiKey: '',
  baseUrl: '',
  account: {
    label: '',
    email: '',
    imapHost: '',
    imapPort: '993',
    imapSecurity: 'ssl',
    imapUsername: '',
    imapPassword: '',
    smtpHost: '',
    smtpPort: '587',
    smtpSecurity: 'starttls',
    smtpUsername: '',
    smtpPassword: '',
    syncEnabled: true,
    syncIntervalMinutes: '15',
  },
  botToken: '',
  behavior: 'approval',
  enabled: true,
  name: '',
  category: 'Custom',
  environment: '',
  clientSideId: '',
  configJson: '',
  status: 'needs_config',
  craft: {
    enabled: false,
    // Explicit, and never inferred from the stored record's absence: an app that defaults to
    // attaching must not be attached to because a form started blank.
    mode: 'headless',
    cliPath: '',
    readRoots: '',
    writeRoots: '',
    paths: '',
    workdir: '',
    allowedTools: 'read-only',
  },
};

/** Build the editable draft for a row from the record behind it. */
export function integrationDraft(record: IntegrationSourceRecord): IntegrationDraft {
  switch (record.kind) {
    case 'cloud':
      return {
        ...EMPTY_DRAFT,
        baseUrl: record.provider.baseUrl ?? '',
        name: record.provider.name,
      };
    case 'account': {
      const account = record.account;
      return {
        ...EMPTY_DRAFT,
        account: {
          label: account.label,
          email: account.email,
          imapHost: account.imapHost,
          imapPort: String(account.imapPort),
          imapSecurity: account.imapSecurity,
          imapUsername: account.imapUsername,
          imapPassword: '',
          smtpHost: account.smtpHost,
          smtpPort: String(account.smtpPort),
          smtpSecurity: account.smtpSecurity,
          smtpUsername: account.smtpUsername,
          smtpPassword: '',
          syncEnabled: account.syncEnabled,
          syncIntervalMinutes: String(account.syncIntervalMinutes),
        },
      };
    }
    case 'channel':
      return {
        ...EMPTY_DRAFT,
        behavior: record.channel.behavior,
        enabled: record.channel.enabled,
        name: record.channel.name,
      };
    case 'third-party':
      return {
        ...EMPTY_DRAFT,
        name: record.integration.name,
        category: record.integration.category,
        environment: record.integration.environment ?? '',
        clientSideId: record.integration.clientSideID ?? '',
        configJson: record.integration.config ? JSON.stringify(record.integration.config, null, 2) : '',
        status: record.integration.status,
      };
    case 'craft': {
      const config = record.app.config;
      /** Fold a stored list into the textarea, one folder per line. */
      const lines = (roots: readonly string[] | undefined): string => (roots ?? []).join('\n');
      return {
        ...EMPTY_DRAFT,
        craft: {
          enabled: config?.enabled === true,
          mode: config?.mode ?? 'headless',
          cliPath: config?.cliPath ?? '',
          readRoots: lines(config?.readRoots),
          writeRoots: lines(config?.writeRoots),
          paths: lines(config?.paths),
          workdir: config?.workdir ?? '',
          allowedTools: config?.allowedTools ?? 'read-only',
        },
      };
    }
    // Runtime, calendar and social rows are inspectors: there is nothing to edit here, so the draft is
    // the empty one and `integrationPatch` returns nothing for them.
    case 'runtime':
    case 'calendar':
    case 'social':
      return { ...EMPTY_DRAFT };
  }
}

/** Parse the config textarea, or `undefined` when it is empty. Throws on bad JSON. */
function parseConfig(raw: string): Record<string, unknown> | undefined {
  const text = raw.trim();
  if (!text) return undefined;
  return JSON.parse(text) as Record<string, unknown>;
}

/**
 * The same parse, but total.
 *
 * `integrationPatch` runs during render (through `integrationDirty`), so it must not
 * throw: a half-typed JSON blob would take the whole editor down. An unparseable
 * config is simply left out of the patch, and `integrationProblem` is what tells the
 * user about it.
 */
function tryParseConfig(raw: string): Record<string, unknown> | undefined {
  try {
    return parseConfig(raw);
  } catch {
    return undefined;
  }
}

/**
 * A stable identity for a record, used to decide when the editor must re-seed.
 *
 * `record` is a fresh object on every refetch, so an effect keyed on it would throw
 * away the user's edits whenever a query resolved. This key changes only when the
 * editor is genuinely pointed at a different row.
 */
export function integrationRecordKey(record: IntegrationSourceRecord): string {
  switch (record.kind) {
    case 'cloud':
      return `cloud:${record.provider.id}`;
    case 'runtime':
      return `runtime:${record.runtime.type}`;
    case 'account':
      return `account:${record.account.id}`;
    case 'calendar':
      return `calendar:${record.source.id}`;
    case 'channel':
      return `channel:${record.channel.id}`;
    case 'social':
      // The row id the Socials panel and the directory both use, so a link between them needs no map.
      return `social:${record.account.id}`;
    case 'third-party':
      return `third-party:${record.integration.id}`;
    case 'craft':
      return `craft:${record.app.id}`;
  }
}

/**
 * The write payload for a row — a **patch**, never the whole draft.
 *
 * Secrets are omitted unless the user typed one (see the module comment), and the
 * mail account's non-secret fields are diffed against the record so an untouched
 * field is not rewritten. Runtime and calendar rows produce an empty patch: they
 * are inspectors, and the lightbox's footer says so instead of offering a save.
 */
export function integrationPatch(record: IntegrationSourceRecord, draft: IntegrationDraft): Record<string, unknown> {
  switch (record.kind) {
    case 'cloud': {
      const patch: Record<string, unknown> = {
        // Carried so a *first* save can create the stored row; the route's update
        // branch reads only `apiKey` and `baseUrl`.
        name: record.provider.name,
        supportedModalities: record.provider.supportedModalities,
        baseUrl: draft.baseUrl.trim(),
      };
      if (draft.apiKey.trim()) patch.apiKey = draft.apiKey.trim();
      return patch;
    }

    case 'account': {
      const original = record.account;
      const next = draft.account;
      const patch: Record<string, unknown> = {};
      if (next.label !== original.label) patch.label = next.label;
      if (next.email !== original.email) patch.email = next.email;
      if (next.imapHost !== original.imapHost) patch.imapHost = next.imapHost;
      if (Number(next.imapPort) !== original.imapPort) patch.imapPort = Number(next.imapPort);
      if (next.imapSecurity !== original.imapSecurity) patch.imapSecurity = next.imapSecurity;
      if (next.imapUsername !== original.imapUsername) patch.imapUsername = next.imapUsername;
      if (next.smtpHost !== original.smtpHost) patch.smtpHost = next.smtpHost;
      if (Number(next.smtpPort) !== original.smtpPort) patch.smtpPort = Number(next.smtpPort);
      if (next.smtpSecurity !== original.smtpSecurity) patch.smtpSecurity = next.smtpSecurity;
      if (next.smtpUsername !== original.smtpUsername) patch.smtpUsername = next.smtpUsername;
      if (next.syncEnabled !== original.syncEnabled) patch.syncEnabled = next.syncEnabled;
      if (Number(next.syncIntervalMinutes) !== original.syncIntervalMinutes) {
        patch.syncIntervalMinutes = Number(next.syncIntervalMinutes);
      }
      // The two secrets, and only when typed. This is the rule the whole module
      // exists for: the server merges the patch, so a blank here would erase.
      if (next.imapPassword) patch.imapPassword = next.imapPassword;
      if (next.smtpPassword) patch.smtpPassword = next.smtpPassword;
      return patch;
    }

    case 'channel': {
      const patch: Record<string, unknown> = { behavior: draft.behavior, enabled: draft.enabled };
      if (draft.botToken.trim()) patch.botToken = draft.botToken.trim();
      return patch;
    }

    case 'third-party': {
      const original = record.integration;
      const patch: Record<string, unknown> = { name: draft.name.trim(), status: draft.status };
      if (draft.category.trim() !== original.category) patch.category = draft.category.trim();
      if (draft.environment.trim() !== (original.environment ?? '')) {
        patch.environment = draft.environment.trim();
      }
      if (draft.clientSideId.trim() !== (original.clientSideID ?? '')) {
        patch.clientSideID = draft.clientSideId.trim();
      }
      const config = tryParseConfig(draft.configJson);
      if (config) patch.config = config;
      return patch;
    }

    case 'runtime':
    case 'calendar':
    case 'social':
      // Inspectors. A social account's fields depend on its platform, and its editor is the Socials
      // panel's — this directory would be a second, worse one.
      return {};

    /**
     * The Craft patch.
     *
     * Only the fields the app's CLI actually takes are sent — `craftPermissionFields` is the
     * authority, exactly as it is in the route's validator, so a form cannot post a `writeRoots`
     * for CADCraft or a `paths` for PhotoCraft. `mode` and `enabled` are always explicit.
     */
    case 'craft': {
      const def = craftAppDefinition(record.app.id);
      if (!def) return {};
      const stored = record.app.config;
      const draftCraft = draft.craft;
      const patch: Record<string, unknown> = {
        enabled: draftCraft.enabled,
        mode: draftCraft.mode,
        allowedTools: draftCraft.allowedTools,
      };
      if (draftCraft.cliPath.trim() !== (stored?.cliPath ?? '')) patch.cliPath = draftCraft.cliPath.trim();

      const accepted = new Set(craftPermissionFields(def).map((field) => field.id));
      const splitLines = (value: string): string[] =>
        value
          // All three separators: a paste can carry CRLF, and a lone CR is what some editors emit.
          .split(/\r\n|\r|\n/)
          .map((line) => line.trim())
          .filter(Boolean);
      for (const field of ['readRoots', 'writeRoots', 'paths'] as const) {
        if (accepted.has(field)) patch[field] = splitLines(draftCraft[field]);
      }
      if (accepted.has('workdir')) patch.workdir = draftCraft.workdir.trim();
      return patch;
    }
  }
}

/**
 * Why the draft cannot be saved, or `undefined` when it can.
 *
 * The lightbox shows this beside the footer's Save button rather than disabling it
 * silently — a dead button with no explanation is the failure mode this avoids.
 */
export function integrationProblem(record: IntegrationSourceRecord, draft: IntegrationDraft): string | undefined {
  switch (record.kind) {
    case 'cloud':
      if (!record.provider.apiKey && !draft.apiKey.trim()) {
        return 'Enter an API key to connect this provider.';
      }
      return undefined;

    case 'account': {
      const account = draft.account;
      if (!account.email.trim()) return 'The mailbox address is required.';
      if (!account.imapHost.trim()) return 'The IMAP host is required.';
      if (!account.smtpHost.trim()) return 'The SMTP host is required.';
      const ports: [string, string][] = [
        ['IMAP port', account.imapPort],
        ['SMTP port', account.smtpPort],
      ];
      for (const [label, value] of ports) {
        const port = Number(value);
        if (!Number.isInteger(port) || port < 1 || port > 65535) return `${label} must be between 1 and 65535.`;
      }
      const interval = Number(account.syncIntervalMinutes);
      if (!Number.isInteger(interval) || interval < 1) {
        return 'The sync interval must be a whole number of minutes.';
      }
      return undefined;
    }

    case 'third-party':
      if (!draft.name.trim()) return 'Give the integration a name.';
      if (draft.configJson.trim()) {
        try {
          parseConfig(draft.configJson);
        } catch {
          return 'Config must be valid JSON.';
        }
      }
      return undefined;

    case 'channel':
    case 'runtime':
    case 'calendar':
      return undefined;

    /**
     * The Craft config, judged by the **same shared validators the route uses** — so the form
     * refuses exactly what the server would refuse, and name the same field.
     */
    case 'craft': {
      const def = craftAppDefinition(record.app.id);
      if (!def) return 'This build does not know this Craft app.';
      const problem = craftAppConfigProblem(def, integrationPatch(record, draft));
      if (problem) return problem;
      for (const field of craftPermissionFields(def)) {
        const value = draft.craft[field.id];
        for (const root of field.multiple ? value.split(/\r?\n/) : [value]) {
          if (!root.trim()) continue;
          const issue = craftRootProblem(root);
          if (issue) return `${field.label}: ${issue}`;
        }
      }
      return undefined;
    }
  }
}

/** Whether the draft differs from the record it came from. */
export function integrationDirty(record: IntegrationSourceRecord, draft: IntegrationDraft): boolean {
  // Comparing the two *patches* rather than the two drafts: a secret left blank is
  // not a change, and this is exactly the comparison the save performs.
  return (
    JSON.stringify(integrationPatch(record, draft)) !==
    JSON.stringify(integrationPatch(record, integrationDraft(record)))
  );
}

/** The field names that must never reach a clipboard or a log. */
export function integrationSecretFields(record: IntegrationSourceRecord): string[] {
  switch (record.kind) {
    case 'cloud':
      return ['apiKey'];
    case 'channel':
      return ['botToken'];
    case 'account':
      return [
        'imapPassword',
        'smtpPassword',
        'oauthAccessToken',
        'oauthRefreshToken',
        'calendarOAuthAccessToken',
        'calendarOAuthRefreshToken',
      ];
    case 'runtime':
    case 'calendar':
    case 'social':
    case 'third-party':
    case 'craft':
      return [];
  }
}

/**
 * The record with every secret removed — what "Copy config JSON" puts on the
 * clipboard, and all the preview rail is allowed to render.
 */
export function integrationCopyPayload(record: IntegrationSourceRecord): Record<string, unknown> {
  const outer = record as unknown as Record<string, unknown>;
  const inner = Object.entries(outer).find(([key]) => key !== 'kind')?.[1];
  if (!inner || typeof inner !== 'object') return {};
  const redacted: Record<string, unknown> = { ...(inner as Record<string, unknown>) };
  for (const field of integrationSecretFields(record)) delete redacted[field];
  return redacted;
}
