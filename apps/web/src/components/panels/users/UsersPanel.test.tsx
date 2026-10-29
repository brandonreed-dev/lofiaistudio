import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type {
  ActivityEvent,
  ApiTokenSummary,
  Organization,
  RoleDefinition,
  SecurityPolicy,
  User,
} from '@lofiaistudio/shared';
import { DEFAULT_SECURITY_POLICY, defaultRolePermissions } from '@lofiaistudio/shared';
import { apiOk, http, installMsw } from '@/test/msw';
import { queryDefaults } from '@/lib/queryClient';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { axeViolations, describeViolations } from '@/test/axe';
import { UsersPanel } from './UsersPanel';

installMemoryStorage();

/**
 * Harness for the Users console.
 *
 * The wire is MSW, so the real `api()` client and the real query cache run — which
 * matters here because the panel reads six endpoints and derives every figure from
 * them. The toast sink and the confirm dialog are stubbed, because the assertions are
 * about what the panel asks for and what it derives.
 */
const h = vi.hoisted(() => ({ pushToast: vi.fn() }));

vi.mock('@/stores/orchestrationStore', () => {
  const store = { pushToast: h.pushToast, toasts: [] };
  return {
    useOrchestrationStore: Object.assign(
      (selector?: (state: typeof store) => unknown) => (selector ? selector(store) : store),
      { getState: () => store },
    ),
  };
});

vi.mock('@/components/ui/dialog', () => ({
  triggerDownload: vi.fn(),
  useAppDialog: () => ({ dialog: null, info: vi.fn(), prompt: vi.fn(), confirm: vi.fn(async () => true) }),
}));

const NOW = new Date().toISOString();

