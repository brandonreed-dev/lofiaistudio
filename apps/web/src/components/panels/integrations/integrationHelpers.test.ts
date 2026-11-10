import { describe, expect, it } from 'vitest';
import { CLOUD_PROVIDERS } from '@lofiaistudio/shared';
import type {
  CalendarSyncState,
  ChannelWithStatus,
  CloudProviderConfig,
  CraftAppConfig,
  CraftAppState,
  CraftAppsResponse,
  EmailAccountConfig,
  Integration,
  RuntimeStatus,
  SocialAccount,
} from '@lofiaistudio/shared';
import {
  applyValidationResults,
  attentionCaption,
  buildIntegrationDirectory,
  filterIntegrationRows,
  integrationRowId,
  integrationStats,
  parseIntegrationRowId,
  rowById,
  sortIntegrationRows,
  type IntegrationSourcesInput,
} from './integrationHelpers';
import { KIND_META } from './integrationCatalog';

/**
 * Fixtures for the six sources.
 *
 * Each builder takes the fields the *panel* reads, so a test states the state it
 * means ("this runtime is offline") rather than filling in a 40-field record.
 */

function runtime(overrides: Partial<RuntimeStatus> = {}): RuntimeStatus {
  return { type: 'ollama', connected: true, endpoint: 'http://localhost:11434', models: [], ...overrides };
}

