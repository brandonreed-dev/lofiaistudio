import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { RoleDefinition, User } from '@lofiaistudio/shared';
import { UserAccessTab } from './UserAccessTab';

/**
 * The access tab, which is read-only on purpose.
 *
 * It lists what the account's *role* grants and says that per-account overrides are not implemented —
 * a checkbox there would write a field nothing consults. The tab is the place a reader would look to
 * learn that, so the sentence matters as much as the list.
 */
function role(name: RoleDefinition['name'], permissions: Record<string, boolean>): RoleDefinition {
  return { id: name, name, description: '', permissions, builtIn: true, createdAt: '', updatedAt: '' };
}

const ROLES = [role('admin', { 'manage:users': true, 'run:workflows': true, billing: false }), role('viewer', {})];

function setup(user: Partial<User> = {}) {
  return render(<UserAccessTab user={{ id: 'u1', role: 'admin', ...user } as User} roles={ROLES} />);
}

describe('UserAccessTab', () => {
  it('lists only the capabilities the role grants', () => {
    setup();

    expect(screen.getByText('manage:users')).toBeTruthy();
    expect(screen.getByText('run:workflows')).toBeTruthy();
    // Explicitly-denied capabilities are not "permissions".
    expect(screen.queryByText('billing')).toBeNull();
  });

  it('names the role the permissions come from', () => {
    setup();

    expect(screen.getByText('Admin')).toBeTruthy();
    expect(screen.getByText(/Per-account overrides and per-account project access are not implemented/)).toBeTruthy();
  });

  it('says a role that grants nothing grants nothing', () => {
    setup({ role: 'viewer' });

    expect(screen.getByText('This role grants nothing.')).toBeTruthy();
  });

  it('grants nothing for a role the roles collection does not describe', () => {
    setup({ role: 'member' });

    expect(screen.getByText('This role grants nothing.')).toBeTruthy();
  });
});
