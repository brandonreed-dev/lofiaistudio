import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import type {
  CalendarSyncState,
  ChannelWithStatus,
  CloudProviderConfig,
  EmailAccountConfig,
  Integration,
  RuntimeStatus,
} from '@lofiaistudio/shared';
import { apiOk, http, installMsw } from '@/test/msw';
import { queryDefaults } from '@/lib/queryClient';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { axeViolations, describeViolations } from '@/test/axe';
import { IntegrationLightbox } from './IntegrationLightbox';

installMemoryStorage();

/**
 * The integration editor.
 *
 * The lightbox is opened through the store (`openDrawer('integration', rowId)`) and
 * `QuickDrawer` delegates to it, so this file renders it directly with a row id — the
 * delegation itself is pinned in `QuickDrawer.test.tsx`.
 *
 * The two things worth pinning here are the *honesty* rules: a kind with no editable
 * field gets a read-only footer, and a blank secret is never sent.
 */

const cloudProviders: CloudProviderConfig[] = [
  {
    id: 'openai',
    name: 'OpenAI',
    apiKey: 'sk-proj-12345678...9A42',
    baseUrl: 'https://api.openai.com/v1',
    supportedModalities: ['text'],
  },
];

const runtimes: RuntimeStatus[] = [
  { type: 'ollama', connected: true, endpoint: 'http://localhost:11434', version: '0.5.1', models: [] },
];