function user(overrides: Partial<User> & Pick<User, 'id'>): User {
  return {
    email: `${overrides.id}@example.com`,
    name: overrides.id,
    role: 'member',
    status: 'active',
    provider: 'local',
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

const OWNER = user({ id: 'u1', name: 'Ada Owner', role: 'owner', email: 'ada@example.com' });
const ADMIN = user({ id: 'u2', name: 'Bea Admin', role: 'admin' });
const MEMBER = user({ id: 'u3', name: 'Cara Member' });

const ORGANIZATIONS: Organization[] = [
  {
    id: 'o1',
    name: 'Internal',
    slug: 'internal',
    createdBy: 'u1',
    memberCount: 1,
    status: 'active',
    createdAt: NOW,
    updatedAt: NOW,
  },
];

const MEMBERSHIPS = [
  { id: 'm1', orgId: 'o1', userId: 'u1', role: 'owner' as const, joinedAt: NOW },
  { id: 'm2', orgId: 'o1', userId: 'u3', role: 'member' as const, joinedAt: NOW },
];

const ROLES: RoleDefinition[] = (['owner', 'admin', 'member', 'viewer'] as const).map((name) => ({
  id: `role-${name}`,
  name,
  description: `${name} role`,
  permissions: defaultRolePermissions(name),
  builtIn: true,
  createdAt: NOW,
  updatedAt: NOW,
}));

const ACTIVITY: ActivityEvent[] = [
  {
    id: 'a1',
    type: 'auth.login.succeeded',
    title: 'Signed in',
    message: 'Ada Owner (ada@example.com) signed in.',
    tone: 'cyan',
    status: 'success',
    entityType: 'users',
    entityId: 'u1',
    userId: 'u1',
    createdAt: NOW,
  },
  {
    id: 'a2',
    type: 'auth.login.failed',
    title: 'Failed sign-in',
    message: 'Wrong password for ada@example.com (attempt 1).',
    tone: 'amber',
    status: 'warning',
    entityType: 'users',
    entityId: 'u1',
    createdAt: NOW,
  },
];

/** One stored API token, as the list endpoint returns it (prefix only, never the value). */
const TOKENS: ApiTokenSummary[] = [
  {
    id: 'tok-1',
    userId: 'u1',
    name: 'CI pipeline',
    prefix: 'lofi_abc1234',
    scopes: ['read'],
    createdAt: NOW,
    lastUsedAt: NOW,
  },
];

/** What the panel writes, so a test can assert the payload. */
const writes: { method: string; url: string; body: unknown }[] = [];

installMsw(
  http.get('/api/users', () => apiOk([OWNER, ADMIN, MEMBER])),
  http.get('/api/organizations', () => apiOk(ORGANIZATIONS)),
  http.get('/api/organizationMembers', () => apiOk(MEMBERSHIPS)),
  http.get('/api/roles', () => apiOk(ROLES)),
  http.get('/api/userSessions', () => apiOk({ sessions: [] })),
  http.get('/api/users/:id/sessions', () => apiOk({ sessions: [] })),
  http.get('/api/users/:id/tokens', () => apiOk({ tokens: TOKENS })),
  http.post('/api/users/:id/tokens', async ({ request }) => {
    const body = (await request.json()) as { name: string; scopes: string[] };
    writes.push({ method: 'POST', url: '/api/users/u1/tokens', body });
    return apiOk({
      token: 'lofi_brand-new-secret-value',
      summary: { ...TOKENS[0]!, id: 'tok-new', name: body.name, scopes: body.scopes },
    });
  }),
  http.post('/api/users/:id/tokens/:tokenId/revoke', ({ params }) => {
    writes.push({ method: 'POST', url: `/api/users/u1/tokens/${String(params.tokenId)}/revoke`, body: null });
    return apiOk(true);
  }),
  http.get('/api/security', () => apiOk(DEFAULT_SECURITY_POLICY)),
  http.get('/api/activity', () => apiOk(ACTIVITY)),
  http.post('/api/users', async ({ request }) => {
    const body = (await request.json()) as Record<string, unknown>;
    writes.push({ method: 'POST', url: '/api/users', body });
    return apiOk(user({ id: `new-${String(body.email)}`, ...(body as Partial<User>) }), 201);
  }),
  http.put('/api/roles/:id', async ({ request, params }) => {
    const body = (await request.json()) as Partial<RoleDefinition>;
    writes.push({ method: 'PUT', url: `/api/roles/${params.id}`, body });
    return apiOk({ ...ROLES.find((role) => role.id === params.id)!, ...body });
  }),
  http.post('/api/roles/reset', () => {
    writes.push({ method: 'POST', url: '/api/roles/reset', body: null });
    return apiOk(ROLES);
  }),
  http.put('/api/security', async ({ request }) => {
    const body = (await request.json()) as SecurityPolicy;
    writes.push({ method: 'PUT', url: '/api/security', body });
    return apiOk(body);
  }),
);

/** Surfaces the search string so a test can assert the tab is in the URL. */
function LocationProbe() {
  const { search } = useLocation();
  return <span data-testid="search">{search}</span>;
}

function mount(entry: string) {
  const client = new QueryClient({ defaultOptions: queryDefaults });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route
            path="/users"
            element={
              <>
                <LocationProbe />
                <UsersPanel />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  writes.length = 0;
  h.pushToast.mockClear();
});

describe('UsersPanel tabs', () => {
  it('opens on Members and lists the accounts', async () => {
    mount('/users');

    expect(await screen.findByText('Ada Owner')).toBeTruthy();
    expect(screen.getByText('Cara Member')).toBeTruthy();
    expect(screen.getByTestId('search').textContent).toBe('');
  });

  it('opens the Roles tab straight from ?tab=roles — the /roles redirect target', async () => {
    mount('/users?tab=roles');

    expect(await screen.findByText('Role permissions')).toBeTruthy();
    // Members content is not rendered alongside it.
    expect(screen.queryByText('Ada Owner')).toBeNull();
  });

  it('writes the tab to the URL so the choice is shareable', async () => {
    mount('/users');
    await screen.findByText('Ada Owner');

    fireEvent.click(screen.getByRole('button', { name: /Organizations/ }));

    await waitFor(() => expect(screen.getByTestId('search').textContent).toBe('?tab=organizations'));
  });

  it('shows each account’s organizations from the membership rows', async () => {
    mount('/users');
    await screen.findByText('Ada Owner');

    // Ada and Cara belong to Internal; Bea belongs to none. Scoped to the table,
    // because the filter bar offers the same name as an option.
    const table = screen.getByRole('table');
    expect(within(table).getAllByText('Internal').length).toBe(2);
  });

  it('has no accessibility violations', async () => {
    mount('/users');
    await screen.findByText('Ada Owner');

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});

describe('the security tab', () => {
  it('shows the stored policy and saves only what changed', async () => {
    mount('/users?tab=security');

    // The policy's own values are on screen, not the shared defaults.
    expect(await screen.findByText('Passwords & sessions')).toBeTruthy();
    expect(screen.getByLabelText('Minimum password length')).toHaveProperty('value', '8');

    fireEvent.change(screen.getByLabelText('Minimum password length'), { target: { value: '12' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save security settings' }));

    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]).toMatchObject({ method: 'PUT', url: '/api/security' });
    expect(writes[0]!.body).toMatchObject({ passwordMinLength: 12, sessionTtlDays: 30 });
  });

  it('says which rules are not implemented rather than drawing a switch', async () => {
    mount('/users?tab=security');
    await screen.findByText('Passwords & sessions');

    expect(screen.getByText(/Magic link — not implemented/)).toBeTruthy();
    expect(screen.getByText(/Two-factor sign-in — not implemented/)).toBeTruthy();
  });
});

describe('the audit tab', () => {
  it('lists the recorded events and filters them by family', async () => {
    mount('/users?tab=audit');

    expect(await screen.findByText(/Ada Owner \(ada@example\.com\) signed in/)).toBeTruthy();
    expect(screen.getByText(/Wrong password for ada@example\.com/)).toBeTruthy();

    // The Failed family leaves only the failure.
    fireEvent.click(screen.getByRole('button', { name: /Failed/ }));

    await waitFor(() => expect(screen.queryByText(/signed in\./)).toBeNull());
    expect(screen.getByText(/Wrong password for ada@example\.com/)).toBeTruthy();
  });
});

describe('UsersPanel — API tokens', () => {
  /** Open the owner's Sessions & tokens tab. */
  async function openOwnerTokens() {
    mount('/users');
    // The name in the table opens the account editor; the tab strip lives inside it.
    fireEvent.click(await screen.findByRole('button', { name: 'Ada Owner' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'Sessions & tokens' }));
    return screen.findByText('API tokens');
  }

  it('lists a stored token by its prefix and scope, never its value', async () => {
    await openOwnerTokens();

    expect(await screen.findByText('CI pipeline')).toBeTruthy();
    expect(screen.getByText(/lofi_abc1234/)).toBeTruthy();
    expect(screen.queryByText(/lofi_brand-new-secret-value/)).toBeNull();
  });

  it('creates a token and reveals it exactly once', async () => {
    await openOwnerTokens();

    fireEvent.change(await screen.findByLabelText('New token name'), { target: { value: 'Nightly export' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create token' }));

    // The raw value appears in the reveal box …
    expect(await screen.findByText('lofi_brand-new-secret-value')).toBeTruthy();
    expect(writes.at(-1)).toMatchObject({
      method: 'POST',
      url: '/api/users/u1/tokens',
      body: { name: 'Nightly export', scopes: ['read'] },
    });

    // … and disappears when the user says they copied it.
    fireEvent.click(screen.getByRole('button', { name: 'I have copied it' }));
    expect(screen.queryByText('lofi_brand-new-secret-value')).toBeNull();
  });

  it('sends write scope only when the box is ticked', async () => {
    await openOwnerTokens();

    fireEvent.change(await screen.findByLabelText('New token name'), { target: { value: 'Deploy' } });
    fireEvent.click(screen.getByLabelText('allow writes'));
    fireEvent.click(screen.getByRole('button', { name: 'Create token' }));

    await waitFor(() => expect(writes.at(-1)).toMatchObject({ body: { name: 'Deploy', scopes: ['read', 'write'] } }));
  });

  it('revokes a token through the same row action', async () => {
    await openOwnerTokens();

    const row = (await screen.findByText('CI pipeline')).closest('li')!;
    fireEvent.click(within(row).getByRole('button', { name: 'Revoke' }));

    await waitFor(() => expect(writes.at(-1)).toMatchObject({ url: '/api/users/u1/tokens/tok-1/revoke' }));
  });
});
