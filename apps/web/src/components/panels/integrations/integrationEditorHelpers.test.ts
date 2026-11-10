import { describe, expect, it } from 'vitest';
import type { ChannelWithStatus, CloudProviderConfig, EmailAccountConfig, Integration } from '@lofiaistudio/shared';
import {
  EMPTY_DRAFT,
  integrationCopyPayload,
  integrationDirty,
  integrationDraft,
  integrationPatch,
  integrationProblem,
  integrationSecretFields,
} from './integrationEditorHelpers';
import type { IntegrationDraft, IntegrationSourceRecord } from './types';

function cloud(overrides: Partial<CloudProviderConfig> = {}): IntegrationSourceRecord {
  return {
    kind: 'cloud',
    provider: { id: 'openai', name: 'OpenAI', supportedModalities: ['text'], ...overrides },
  };
}

function account(overrides: Partial<EmailAccountConfig> = {}): IntegrationSourceRecord {
  return {
    kind: 'account',
    account: {
      id: 'acct-1',
      provider: 'gmail',
      label: 'Work mail',
      email: 'brandon@example.com',
      imapHost: 'imap.gmail.com',
      imapPort: 993,
      imapSecurity: 'ssl',
      imapUsername: 'brandon@example.com',
      imapPassword: 'stored-imap-password',
      smtpHost: 'smtp.gmail.com',
      smtpPort: 587,
      smtpSecurity: 'starttls',
      smtpUsername: 'brandon@example.com',
      smtpPassword: 'stored-smtp-password',
      syncEnabled: true,
      syncIntervalMinutes: 15,
      status: 'connected',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      ...overrides,
    },
  };
}

function channel(overrides: Partial<ChannelWithStatus> = {}): IntegrationSourceRecord {
  return {
    kind: 'channel',
    channel: {
      id: 'chan-1',
      platform: 'telegram',
      name: 'Ops bot',
      workspace: '@lofi_bot',
      agentIds: [],
      behavior: 'approval',
      enabled: true,
      botToken: '123456789:AAHmasked',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      relay: { channelId: 'chan-1', phase: 'polling', attempts: 0 },
      pendingApprovals: 0,
      ...overrides,
    },
  };
}

function thirdParty(overrides: Partial<Integration> = {}): IntegrationSourceRecord {
  return {
    kind: 'third-party',
    integration: {
      id: 'int-1',
      name: 'Linear',
      category: 'tracker',
      status: 'connected',
      environment: 'production',
      clientSideID: 'client-abc',
      config: { workspace: 'acme' },
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      ...overrides,
    },
  };
}

describe('integrationDraft', () => {
  it('never seeds a draft with a stored secret', () => {
    expect(integrationDraft(cloud({ apiKey: 'sk-proj-12345678...9A42' })).apiKey).toBe('');
    expect(integrationDraft(channel()).botToken).toBe('');
    const accountDraft = integrationDraft(account());
    expect(accountDraft.account.imapPassword).toBe('');
    expect(accountDraft.account.smtpPassword).toBe('');
  });

  it('carries the non-secret fields across', () => {
    const draft = integrationDraft(cloud({ baseUrl: 'https://proxy.test/v1' }));
    expect(draft.baseUrl).toBe('https://proxy.test/v1');

    const accountDraft = integrationDraft(account());
    expect(accountDraft.account.imapHost).toBe('imap.gmail.com');
    expect(accountDraft.account.imapPort).toBe('993');
    expect(accountDraft.account.syncIntervalMinutes).toBe('15');

    const thirdPartyDraft = integrationDraft(thirdParty());
    expect(thirdPartyDraft.name).toBe('Linear');
    expect(JSON.parse(thirdPartyDraft.configJson)).toEqual({ workspace: 'acme' });
  });

  it('gives a runtime or calendar record the empty draft, because neither is editable', () => {
    const runtime: IntegrationSourceRecord = {
      kind: 'runtime',
      runtime: { type: 'ollama', connected: true, endpoint: 'http://localhost:11434', models: [] },
    };
    expect(integrationDraft(runtime)).toEqual(EMPTY_DRAFT);
  });
});

