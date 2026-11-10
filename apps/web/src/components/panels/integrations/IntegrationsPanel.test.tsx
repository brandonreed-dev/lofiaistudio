import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import type {
  CalendarSyncState,
  ChannelWithStatus,
  CloudProviderConfig,
  CraftAppConfig,
  CraftAppsResponse,
  EmailAccountConfig,
  Integration,
  RuntimeStatus,
  SocialAccount,
} from '@lofiaistudio/shared';
import { apiOk, http, installMsw } from '@/test/msw';
import { queryDefaults } from '@/lib/queryClient';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { useIntegrationsStore } from '@/stores/integrationsStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { axeViolations, describeViolations } from '@/test/axe';
import { IntegrationsPanel } from './IntegrationsPanel';

installMemoryStorage();

/**
 * The Integrations panel.
 *
 * The wire is MSW's, so the six reads the directory merges are the real contract —
 * a panel that quietly stopped asking for one of them would fail here rather than
 * render an empty category. The store is the real one, because the pills, the
 * filter bar and the layout toggle are its consumers.
 */

const cloudProviders: CloudProviderConfig[] = [
  { id: 'openai', name: 'OpenAI', apiKey: 'sk-proj-12345678...9A42', supportedModalities: ['text'] },
];

const runtimes: RuntimeStatus[] = [
  { type: 'ollama', connected: true, endpoint: 'http://localhost:11434', models: [] },
  { type: 'comfyui', connected: false, endpoint: 'http://localhost:8188', models: [] },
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

const calendarSources: CalendarSyncState[] = [
  {
    id: 'acct-1',
    accountId: 'acct-1',
    provider: 'caldav',
    connected: true,
    providerCalendarName: 'Work',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

const channels: ChannelWithStatus[] = [
  {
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

/**
 * One social account, in the state the Socials panel would leave it: connected, and
 * switchable. It is here so the seventh kind has a row the panel-level tests can act on.
 */
const socialAccounts: SocialAccount[] = [
  {
    id: 'soc-1',
    platform: 'bluesky',
    name: 'LoFi on Bluesky',
    handle: '@lofi.bsky.social',
    enabled: true,
    status: 'connected',
    followersCount: 1240,
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
  } as SocialAccount,
];

/** Every call the panel makes, recorded so a test can assert what it sent. */
const calls: { method: string; url: string; body: unknown }[] = [];

/** A stored Craft config, as the route reports it. */
function craftConfig(id: CraftAppConfig['id'], overrides: Partial<CraftAppConfig> = {}): CraftAppConfig {
  return {
    id,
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

/**
 * The Craft suite: one enabled app with no session, and one that is not installed.
 *
 * Two rows is enough to prove the eighth source is wired *and* that the states are distinct — a
 * panel that rendered both as "Connected" would pass a one-row test.
 */
const craftApps: CraftAppsResponse = {
  enabled: true,
  apps: [
    {
      id: 'photocraft',
      installed: true,
      cliPath: 'C:\\Program Files\\ArtCraft\\PhotoCraft\\photocraft-cli.exe',
      config: craftConfig('photocraft'),
      session: { state: 'idle', toolCount: 0 },
      bridgeAvailable: true,
    },
    {
      id: 'figcraft',
      installed: false,
      config: null,
      session: { state: 'idle', toolCount: 0 },
      bridgeAvailable: false,
    },
  ],
};

function handlers() {
  return [
    http.get('/api/cloud-providers', () => apiOk(cloudProviders)),
    http.get('/api/runtimes', () => apiOk(runtimes)),
    http.get('/api/inbox/accounts', () => apiOk(accounts)),
    http.get('/api/calendarEvents/sources', () => apiOk(calendarSources)),
    http.get('/api/channels', () => apiOk({ channels })),
    http.get('/api/social/accounts', () => apiOk(socialAccounts)),
    http.get('/api/integrations', () => apiOk(integrations)),
    http.get('/api/craft/apps', () => apiOk(craftApps)),
    http.post('/api/craft/apps/:id/connect', ({ params }) => {
      calls.push({ method: 'POST', url: `/api/craft/apps/${String(params.id)}/connect`, body: null });
      return apiOk({ ...craftApps.apps[0], session: { state: 'ready', toolCount: 26 } });
    }),
    http.post('/api/craft/apps/:id/disconnect', ({ params }) => {
      calls.push({ method: 'POST', url: `/api/craft/apps/${String(params.id)}/disconnect`, body: null });
      return apiOk(craftApps.apps[0]);
    }),
    http.post('/api/cloud-providers/:id/validate', ({ params }) => {
      calls.push({ method: 'POST', url: `/api/cloud-providers/${String(params.id)}/validate`, body: null });
      return apiOk({ valid: true });
    }),
    http.post('/api/runtimes/connect', () => {
      calls.push({ method: 'POST', url: '/api/runtimes/connect', body: null });
      return apiOk(runtimes);
    }),
    http.put('/api/channels/:id', async ({ params, request }) => {
      calls.push({
        method: 'PUT',
        url: `/api/channels/${String(params.id)}`,
        body: await request.json(),
      });
      return apiOk(channels[0]);
    }),
    http.put('/api/cloud-providers/:id', async ({ params, request }) => {
      calls.push({
        method: 'PUT',
        url: `/api/cloud-providers/${String(params.id)}`,
        body: await request.json(),
      });
      return apiOk({ id: String(params.id) });
    }),
    http.post('/api/social/accounts/:id/sync', ({ params }) => {
      calls.push({ method: 'POST', url: `/api/social/accounts/${String(params.id)}/sync`, body: null });
      return apiOk({ accountId: String(params.id), ok: true, newInbound: 2 });
    }),
    http.put('/api/social/accounts/:id', async ({ params, request }) => {
      calls.push({
        method: 'PUT',
        url: `/api/social/accounts/${String(params.id)}`,
        body: await request.json(),
      });
      return apiOk({ ...socialAccounts[0], enabled: false });
    }),
  ];
}

installMsw(...handlers());

function makeWrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { ...queryDefaults, retry: false } } });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <MemoryRouter>{children}</MemoryRouter>
    </QueryClientProvider>
  );
}

/** Renders the current path, so a jump to another panel can be asserted. */
function LocationProbe() {
  const location = useLocation();
  return <span data-testid="location">{location.pathname}</span>;
}

function renderPanel() {
  const Wrapper = makeWrapper();
  return render(
    <Wrapper>
      <IntegrationsPanel />
      <LocationProbe />
    </Wrapper>,
  );
}

beforeEach(() => {
  calls.length = 0;
  useIntegrationsStore.setState({ view: 'grid', category: 'all', search: '', status: 'all', sort: 'name' });
  useOrchestrationStore.setState({ drawerKind: null, drawerEntityId: null, drawerTab: 'overview', toasts: [] });
});

/**
 * Wait until every source has landed.
 *
 * The catalogue's cloud rows render from the shared constant *before* the stored
 * configs arrive, so "the card exists" is not the same as "the data arrived" — a
 * test that asserted on a key's state at that moment would be racing the query.
 */
async function ready() {
  await waitFor(() => {
    expect(screen.getByTestId('integration-card-cloud:openai').textContent).toContain('Key stored');
    expect(screen.getByTestId('integration-card-runtime:ollama')).toBeDefined();
    expect(screen.getByTestId('integration-card-account:acct-1')).toBeDefined();
    expect(screen.getByTestId('integration-card-channel:chan-1')).toBeDefined();
    expect(screen.getByTestId('integration-card-third-party:int-1')).toBeDefined();
    expect(screen.getByTestId('integration-card-calendar:acct-1')).toBeDefined();
  });
}

describe('IntegrationsPanel — the directory', () => {
  it('renders a row for every source it claims to read', async () => {
    renderPanel();
    await ready();

    // Cloud (9 catalogue providers), 2 runtimes, 1 account, 2 built-in calendars + 1
    // account calendar, 1 channel, 1 integration.
    expect(screen.getByTestId('integration-card-cloud:openai')).toBeDefined();
    expect(screen.getByTestId('integration-card-runtime:ollama')).toBeDefined();
    expect(screen.getByTestId('integration-card-runtime:comfyui')).toBeDefined();
    expect(screen.getByTestId('integration-card-account:acct-1')).toBeDefined();
    expect(screen.getByTestId('integration-card-calendar:local')).toBeDefined();
    expect(screen.getByTestId('integration-card-calendar:acct-1')).toBeDefined();
    expect(screen.getByTestId('integration-card-channel:chan-1')).toBeDefined();
    expect(screen.getByTestId('integration-card-third-party:int-1')).toBeDefined();
  });

  it('shows an offline runtime as needing attention, with the endpoint it tried', async () => {
    renderPanel();
    await ready();
    const card = screen.getByTestId('integration-card-runtime:comfyui');

    expect(card.textContent).toContain('Offline');
    expect(card.textContent).toContain('http://localhost:8188');
  });

  it('filters by category pill', async () => {
    renderPanel();
    await ready();

    fireEvent.click(screen.getByRole('button', { name: /Chat & Relays/ }));

    expect(screen.getByTestId('integration-card-channel:chan-1')).toBeDefined();
    expect(screen.queryByTestId('integration-card-runtime:ollama')).toBeNull();
  });

  it('filters by search', async () => {
    renderPanel();
    await ready();

    fireEvent.change(screen.getByPlaceholderText(/Filter integrations/), { target: { value: 'linear' } });

    expect(screen.getByTestId('integration-card-third-party:int-1')).toBeDefined();
    expect(screen.queryByTestId('integration-card-runtime:ollama')).toBeNull();
  });

  it('filters by derived status', async () => {
    renderPanel();
    await ready();

    fireEvent.change(screen.getByLabelText('Filter by status'), { target: { value: 'attention' } });

    expect(screen.getByTestId('integration-card-runtime:comfyui')).toBeDefined();
    expect(screen.queryByTestId('integration-card-runtime:ollama')).toBeNull();
  });

  it('switches between the grid and the list', async () => {
    renderPanel();
    await ready();

    fireEvent.click(screen.getByRole('button', { name: 'List layout' }));

    expect(screen.getByTestId('integration-row-runtime:ollama')).toBeDefined();
    expect(screen.queryByTestId('integration-card-runtime:ollama')).toBeNull();
  });
});

describe('IntegrationsPanel — the actions', () => {
  it('offers a provider with no key no validation, and a stored key one', async () => {
    renderPanel();
    await ready();
    const openai = screen.getByTestId('integration-card-cloud:openai');
    const anthropic = screen.getByTestId('integration-card-cloud:anthropic');

    expect(openai.textContent).toContain('Validate');
    expect(anthropic.textContent).not.toContain('Validate');
    expect(anthropic.textContent).toContain('No key');
  });

  it('validates a stored key against the provider endpoint', async () => {
    renderPanel();
    await ready();

    const openai = screen.getByTestId('integration-card-cloud:openai');
    fireEvent.click(openai.querySelector('button:not([aria-label])')!);
    await waitFor(() => expect(calls).toHaveLength(1));

    expect(calls[0]?.url).toBe('/api/cloud-providers/openai/validate');
    await waitFor(() => expect(openai.textContent).toContain('Key valid'));
  });

  it('writes a channel switch, because that flag really exists', async () => {
    renderPanel();
    await ready();

    fireEvent.click(screen.getByRole('switch', { name: 'Enable Ops bot' }));
    await waitFor(() => expect(calls).toHaveLength(1));

    expect(calls[0]).toMatchObject({ method: 'PUT', url: '/api/channels/chan-1', body: { enabled: false } });
  });

  it('syncs a social account and reports how much arrived', async () => {
    renderPanel();
    await ready();

    const card = screen.getByTestId('integration-card-social:soc-1');
    // The card's primary button is the one without an aria-label (the ⋯ menu has one).
    fireEvent.click(card.querySelector('button:not([aria-label])')!);
    await waitFor(() => expect(calls.some((call) => call.method === 'POST')).toBe(true));

    expect(calls.find((call) => call.method === 'POST')?.url).toBe('/api/social/accounts/soc-1/sync');
    // The count comes from the payload, so the row cannot claim a sync it did not see.
    await waitFor(() => expect(card.textContent).toContain('2 new items'));
  });

  it('jumps to the panel that owns the row, because a directory cannot be one', async () => {
    renderPanel();
    await ready();

    // The action is offered only for a kind with a home, and it goes through `pathForView`, so a
    // route rename cannot leave it pointing at a dead path.
    // Radix opens the menu on `pointerdown`, not on `click`.
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Actions for LoFi on Bluesky' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /Open in Socials/ }));

    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/socials'));
  });

  it('offers no jump on a kind that has no panel of its own', async () => {
    renderPanel();
    await ready();

    fireEvent.click(screen.getByRole('button', { name: 'Actions for Ollama' }));

    // A runtime is managed by the Servers page, which is not one of the routed panels this row can
    // hand off to — so the menu says nothing rather than naming a destination it cannot reach.
    expect(screen.queryByRole('menuitem', { name: /Open in/ })).toBeNull();
  });

  it('writes the social switch, which is the flag the sync pass reads', async () => {
    renderPanel();
    await ready();

    fireEvent.click(screen.getByRole('switch', { name: 'Enable LoFi on Bluesky' }));
    await waitFor(() => expect(calls).toHaveLength(1));

    expect(calls[0]).toMatchObject({
      method: 'PUT',
      url: '/api/social/accounts/soc-1',
      body: { enabled: false },
    });
  });

  it('offers a switch on a keyed cloud provider, and none on a runtime', async () => {
    renderPanel();
    await ready();

    expect(screen.getByTestId('integration-card-runtime:ollama').querySelector('[role="switch"]')).toBeNull();
    // Cloud gained a real switch with `CloudProviderConfig.enabled`: OpenAI has a stored key, so
    // turning it off removes it from the adapter registry.
    expect(screen.getByTestId('integration-card-cloud:openai').querySelector('[role="switch"]')).not.toBeNull();
    // The four that have one: cloud, relay, social account and third-party integration. A social
    // account's `enabled` is the flag `dueAccounts` reads, so it is a real switch too.
    expect(screen.getByTestId('integration-card-social:soc-1').querySelector('[role="switch"]')).not.toBeNull();
    // Five since the Craft suite joined: an app's `enabled` is what `agentApps()` reads, so the
    // switch decides whether a chat may call it — a real flag, not a hidden row. The one that is not
    // installed (`figcraft`) has no switch, because there is nothing to enable.
    expect(screen.getByTestId('integration-card-craft:photocraft').querySelector('[role="switch"]')).not.toBeNull();
    expect(screen.getByTestId('integration-card-craft:figcraft').querySelector('[role="switch"]')).toBeNull();
    expect(screen.getAllByRole('switch')).toHaveLength(5);
  });

  it('writes the stored enabled flag when a cloud provider is switched off', async () => {
    renderPanel();
    await ready();

    fireEvent.click(screen.getByRole('switch', { name: 'Enable OpenAI' }));
    await waitFor(() => expect(calls).toHaveLength(1));

    expect(calls[0]).toMatchObject({ method: 'PUT', url: '/api/cloud-providers/openai', body: { enabled: false } });
  });

  it('opens the editor on the row it was asked about', async () => {
    renderPanel();
    await ready();

    const card = screen.getByTestId('integration-card-account:acct-1');
    const buttons = card.querySelectorAll('button');
    fireEvent.click(buttons[buttons.length - 1]!);

    const state = useOrchestrationStore.getState();
    expect(state.drawerKind).toBe('integration');
    expect(state.drawerEntityId).toBe('account:acct-1');
    expect(state.drawerTab).toBe('credentials');
  });

  it('re-probes the runtimes and validates every stored key when asked to ping', async () => {
    renderPanel();
    await ready();

    fireEvent.click(screen.getByRole('button', { name: /Ping all connections/ }));
    await waitFor(() => expect(calls).toHaveLength(2));

    expect(calls.map((call) => call.url)).toEqual(['/api/runtimes/connect', '/api/cloud-providers/openai/validate']);
  });

  it('says which kind of empty it is when nothing matches', async () => {
    renderPanel();
    await ready();

    fireEvent.change(screen.getByPlaceholderText(/Filter integrations/), { target: { value: 'no such thing' } });

    expect(screen.getByText('Nothing matches these filters')).toBeDefined();
    expect(screen.queryByText('No integrations to show')).toBeNull();
  });

  it('has no accessibility violations', async () => {
    renderPanel();
    await ready();

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});

describe('IntegrationsPanel — the Craft suite', () => {
  it('is its own category, with a pill that counts its rows', async () => {
    renderPanel();
    await ready();

    const pill = screen.getByRole('button', { name: /Craft Suite \(ArtCraft\)/ });
    expect(pill.textContent).toContain('2');

    fireEvent.click(pill);

    expect(screen.getByText('PhotoCraft')).toBeDefined();
    expect(screen.getByText('FigCraft')).toBeDefined();
    // The other seven sources are filtered out, so a cloud provider is no longer on screen.
    expect(screen.queryByText('OpenAI')).toBeNull();
  });

  it('separates an app that is ready from one that is not installed', async () => {
    renderPanel();
    await ready();
    fireEvent.click(screen.getByRole('button', { name: /Craft Suite \(ArtCraft\)/ }));

    // Enabled with no session is usable — the first call opens one — so it is not "not connected".
    expect(screen.getByText('Enabled')).toBeDefined();
    expect(screen.getByText('Not installed')).toBeDefined();
  });

  it('connects an app from its card and reports the tool count', async () => {
    renderPanel();
    await ready();
    fireEvent.click(screen.getByRole('button', { name: /Craft Suite \(ArtCraft\)/ }));

    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]?.url).toBe('/api/craft/apps/photocraft/connect');
    // The count is the app's own answer, not a guess from the catalogue.
    await waitFor(() => expect(screen.getByText(/26 tools/)).toBeDefined());
  });

  it('has no accessibility violations with the Craft rows on screen', async () => {
    renderPanel();
    await ready();
    fireEvent.click(screen.getByRole('button', { name: /Craft Suite \(ArtCraft\)/ }));

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