function account(overrides: Partial<EmailAccountConfig> = {}): EmailAccountConfig {
  return {
    id: 'acct-1',
    provider: 'gmail',
    label: 'Work mail',
    email: 'brandon@example.com',
    imapHost: 'imap.gmail.com',
    imapPort: 993,
    imapSecurity: 'ssl',
    imapUsername: 'brandon@example.com',
    smtpHost: 'smtp.gmail.com',
    smtpPort: 587,
    smtpSecurity: 'starttls',
    smtpUsername: 'brandon@example.com',
    syncEnabled: true,
    syncIntervalMinutes: 15,
    status: 'connected',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function syncState(overrides: Partial<CalendarSyncState> = {}): CalendarSyncState {
  return {
    id: 'acct-1',
    accountId: 'acct-1',
    provider: 'caldav',
    connected: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function channel(overrides: Partial<ChannelWithStatus> = {}): ChannelWithStatus {
  return {
    id: 'chan-1',
    platform: 'telegram',
    name: 'Ops bot',
    workspace: '@lofi_bot',
    agentIds: [],
    behavior: 'approval',
    enabled: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    relay: { channelId: 'chan-1', phase: 'polling', attempts: 0 },
    pendingApprovals: 0,
    ...overrides,
  };
}

function integration(overrides: Partial<Integration> = {}): Integration {
  return {
    id: 'int-1',
    name: 'Linear',
    category: 'tracker',
    status: 'connected',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function cloudProvider(overrides: Partial<CloudProviderConfig> = {}): CloudProviderConfig {
  return {
    id: 'openai',
    name: 'OpenAI',
    apiKey: 'sk-proj-12345678...9A42',
    supportedModalities: ['text'],
    ...overrides,
  };
}

function sources(overrides: Partial<IntegrationSourcesInput> = {}): IntegrationSourcesInput {
  return {
    cloudProviders: [],
    runtimes: [],
    accounts: [],
    calendarSync: [],
    channels: [],
    socialAccounts: [],
    integrations: [],
    craft: undefined,
    ...overrides,
  };
}

describe('integrationRowId', () => {
  it('prefixes the source id with its kind', () => {
    expect(integrationRowId('cloud', 'openai')).toBe('cloud:openai');
  });

  it('round-trips through parseIntegrationRowId', () => {
    expect(parseIntegrationRowId('runtime:ollama')).toEqual({ kind: 'runtime', sourceId: 'ollama' });
  });

  it('rejects a malformed id rather than guessing a kind', () => {
    expect(parseIntegrationRowId('openai')).toBeUndefined();
    expect(parseIntegrationRowId('nonsense:openai')).toBeUndefined();
    expect(parseIntegrationRowId('cloud:')).toBeUndefined();
  });
});

describe('buildIntegrationDirectory', () => {
  it('lists every cloud provider in the catalogue, configured or not', () => {
    const { rows } = buildIntegrationDirectory(sources({ cloudProviders: [cloudProvider()] }));
    const cloud = rows.filter((row) => row.kind === 'cloud');

    // The catalogue ships twelve providers; a provider with no key is still a row,
    // because the directory is where you discover what is available.
    expect(cloud).toHaveLength(Object.keys(CLOUD_PROVIDERS).length);
    expect(cloud).toHaveLength(12);
    expect(cloud.find((row) => row.sourceId === 'openai')?.status).toBe('connected');
    expect(cloud.find((row) => row.sourceId === 'anthropic')?.status).toBe('unconfigured');
  });

  it('names a provider with no adapter, and offers it nothing at all', () => {
    const { rows } = buildIntegrationDirectory(sources({}));
    const replicate = rows.find((row) => row.id === 'cloud:replicate');

    expect(replicate?.statusLabel).toBe('No adapter yet');
    expect(replicate?.modalities).toEqual([]);
    expect(replicate?.capabilities).toEqual({ editable: false, tabs: [], remove: false, toggle: false });
    expect(replicate?.statusReason).toMatch(/no adapter yet/i);
  });

  it('honours the stored enabled flag: a keyed provider switched off reads disabled', () => {
    const { rows } = buildIntegrationDirectory(sources({ cloudProviders: [cloudProvider({ enabled: false })] }));
    const openai = rows.find((row) => row.id === 'cloud:openai');

    expect(openai?.status).toBe('disabled');
    expect(openai?.toggle?.checked).toBe(false);
    // Still configured — the key is kept, it is simply not used.
    expect(openai?.capabilities.primary).toBe('validate');
  });

  it('reports a keyless provider as unconfigured, never disabled, and offers it nothing to validate', () => {
    const { rows } = buildIntegrationDirectory(sources({}));
    const anthropic = rows.find((row) => row.id === 'cloud:anthropic');

    expect(anthropic?.status).toBe('unconfigured');
    expect(anthropic?.statusLabel).toBe('No key');
    expect(anthropic?.statusReason).toMatch(/add an api key/i);
    expect(anthropic?.capabilities.primary).toBeUndefined();
  });

  it('marks an offline runtime as needing attention and says where it looked', () => {
    const { rows } = buildIntegrationDirectory(
      sources({ runtimes: [runtime({ connected: false, endpoint: 'http://localhost:11434' })] }),
    );
    const ollama = rows.find((row) => row.id === 'runtime:ollama');

    expect(ollama?.status).toBe('attention');
    expect(ollama?.statusLabel).toBe('Offline');
    expect(ollama?.statusReason).toContain('http://localhost:11434');
  });

  it('maps an account that needs a sign-in to attention, with the server reason', () => {
    const { rows } = buildIntegrationDirectory(
      sources({ accounts: [account({ status: 'needs_auth', lastError: 'The refresh token was rejected.' })] }),
    );
    const row = rows.find((candidate) => candidate.kind === 'account');

    expect(row?.status).toBe('attention');
    expect(row?.statusReason).toBe('The refresh token was rejected.');
  });

  it('never puts a credential on an account row', () => {
    const { rows } = buildIntegrationDirectory(
      sources({ accounts: [account({ imapPassword: 'hunter2', oauthRefreshToken: 'secret-token' })] }),
    );
    const serialized = JSON.stringify(rows);

    expect(serialized).not.toContain('hunter2');
    expect(serialized).not.toContain('secret-token');
    expect(rows.find((row) => row.kind === 'account')?.detail).toContain('imap.gmail.com');
  });

  it('always includes the two built-in calendars, and offers them no sync action', () => {
    const { rows } = buildIntegrationDirectory(sources({}));
    const calendars = rows.filter((row) => row.kind === 'calendar');

    expect(calendars.map((row) => row.sourceId)).toEqual(['local', 'agents']);
    expect(calendars.every((row) => row.status === 'connected')).toBe(true);
    expect(calendars.every((row) => row.capabilities.primary === undefined)).toBe(true);
  });

  it('adds one calendar row per account sync state, and only an account calendar can sync', () => {
    const { rows } = buildIntegrationDirectory(
      sources({
        accounts: [account()],
        calendarSync: [syncState({ connected: false, needsCalendarAuth: true })],
      }),
    );
    const accountCalendar = rows.find((row) => row.id === 'calendar:acct-1');

    expect(accountCalendar?.status).toBe('attention');
    expect(accountCalendar?.statusLabel).toBe('Needs sign-in');
    expect(accountCalendar?.capabilities.primary).toBe('sync');
  });

  it('reads a relay phase rather than assuming it is live', () => {
    const { rows } = buildIntegrationDirectory(
      sources({
        channels: [
          channel({ id: 'live', relay: { channelId: 'live', phase: 'polling', attempts: 0 } }),
          channel({
            id: 'retrying',
            relay: { channelId: 'retrying', phase: 'retrying', attempts: 3, lastError: 'unreachable' },
          }),
          channel({ id: 'off', enabled: false }),
        ],
      }),
    );

    expect(rows.find((row) => row.id === 'channel:live')?.statusLabel).toBe('Live');
    expect(rows.find((row) => row.id === 'channel:retrying')?.status).toBe('attention');
    expect(rows.find((row) => row.id === 'channel:retrying')?.statusReason).toBe('unreachable');
    expect(rows.find((row) => row.id === 'channel:off')?.status).toBe('disabled');
  });
});

describe('capabilities', () => {
  it('only offers a switch where a stored flag exists', () => {
    const { rows } = buildIntegrationDirectory(
      sources({
        cloudProviders: [cloudProvider()],
        runtimes: [runtime()],
        accounts: [account()],
        channels: [channel()],
        integrations: [integration()],
      }),
    );

    // Cloud joins the list now that `CloudProviderConfig.enabled` is stored and honoured.
    const withToggle = rows.filter((row) => row.capabilities.toggle).map((row) => row.kind);
    expect(new Set(withToggle)).toEqual(new Set(['cloud', 'channel', 'third-party']));
    // A runtime and a mailbox account have no stored flag, so neither gets a switch.
    expect(rows.find((row) => row.kind === 'runtime')?.capabilities.toggle).toBe(false);
    expect(rows.find((row) => row.kind === 'account')?.capabilities.toggle).toBe(false);
    // Every row that claims a toggle really carries one.
    expect(rows.filter((row) => row.capabilities.toggle).every((row) => row.toggle !== undefined)).toBe(true);
  });

  it('offers a cloud switch only once a key is stored', () => {
    const { rows } = buildIntegrationDirectory(sources({}));
    const keyless = rows.find((row) => row.id === 'cloud:anthropic');
    expect(keyless?.capabilities.toggle).toBe(false);
    expect(keyless?.toggle).toBeUndefined();
  });

  it('offers removal only for the kinds whose lifecycle the panel owns', () => {
    const { rows } = buildIntegrationDirectory(
      sources({
        cloudProviders: [cloudProvider()],
        runtimes: [runtime()],
        accounts: [account()],
        channels: [channel()],
        integrations: [integration()],
      }),
    );

    const removable = rows.filter((row) => row.capabilities.remove).map((row) => row.kind);
    expect(new Set(removable)).toEqual(new Set(['cloud', 'channel', 'third-party']));
  });

  it('marks runtime and calendar rows as inspectors, with no editable field', () => {
    const { rows } = buildIntegrationDirectory(sources({ runtimes: [runtime()] }));
    const runtimes = rows.filter((row) => row.kind === 'runtime');
    expect(runtimes.every((row) => row.capabilities.editable === false)).toBe(true);
    expect(runtimes[0]?.capabilities.tabs).toEqual(['credentials']);
  });

  it('keeps the raw record for each row, so the editor can build a draft', () => {
    const { records } = buildIntegrationDirectory(sources({ channels: [channel()] }));
    expect(records['channel:chan-1']).toMatchObject({ kind: 'channel' });
  });
});

describe('applyValidationResults', () => {
  it('turns a stored key into a rejected one when the provider refuses it', () => {
    const { rows } = buildIntegrationDirectory(sources({ cloudProviders: [cloudProvider()] }));
    const validated = applyValidationResults(rows, { 'cloud:openai': { valid: false, latencyMs: 240 } });
    const openai = validated.find((row) => row.id === 'cloud:openai');

    expect(openai?.status).toBe('attention');
    expect(openai?.statusLabel).toBe('Key rejected');
  });

  it('clears the previous reason when a key validates', () => {
    const { rows } = buildIntegrationDirectory(sources({}));
    const validated = applyValidationResults(rows, { 'cloud:anthropic': { valid: true, latencyMs: 30 } });
    const anthropic = validated.find((row) => row.id === 'cloud:anthropic');

    expect(anthropic?.statusLabel).toBe('Key valid');
    // `applyPatch` deletes the key rather than leaving an explicit `undefined`.
    expect(anthropic && 'statusReason' in anthropic).toBe(false);
  });

  it('leaves rows with no result untouched', () => {
    const { rows } = buildIntegrationDirectory(sources({ runtimes: [runtime()] }));
    expect(applyValidationResults(rows, {})).toEqual(rows);
  });
});

describe('integrationStats', () => {
  it('counts each status, the stored keys and the live relays', () => {
    const { rows } = buildIntegrationDirectory(
      sources({
        cloudProviders: [cloudProvider()],
        runtimes: [runtime(), runtime({ type: 'comfyui', connected: false })],
        channels: [channel(), channel({ id: 'chan-2', enabled: false })],
      }),
    );
    const stats = integrationStats(rows);

    expect(stats.total).toBe(rows.length);
    expect(stats.keysStored).toBe(1);
    expect(stats.cloudTotal).toBe(12);
    expect(stats.channelsLive).toBe(1);
    expect(stats.channelTotal).toBe(2);
    expect(stats.connected + stats.attention + stats.disabled + stats.unconfigured).toBe(stats.total);
  });
});

describe('attentionCaption', () => {
  it('names the kinds that are failing', () => {
    const { rows } = buildIntegrationDirectory(sources({ runtimes: [runtime({ connected: false })] }));
    expect(attentionCaption(rows)).toContain('local runtime');
  });

  it('says so when nothing is failing', () => {
    expect(attentionCaption([])).toBe('Every connection is answering.');
  });
});

describe('filterIntegrationRows', () => {
  const { rows } = buildIntegrationDirectory(
    sources({
      cloudProviders: [cloudProvider()],
      runtimes: [runtime({ connected: false })],
      integrations: [integration()],
    }),
  );

  it('filters by category pill', () => {
    expect(filterIntegrationRows(rows, 'runtime', { search: '', status: 'all', sort: 'name' })).toHaveLength(1);
  });

  it('filters by derived status', () => {
    const attention = filterIntegrationRows(rows, 'all', { search: '', status: 'attention', sort: 'name' });
    expect(attention.map((row) => row.kind)).toEqual(['runtime']);
  });

  it('searches name, detail and kind', () => {
    const filters = { search: '', status: 'all', sort: 'name' } as const;
    expect(filterIntegrationRows(rows, 'all', { ...filters, search: 'openai' })).toHaveLength(1);
    expect(filterIntegrationRows(rows, 'all', { ...filters, search: 'local runtime' })).toHaveLength(1);
    expect(filterIntegrationRows(rows, 'all', { ...filters, search: 'nothing here' })).toHaveLength(0);
  });
});

describe('sortIntegrationRows', () => {
  it('puts what needs attention first when sorting by status', () => {
    const { rows } = buildIntegrationDirectory(
      sources({ cloudProviders: [cloudProvider()], runtimes: [runtime({ connected: false })] }),
    );
    expect(sortIntegrationRows(rows, 'status')[0]?.kind).toBe('runtime');
  });

  it('groups by category when sorting by kind', () => {
    const { rows } = buildIntegrationDirectory(sources({ runtimes: [runtime()], integrations: [integration()] }));
    const sorted = sortIntegrationRows(rows, 'kind');
    const labels = sorted.map((row) => KIND_META[row.kind].categoryLabel);

    // Every kind's rows sit together, in the catalogue's category order — asserted as
    // the rule rather than as a literal list, so adding a provider to `CLOUD_PROVIDERS`
    // does not break it.
    expect(labels).toEqual([...labels].sort((a, b) => a.localeCompare(b)));
    expect(sorted.findIndex((row) => row.kind === 'runtime')).toBeLessThan(
      sorted.findIndex((row) => row.kind === 'third-party'),
    );
  });

  it('does not mutate the input', () => {
    const { rows } = buildIntegrationDirectory(sources({ runtimes: [runtime(), runtime({ type: 'comfyui' })] }));
    const before = rows.map((row) => row.id);
    sortIntegrationRows(rows, 'name');
    expect(rows.map((row) => row.id)).toEqual(before);
  });
});

describe('rowById', () => {
  it('finds a row, and returns undefined for a missing id or a null one', () => {
    const { rows } = buildIntegrationDirectory(sources({ runtimes: [runtime()] }));
    expect(rowById(rows, 'runtime:ollama')?.sourceId).toBe('ollama');
    expect(rowById(rows, 'runtime:absent')).toBeUndefined();
    expect(rowById(rows, null)).toBeUndefined();
  });
});

describe('social accounts as a seventh source', () => {
  /** One social account, with the fields the directory reads. */
  function social(overrides: Partial<SocialAccount> = {}): SocialAccount {
    return {
      id: 'soc-1',
      platform: 'bluesky',
      name: 'LoFi on Bluesky',
      handle: '@lofi.bsky.social',
      enabled: true,
      status: 'connected',
      createdAt: '2026-10-01T00:00:00.000Z',
      updatedAt: '2026-10-01T00:00:00.000Z',
      ...overrides,
    } as SocialAccount;
  }

  it('lists an account as a row the directory can act on', () => {
    const { rows, records } = buildIntegrationDirectory(sources({ socialAccounts: [social()] }));
    // The cloud catalogue always contributes rows, so the social rows are selected by kind.
    const row = rows.find((entry) => entry.kind === 'social')!;

    expect(row).toMatchObject({
      id: 'social:soc-1',
      kind: 'social',
      name: 'LoFi on Bluesky',
      // The identity, not the audience: a follower count beside cloud keys would read as the same
      // kind of figure, and the Socials panel is where the audience belongs.
      detail: 'Bluesky · @lofi.bsky.social',
      status: 'connected',
      statusLabel: 'Connected',
      toggle: { checked: true, label: 'Enable LoFi on Bluesky' },
    });
    // Sync is real, and it is the one prominent action.
    expect(row.capabilities.primary).toBe('sync');
    expect(records['social:soc-1']).toMatchObject({ kind: 'social' });
  });

  it('reads a Reddit destination instead of the handle', () => {
    const { rows } = buildIntegrationDirectory(
      sources({ socialAccounts: [social({ platform: 'reddit', handle: 'u/docs', target: 'lofi' })] }),
    );

    const row = rows.find((entry) => entry.kind === 'social');
    expect(row?.detail).toBe('Reddit · r/lofi');
  });

  it('splits the four states across the directory\u2019s four', () => {
    const { rows } = buildIntegrationDirectory(
      sources({
        socialAccounts: [
          social({ id: 'a', status: 'connected' }),
          social({ id: 'b', status: 'needs_reauth', lastError: 'The token was revoked' }),
          social({ id: 'c', enabled: false }),
          social({ id: 'd', status: 'unchecked' }),
        ],
      }),
    );

    const socialRows = rows.filter((row) => row.kind === 'social');
    expect(socialRows.map((row) => [row.sourceId, row.status, row.statusLabel])).toEqual([
      ['a', 'connected', 'Connected'],
      // A refused credential is the red state, with the platform's own words kept.
      ['b', 'attention', 'Needs sign-in'],
      // Paused is *disabled*, not unconfigured: the user turned it off.
      ['c', 'disabled', 'Paused'],
      // Never called is *unconfigured*, which is the other end of the same axis.
      ['d', 'unconfigured', 'Not checked'],
    ]);
    expect(socialRows[1]?.statusReason).toBe('The token was revoked');
  });

  it('gives a paused account no switch-on claim it cannot keep', () => {
    const { rows } = buildIntegrationDirectory(sources({ socialAccounts: [social({ enabled: false })] }));

    // The switch is real and reads the stored flag; it is not hidden, because it is what turns sync back on.
    const row = rows.find((entry) => entry.kind === 'social');
    expect(row?.toggle).toEqual({ checked: false, label: 'Enable LoFi on Bluesky' });
  });

  it('keeps the account on the record, so the lightbox can inspect it', () => {
    const account = social({ lastError: 'boom' });
    const { records } = buildIntegrationDirectory(sources({ socialAccounts: [account] }));

    expect(records['social:soc-1']).toEqual({ kind: 'social', account });
  });
});

describe('buildIntegrationDirectory — the Craft suite', () => {
  /** One app row, as `GET /api/craft/apps` reports it. */
  function craftApp(overrides: Partial<CraftAppState> = {}): CraftAppState {
    return {
      id: 'photocraft',
      installed: true,
      cliPath: 'C:\\Program Files\\ArtCraft\\PhotoCraft\\photocraft-cli.exe',
      config: null,
      session: { state: 'idle', toolCount: 0 },
      bridgeAvailable: false,
      ...overrides,
    };
  }

  function craftResponse(apps: CraftAppState[], enabled = true): CraftAppsResponse {
    return { enabled, apps };
  }

  /** A stored config, complete enough for the row's decisions. */
  function config(overrides: Partial<CraftAppConfig> = {}): CraftAppConfig {
    return {
      id: 'photocraft',
      enabled: true,
      mode: 'headless',
      readRoots: [],
      writeRoots: [],
      paths: [],
      allowedTools: 'read-only',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      ...overrides,
    };
  }

  it('adds no rows at all when the read has not landed', () => {
    const { rows } = buildIntegrationDirectory(sources({ craft: undefined }));

    expect(rows.filter((row) => row.kind === 'craft')).toEqual([]);
  });

  it('draws every app the route lists, with its domain as the subtitle', () => {
    const { rows } = buildIntegrationDirectory(sources({ craft: craftResponse([craftApp({ config: config() })]) }));

    const row = rows.find((entry) => entry.id === 'craft:photocraft');
    expect(row).toMatchObject({ kind: 'craft', name: 'PhotoCraft', detail: 'Image · ArtCraft' });
  });

  it('says the integration is off rather than hiding the 17 rows', () => {
    const { rows } = buildIntegrationDirectory(sources({ craft: craftResponse([craftApp()], false) }));

    const row = rows.find((entry) => entry.id === 'craft:photocraft');
    expect(row?.status).toBe('disabled');
    expect(row?.statusLabel).toBe('Integration off');
    expect(row?.statusReason).toContain('LOFIAISTUDIO_CRAFT');
    // Nothing to connect, switch or edit while the flag is off.
    expect(row?.capabilities.primary).toBeUndefined();
    expect(row?.toggle).toBeUndefined();
  });

  it('separates "not installed" from "not enabled"', () => {
    const { rows } = buildIntegrationDirectory(
      sources({
        craft: craftResponse([
          craftApp({ installed: false, cliPath: undefined }),
          craftApp({ id: 'figcraft', config: config({ id: 'figcraft', enabled: false }) }),
        ]),
      }),
    );

    expect(rows.find((entry) => entry.id === 'craft:photocraft')?.statusLabel).toBe('Not installed');
    expect(rows.find((entry) => entry.id === 'craft:photocraft')?.status).toBe('unconfigured');
    expect(rows.find((entry) => entry.id === 'craft:figcraft')?.statusLabel).toBe('Not enabled');
    expect(rows.find((entry) => entry.id === 'craft:figcraft')?.status).toBe('disabled');
  });

  it('quotes the app when it refused to start', () => {
    const { rows } = buildIntegrationDirectory(
      sources({
        craft: craftResponse([
          craftApp({
            config: config(),
            session: { state: 'error', toolCount: 0, lastError: 'PhotoCraft exited with code 2.' },
          }),
        ]),
      }),
    );

    const row = rows.find((entry) => entry.id === 'craft:photocraft');
    expect(row?.status).toBe('attention');
    expect(row?.statusLabel).toBe('Will not start');
    expect(row?.statusReason).toBe('PhotoCraft exited with code 2.');
  });

  it('calls an enabled app with no session usable, because the first call opens one', () => {
    const { rows } = buildIntegrationDirectory(sources({ craft: craftResponse([craftApp({ config: config() })]) }));

    const row = rows.find((entry) => entry.id === 'craft:photocraft');
    expect(row).toMatchObject({ status: 'connected', statusLabel: 'Enabled' });
    expect(row?.capabilities.primary).toBe('connect');
  });

  it('offers disconnect once a session is up, and the switch either way', () => {
    const { rows } = buildIntegrationDirectory(
      sources({
        craft: craftResponse([
          craftApp({ config: config(), session: { state: 'ready', toolCount: 26, serverVersion: '0.22.0' } }),
        ]),
      }),
    );

    const row = rows.find((entry) => entry.id === 'craft:photocraft');
    expect(row?.statusLabel).toBe('Connected');
    expect(row?.capabilities.primary).toBe('disconnect');
    expect(row?.toggle).toEqual({ checked: true, label: 'Enable PhotoCraft' });
  });

  it('keeps the app on the record, so the editor reads the route’s own row', () => {
    const app = craftApp({ config: config() });
    const { records } = buildIntegrationDirectory(sources({ craft: craftResponse([app]) }));

    expect(records['craft:photocraft']).toEqual({ kind: 'craft', app });
  });

  it('counts a Craft row in the directory’s figures', () => {
    const { rows } = buildIntegrationDirectory(sources({ craft: craftResponse([craftApp({ config: config() })]) }));

    expect(integrationStats(rows).total).toBe(rows.length);
    expect(rows.filter((row) => row.kind === 'craft')).toHaveLength(1);
  });
});