describe('integrationPatch', () => {
  it('omits a blank cloud key, so saving a base URL cannot erase it', () => {
    const record = cloud({ apiKey: 'sk-proj-12345678...9A42' });
    const draft: IntegrationDraft = { ...integrationDraft(record), baseUrl: 'https://proxy.test/v1' };
    const patch = integrationPatch(record, draft);

    expect(patch).not.toHaveProperty('apiKey');
    expect(patch.baseUrl).toBe('https://proxy.test/v1');
  });

  it('sends a cloud key only when one was typed', () => {
    const patch = integrationPatch(cloud(), { ...integrationDraft(cloud()), apiKey: '  sk-new  ' });
    expect(patch.apiKey).toBe('sk-new');
  });

  it('never sends a blank mail password — the server merges the patch', () => {
    const record = account();
    const draft = integrationDraft(record);
    draft.account.label = 'Renamed';
    const patch = integrationPatch(record, draft);

    expect(patch.label).toBe('Renamed');
    expect(patch).not.toHaveProperty('imapPassword');
    expect(patch).not.toHaveProperty('smtpPassword');
  });

  it('sends a mail password when the user typed one', () => {
    const record = account();
    const draft = integrationDraft(record);
    draft.account.imapPassword = 'new-password';
    expect(integrationPatch(record, draft).imapPassword).toBe('new-password');
  });

  it('diffs the account’s non-secret fields rather than rewriting them', () => {
    const record = account();
    const draft = integrationDraft(record);
    draft.account.imapPort = '143';
    draft.account.imapSecurity = 'starttls';
    const patch = integrationPatch(record, draft);

    expect(patch.imapPort).toBe(143);
    expect(patch.imapSecurity).toBe('starttls');
    // Untouched fields stay out of the patch entirely.
    expect(patch).not.toHaveProperty('email');
    expect(patch).not.toHaveProperty('smtpHost');
  });

  it('sends a channel’s switch and behaviour, and a token only when typed', () => {
    const record = channel();
    const draft = integrationDraft(record);
    draft.enabled = false;
    draft.behavior = 'readonly';
    expect(integrationPatch(record, draft)).toEqual({ behavior: 'readonly', enabled: false });
  });

  it('parses a third-party config, and sends only what changed', () => {
    const record = thirdParty();
    const draft = integrationDraft(record);
    draft.status = 'disconnected';
    draft.configJson = '{ "workspace": "other" }';
    const patch = integrationPatch(record, draft);

    expect(patch.status).toBe('disconnected');
    expect(patch.config).toEqual({ workspace: 'other' });
    // `name` is always carried: a first save creates the row, and the create schema
    // requires one. The fields that are merely *unchanged* stay out.
    expect(patch.name).toBe('Linear');
    expect(patch).not.toHaveProperty('environment');
    expect(patch).not.toHaveProperty('clientSideID');
  });

  it('returns an empty patch for a runtime or calendar row', () => {
    const runtime: IntegrationSourceRecord = {
      kind: 'runtime',
      runtime: { type: 'ollama', connected: true, endpoint: 'http://localhost:11434', models: [] },
    };
    expect(integrationPatch(runtime, EMPTY_DRAFT)).toEqual({});
  });

  it('does not throw on a half-typed config, because the patch runs during render', () => {
    const record = thirdParty();
    const draft = integrationDraft(record);
    draft.configJson = '{ "workspace": ';

    // `integrationDirty` calls this during render, so a throw here would take the
    // whole editor down rather than showing the problem message.
    expect(() => integrationPatch(record, draft)).not.toThrow();
    expect(integrationPatch(record, draft)).not.toHaveProperty('config');
    // Still *dirty* — there is an edit to lose — just not saveable.
    expect(integrationDirty(record, draft)).toBe(true);
  });
});