const accounts: EmailAccountConfig[] = [
  {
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
    syncEnabled: true,
    syncIntervalMinutes: 15,
    status: 'connected',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

const calendarSources: CalendarSyncState[] = [];

const channels: ChannelWithStatus[] = [
  {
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
  },
];

const integrations: Integration[] = [
  {
    id: 'int-1',
    name: 'Linear',
    category: 'tracker',
    status: 'connected',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

/** Every write the editor performs, so a test can assert the exact payload. */
const writes: { method: string; url: string; body: unknown }[] = [];

/** Clipboard writes, asserted for the "Copy config JSON" secret rule. */
const writeText = vi.fn(async () => undefined);
Object.assign(navigator, { clipboard: { writeText } });

installMsw(
  http.get('/api/cloud-providers', () => apiOk(cloudProviders)),
  http.get('/api/runtimes', () => apiOk(runtimes)),
  http.get('/api/inbox/accounts', () => apiOk(accounts)),
  http.get('/api/calendarEvents/sources', () => apiOk(calendarSources)),
  http.get('/api/channels', () => apiOk({ channels })),
  http.get('/api/social/accounts', () => apiOk([])),
  http.get('/api/integrations', () => apiOk(integrations)),
  http.put('/api/cloud-providers/:id', async ({ params, request }) => {
    writes.push({ method: 'PUT', url: `/api/cloud-providers/${String(params.id)}`, body: await request.json() });
    return apiOk({ id: String(params.id) });
  }),
  http.put('/api/inbox/accounts/:id', async ({ params, request }) => {
    writes.push({ method: 'PUT', url: `/api/inbox/accounts/${String(params.id)}`, body: await request.json() });
    return apiOk({ id: String(params.id) });
  }),
  http.put('/api/channels/:id', async ({ params, request }) => {
    writes.push({ method: 'PUT', url: `/api/channels/${String(params.id)}`, body: await request.json() });
    return apiOk(channels[0]);
  }),
  http.put('/api/integrations/:id', async ({ params, request }) => {
    writes.push({ method: 'PUT', url: `/api/integrations/${String(params.id)}`, body: await request.json() });
    return apiOk(integrations[0]);
  }),
);

function renderLightbox(rowId: string | null, tab: 'credentials' | 'sync' = 'credentials') {
  const client = new QueryClient({ defaultOptions: { queries: { ...queryDefaults, retry: false } } });
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <MemoryRouter>{children}</MemoryRouter>
    </QueryClientProvider>
  );
  return render(
    <Wrapper>
      <IntegrationLightbox rowId={rowId} tab={tab} onTabChange={() => {}} onClose={() => {}} />
    </Wrapper>,
  );
}

beforeEach(() => {
  writes.length = 0;
  writeText.mockClear();
});

describe('IntegrationLightbox — the picker', () => {
  it('opens the source picker when there is no row yet', async () => {
    renderLightbox(null);

    expect(await screen.findByText('What do you want to connect?')).toBeDefined();
    // The twelve providers the Studio ships a catalogue for.
    expect(screen.getByText('Anthropic')).toBeDefined();
    expect(screen.getByText('OpenRouter')).toBeDefined();
    expect(screen.getByText('OpenCode Go')).toBeDefined();
    expect(screen.getByText('Cline')).toBeDefined();
    // The two without an adapter are named, not offered: a key field would lead nowhere.
    expect(screen.getByText(/No adapter yet: Replicate, Fal\.ai/)).toBeDefined();
    // And the four kinds that are set up where their sign-in lives.
    expect(screen.getByText('Mailbox')).toBeDefined();
    expect(screen.getByText('Chat relay')).toBeDefined();
  });

  it('opens the credentials form for a provider it picked', async () => {
    renderLightbox(null);

    fireEvent.click(await screen.findByText('Anthropic'));

    expect(await screen.findByLabelText('API key')).toBeDefined();
    expect(screen.getByText('Credentials & Endpoints')).toBeDefined();
  });
});

describe('IntegrationLightbox — the tabs a kind really has', () => {
  it('gives a cloud provider one tab, because it has no sync fields', async () => {
    renderLightbox('cloud:openai');

    expect(await screen.findByLabelText('API key')).toBeDefined();
    expect(screen.getByText('Credentials & Endpoints')).toBeDefined();
    expect(screen.queryByText('Sync Settings & Relay Rules')).toBeNull();
  });

  it('gives a mailbox both tabs, and the sync tab carries its real fields', async () => {
    renderLightbox('account:acct-1', 'sync');

    expect(await screen.findByLabelText('Poll interval (minutes)')).toBeDefined();
    expect(screen.getByRole('switch', { name: 'Keep this mailbox in sync' })).toBeDefined();
    expect(screen.getByText('Credentials & Endpoints')).toBeDefined();
  });

  it('gives a relay both tabs, with its behaviour and enable flag', async () => {
    renderLightbox('channel:chan-1', 'sync');

    expect(await screen.findByRole('switch', { name: 'Relay enabled' })).toBeDefined();
    expect(screen.getByLabelText('Behaviour')).toBeDefined();
  });
});

describe('IntegrationLightbox — read-only kinds say so', () => {
  it('shows a runtime as an inspector, with no save', async () => {
    renderLightbox('runtime:ollama');

    expect(await screen.findByText('http://localhost:11434')).toBeDefined();
    expect(screen.getByText(/Read-only: this source has no field to edit here/)).toBeDefined();
    expect(screen.getByRole('button', { name: 'Save changes' }).hasAttribute('disabled')).toBe(true);
  });

  it('shows a built-in calendar as an inspector too', async () => {
    renderLightbox('calendar:local');

    expect(await screen.findByText(/Built-in calendars are local/)).toBeDefined();
    expect(screen.getByRole('button', { name: 'Save changes' }).hasAttribute('disabled')).toBe(true);
  });
});

describe('IntegrationLightbox — the payload', () => {
  it('will not save a provider with no key, and says why', async () => {
    renderLightbox('cloud:anthropic');

    expect(await screen.findByText(/Enter an API key to connect this provider/)).toBeDefined();
    expect(screen.getByRole('button', { name: 'Save changes' }).hasAttribute('disabled')).toBe(true);
  });

  it('sends only a typed key, never the stored mask', async () => {
    renderLightbox('cloud:openai');
    const keyField = await screen.findByLabelText('API key');

    fireEvent.change(keyField, { target: { value: 'sk-new-key' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]?.body).toMatchObject({ apiKey: 'sk-new-key', baseUrl: 'https://api.openai.com/v1' });
  });

  it('never sends a blank mail password, because the server merges the patch', async () => {
    renderLightbox('account:acct-1');
    const label = await screen.findByLabelText('Display label');

    fireEvent.change(label, { target: { value: 'Renamed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]?.body).toEqual({ label: 'Renamed' });
    expect(JSON.stringify(writes[0]?.body)).not.toContain('stored-imap-password');
  });

  it('saves a relay’s behaviour and enable flag', async () => {
    renderLightbox('channel:chan-1', 'sync');

    fireEvent.change(await screen.findByLabelText('Behaviour'), { target: { value: 'readonly' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]?.body).toEqual({ behavior: 'readonly', enabled: true });
  });

  it('marks a dirty draft, and saves it with Ctrl+S', async () => {
    renderLightbox('third-party:int-1');

    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Linear (EU)' } });
    expect(screen.getByText('● Unsaved changes')).toBeDefined();

    fireEvent.keyDown(document, { key: 's', ctrlKey: true });
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]).toMatchObject({ url: '/api/integrations/int-1', body: { name: 'Linear (EU)' } });
  });

  it('blocks a save whose config is not valid JSON', async () => {
    renderLightbox('third-party:int-1');

    fireEvent.change(await screen.findByLabelText('Config (JSON)'), { target: { value: '{ not json }' } });

    expect(screen.getByText(/Config must be valid JSON/)).toBeDefined();
    expect(screen.getByRole('button', { name: 'Save changes' }).hasAttribute('disabled')).toBe(true);
  });

  it('copies a config with the secrets stripped', async () => {
    renderLightbox('cloud:openai');
    await screen.findByLabelText('API key');

    fireEvent.click(screen.getByRole('button', { name: 'Copy config JSON' }));

    await waitFor(() => expect(writeText).toHaveBeenCalled());
    const copied = String(writeText.mock.calls[0]?.[0]);
    expect(copied).not.toContain('sk-proj-12345678...9A42');
    expect(copied).toContain('https://api.openai.com/v1');
  });
});

describe('IntegrationLightbox — the guard and a11y', () => {
  it('asks before throwing away unsaved edits', async () => {
    renderLightbox('third-party:int-1');

    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Changed' } });
    fireEvent.keyDown(document, { key: 'Escape' });

    expect(await screen.findByText('Discard changes?')).toBeDefined();
  });

  it('has no accessibility violations', async () => {
    renderLightbox('account:acct-1');
    await screen.findByLabelText('Display label');

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
