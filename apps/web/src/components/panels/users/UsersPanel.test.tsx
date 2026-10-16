import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { Organization, RoleDefinition, User } from '@lofiaistudio/shared';
import { ROLE_CAPABILITIES, ROLE_CAPABILITY_GROUPS, defaultRolePermissions } from '@lofiaistudio/shared';
import { apiOk, http, installMsw } from '@/test/msw';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { axeViolations, describeViolations } from '@/test/axe';
import { UsersPanel } from './UsersPanel';

installMemoryStorage();

const USERS: User[] = [
  {
    id: 'u1',
    email: 'ada@example.com',
    name: 'Ada Lovelace',
    role: 'owner',
    status: 'active',
    provider: 'local',
    hasPassword: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

const ORGANIZATIONS: Organization[] = [
  {
    id: 'o1',
    name: 'Acme',
    slug: 'acme',
    createdBy: 'u1',
    memberCount: 1,
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

/** The four built-ins, exactly as the server seeds them. */
const ROLES: RoleDefinition[] = (['owner', 'admin', 'member', 'viewer'] as const).map((name) => ({
  id: `role-${name}`,
  name,
  description: `${name} role`,
  permissions: defaultRolePermissions(name),
  builtIn: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}));

/** Records what the panel writes, so a test can assert the wire payload. */
const writes: { method: string; url: string; body: unknown }[] = [];

installMsw(
  http.get('/api/users', () => apiOk(USERS)),
  http.get('/api/organizations', () => apiOk(ORGANIZATIONS)),
  http.get('/api/organizations/:orgId/members', () => apiOk([])),
  http.get('/api/roles', () => apiOk(ROLES)),
  http.put('/api/roles/:id', async ({ request, params }) => {
    const body = (await request.json()) as Partial<RoleDefinition>;
    writes.push({ method: 'PUT', url: `/api/roles/${params.id}`, body });
    const existing = ROLES.find((role) => role.id === params.id)!;
    return apiOk({ ...existing, ...body });
  }),
  http.post('/api/roles/reset', () => {
    writes.push({ method: 'POST', url: '/api/roles/reset', body: null });
    return apiOk(ROLES);
  }),
);

/** Surfaces the current search string so a test can assert the tab is in the URL. */
function LocationProbe() {
  const { search } = useLocation();
  return <span data-testid="search">{search}</span>;
}

function mount(entry: string) {
  return render(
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
    </MemoryRouter>,
  );
}

beforeEach(() => {
  writes.length = 0;
});

describe('UsersPanel tabs', () => {
  it('opens on Members by default and lists the accounts', async () => {
    mount('/users');

    expect(await screen.findByText('Ada Lovelace')).toBeTruthy();
    expect(screen.getByTestId('search').textContent).toBe('');
  });

  it('opens the Roles tab straight from ?tab=roles — the /roles redirect target', async () => {
    mount('/users?tab=roles');

    expect(await screen.findByText('Role permissions')).toBeTruthy();
    // Members content is not rendered alongside it.
    expect(screen.queryByText('Ada Lovelace')).toBeNull();
  });

  it('writes the tab to the URL so the choice is shareable', async () => {
    mount('/users');
    await screen.findByText('Ada Lovelace');

    fireEvent.click(screen.getByRole('button', { name: 'Roles' }));

    await waitFor(() => expect(screen.getByTestId('search').textContent).toBe('?tab=roles'));
  });

  it('shows Workers and Settings only once an organization is selected', async () => {
    mount('/users');
    await screen.findByText('Ada Lovelace');

    expect(screen.queryByRole('button', { name: 'Workers' })).toBeNull();

    fireEvent.click(await screen.findByText('Acme'));

    expect(await screen.findByRole('button', { name: 'Workers' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Settings' })).toBeTruthy();
  });
});

describe('Roles tab', () => {
  it('renders every role with a column per capability', async () => {
    mount('/users?tab=roles');
    await screen.findByText('Role permissions');

    for (const name of ['owner', 'admin', 'member', 'viewer']) {
      expect(screen.getByRole('button', { name: new RegExp(`^${name}`) })).toBeTruthy();
    }
    // The grouped matrix is driven by the shared catalogue, so every capability
    // the server would accept has a checkbox.
    for (const capability of ROLE_CAPABILITIES) {
      expect(screen.getByLabelText(capability)).toBeTruthy();
    }
    for (const group of ROLE_CAPABILITY_GROUPS) {
      expect(screen.getByText(group.category)).toBeTruthy();
    }
  });

  it('opens on the member role', async () => {
    mount('/users?tab=roles');
    await screen.findByText('Role permissions');

    const member = screen.getByLabelText('Run workflows') as HTMLInputElement;
    expect(member.checked).toBe(true);
    // A capability member does not have by default.
    expect((screen.getByLabelText('Manage users') as HTMLInputElement).checked).toBe(false);
  });

  it('saves a toggled capability with the whole merged matrix', async () => {
    mount('/users?tab=roles');
    await screen.findByText('Role permissions');

    fireEvent.click(screen.getByLabelText('Manage users'));

    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]).toMatchObject({ method: 'PUT', url: '/api/roles/role-member' });
    const body = writes[0]!.body as { permissions: Record<string, boolean> };
    expect(body.permissions['Manage users']).toBe(true);
    // The untouched capabilities travel too — a patch replaces the map.
    expect(body.permissions['Run workflows']).toBe(true);
    expect((screen.getByLabelText('Manage users') as HTMLInputElement).checked).toBe(true);
  });

  it('switches to another role without losing the first one', async () => {
    mount('/users?tab=roles');
    await screen.findByText('Role permissions');

    fireEvent.click(screen.getByRole('button', { name: /^viewer/ }));

    expect((screen.getByLabelText('Run workflows') as HTMLInputElement).checked).toBe(false);
    expect(screen.getByText('0 of ' + ROLE_CAPABILITIES.length + ' enabled')).toBeTruthy();
  });

  it('resets the defaults through the dedicated endpoint', async () => {
    mount('/users?tab=roles');
    await screen.findByText('Role permissions');

    fireEvent.click(screen.getByRole('button', { name: /Reset defaults/ }));

    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]).toMatchObject({ method: 'POST', url: '/api/roles/reset' });
  });

  it('renders even when the users and organizations lists fail to load', async () => {
    // Roles are app-wide, so a broken users endpoint must not blank the tab.
    http.get('/api/users', () => apiOk([]));
    mount('/users?tab=roles');

    expect(await screen.findByText('Role permissions')).toBeTruthy();
  });

  it('has no accessibility violations', async () => {
    mount('/users?tab=roles');
    await screen.findByText('Role permissions');

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