describe('integrationProblem', () => {
  it('requires a key for a provider that has none', () => {
    expect(integrationProblem(cloud(), integrationDraft(cloud()))).toMatch(/api key/i);
    expect(integrationProblem(cloud({ apiKey: 'stored' }), integrationDraft(cloud()))).toBeUndefined();
  });

  it('requires the account’s hosts and a whole-minute interval', () => {
    const record = account();
    const draft = integrationDraft(record);
    expect(integrationProblem(record, draft)).toBeUndefined();

    draft.account.imapHost = '  ';
    expect(integrationProblem(record, draft)).toMatch(/imap host/i);

    draft.account.imapHost = 'imap.gmail.com';
    draft.account.imapPort = '0';
    expect(integrationProblem(record, draft)).toMatch(/imap port/i);

    draft.account.imapPort = '993';
    draft.account.syncIntervalMinutes = '2.5';
    expect(integrationProblem(record, draft)).toMatch(/sync interval/i);
  });

  it('requires a name and valid JSON for a third-party integration', () => {
    const record = thirdParty();
    const draft = integrationDraft(record);

    draft.name = '';
    expect(integrationProblem(record, draft)).toMatch(/name/i);

    draft.name = 'Linear';
    draft.configJson = '{ not json }';
    expect(integrationProblem(record, draft)).toMatch(/valid json/i);
  });
});

describe('integrationDirty', () => {
  it('is false for an untouched draft', () => {
    for (const record of [cloud(), account(), channel(), thirdParty()]) {
      expect(integrationDirty(record, integrationDraft(record))).toBe(false);
    }
  });

  it('is true once a real field changes', () => {
    const record = cloud();
    const draft = integrationDraft(record);
    draft.baseUrl = 'https://proxy.test/v1';
    expect(integrationDirty(record, draft)).toBe(true);
  });

  it('is not fooled by typing then clearing a secret', () => {
    const record = channel();
    const draft = integrationDraft(record);
    draft.botToken = 'typed';
    expect(integrationDirty(record, draft)).toBe(true);
    draft.botToken = '';
    expect(integrationDirty(record, draft)).toBe(false);
  });
});

describe('integrationSecretFields', () => {
  it('names the fields that must never leave the client', () => {
    expect(integrationSecretFields(cloud())).toEqual(['apiKey']);
    expect(integrationSecretFields(channel())).toEqual(['botToken']);
    expect(integrationSecretFields(account())).toContain('imapPassword');
    expect(integrationSecretFields(account())).toContain('oauthRefreshToken');
    expect(integrationSecretFields(thirdParty())).toEqual([]);
  });
});

describe('integrationCopyPayload', () => {
  it('strips every secret from the record it copies', () => {
    const payload = integrationCopyPayload(account());
    const serialized = JSON.stringify(payload);

    expect(serialized).not.toContain('stored-imap-password');
    expect(serialized).not.toContain('stored-smtp-password');
    expect(payload.imapHost).toBe('imap.gmail.com');
  });

  it('strips a cloud key and a bot token', () => {
    expect(integrationCopyPayload(cloud({ apiKey: 'sk-proj-12345678...9A42' }))).not.toHaveProperty('apiKey');
    expect(integrationCopyPayload(channel())).not.toHaveProperty('botToken');
  });

  it('returns the record’s own fields, not the wrapper', () => {
    const payload = integrationCopyPayload(thirdParty());
    expect(payload).not.toHaveProperty('kind');
    expect(payload.name).toBe('Linear');
  });
});

describe('the Craft draft and its patch', () => {
  /**
   * A Craft record with a stored config, as the route reports one.
   *
   * `stored` defaults to a saved row so the ordinary case is "this app is configured"; pass `null`
   * for the never-set-up case. `cadcraft` is the app with **no** grant flag at all.
   */
  function craft(
    id: 'photocraft' | 'soundcraft' | 'pdfcraft' | 'cadcraft' = 'photocraft',
    stored: Record<string, unknown> | null = {},
  ): IntegrationSourceRecord {
    return {
      kind: 'craft',
      app: {
        id,
        installed: true,
        cliPath: 'C:/Program Files/ArtCraft/photocraft-cli.exe',
        config:
          stored === null
            ? null
            : {
                id,
                enabled: true,
                mode: 'headless',
                readRoots: [],
                writeRoots: [],
                paths: [],
                allowedTools: 'read-only',
                createdAt: '2026-01-01T00:00:00.000Z',
                updatedAt: '2026-01-01T00:00:00.000Z',
                ...stored,
              },
        session: { state: 'ready', toolCount: 2 },
        bridgeAvailable: false,
      },
    } as IntegrationSourceRecord;
  }

  it('folds a stored list into one folder per line', () => {
    const draft = integrationDraft(craft('soundcraft', { readRoots: ['C:/a', 'D:/b'] }));

    expect(draft.craft.readRoots).toBe(['C:/a', 'D:/b'].join('\n'));
    expect(draft.craft.mode).toBe('headless');
    expect(draft.craft.allowedTools).toBe('read-only');
  });

  it('starts a never-configured app from an explicit headless default, never "attach"', () => {
    // VectorCraft and LightCraft attach to the open desktop app unless told otherwise, so the draft
    // has to say headless rather than leave the field blank and let the CLI decide.
    const draft = integrationDraft(craft('photocraft', null));

    expect(draft.craft.mode).toBe('headless');
    expect(draft.craft.enabled).toBe(false);
    expect(draft.craft.allowedTools).toBe('read-only');
  });

  it('splits a repeatable field into a list, and trims blanks away', () => {
    const draft = integrationDraft(craft('soundcraft'));
    const patched: IntegrationDraft = {
      ...draft,
      craft: { ...draft.craft, readRoots: ['  C:/a ', '', 'D:/b'].join('\n') },
    };

    const patch = integrationPatch(craft('soundcraft'), patched);

    expect(patch['readRoots']).toEqual(['C:/a', 'D:/b']);
    // `mode` and `enabled` are always explicit, whatever else changed.
    expect(patch).toMatchObject({ enabled: true, mode: 'headless', allowedTools: 'read-only' });
  });

  it('omits every field the app has no flag for', () => {
    // CADCraft takes no folder grant at all; a draft carrying them must not send them.
    const draft = integrationDraft(craft('cadcraft'));

    const patch = integrationPatch(craft('cadcraft'), {
      ...draft,
      craft: { ...draft.craft, readRoots: 'C:/a', paths: 'C:/b', workdir: 'C:/c' },
    });

    expect(patch).not.toHaveProperty('readRoots');
    expect(patch).not.toHaveProperty('paths');
    expect(patch).not.toHaveProperty('workdir');
  });

  it('never emits a mode the app has no bridge for', () => {
    const draft = integrationDraft(craft('pdfcraft'));

    const problem = integrationProblem(craft('pdfcraft'), {
      ...draft,
      craft: { ...draft.craft, mode: 'bridge' },
    });

    // The shared validator's own words, so the form and the route refuse with one sentence.
    expect(problem).toMatch(/has no bridge mode/);
  });

  it('names the field a bad folder is in, using the same rule the route applies', () => {
    const draft = integrationDraft(craft('soundcraft'));

    const problem = integrationProblem(craft('soundcraft'), {
      ...draft,
      craft: { ...draft.craft, readRoots: 'C:/a\n../etc' },
    });

    // `craftAppConfigProblem` runs first and names the record's field id, which is what the route's
    // 400 says too; the per-field pass exists for the message that only the panel can word.
    expect(problem).toMatch(/^readRoots:/);
    expect(problem).toContain('..');
  });

  it('is not dirty until a field actually changes', () => {
    const record = craft('photocraft', { readRoots: ['C:/a'] });

    expect(integrationDirty(record, integrationDraft(record))).toBe(false);
  });

  it('copies the app row, grants and all, because a folder is not a secret', () => {
    const payload = integrationCopyPayload(craft('soundcraft', { readRoots: ['C:/a'] }));

    expect(payload).not.toHaveProperty('kind');
    expect(payload['config']).toMatchObject({ readRoots: ['C:/a'] });
  });
});
