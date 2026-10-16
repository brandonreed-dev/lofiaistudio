import { describe, expect, it } from 'vitest';
import type { RoleDefinition } from '@lofiaistudio/shared';
import { ROLE_CAPABILITIES, defaultRolePermissions } from '@lofiaistudio/shared';
import { enabledCount, initialRoleId, selectedRole, toggleCapability } from './rolesHelpers';

function role(name: RoleDefinition['name'], id = `role-${name}`): RoleDefinition {
  return {
    id,
    name,
    description: `${name} role`,
    permissions: defaultRolePermissions(name),
    builtIn: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('enabledCount', () => {
  it('counts only granted capabilities', () => {
    expect(enabledCount(defaultRolePermissions('owner'))).toBe(ROLE_CAPABILITIES.length);
    expect(enabledCount(defaultRolePermissions('viewer'))).toBe(0);
    expect(enabledCount({ 'Run workflows': true, 'Manage users': false })).toBe(1);
  });

  it('ignores a capability the catalogue does not know about', () => {
    expect(enabledCount({ 'Launch missiles': true })).toBe(0);
  });
});

describe('toggleCapability', () => {
  it('flips one capability and leaves the rest alone', () => {
    const before = defaultRolePermissions('viewer');
    const after = toggleCapability(before, 'View activity');

    expect(after['View activity']).toBe(true);
    expect(after['Manage users']).toBe(false);
    // The input is never mutated — the stored row is replaced, not edited.
    expect(before['View activity']).toBe(false);
  });

  it('flips back on a second call', () => {
    const once = toggleCapability(defaultRolePermissions('viewer'), 'View activity');
    expect(toggleCapability(once, 'View activity')['View activity']).toBe(false);
  });
});

describe('initialRoleId', () => {
  it('prefers the member role', () => {
    expect(initialRoleId([role('owner'), role('member')])).toBe('role-member');
  });

  it('falls back to the first row when member is absent', () => {
    expect(initialRoleId([role('admin')])).toBe('role-admin');
  });

  it('is undefined for an empty catalogue', () => {
    expect(initialRoleId([])).toBeUndefined();
  });
});

describe('selectedRole', () => {
  const roles = [role('owner'), role('member')];

  it('resolves a stored id', () => {
    expect(selectedRole(roles, 'role-owner')?.name).toBe('owner');
  });

  it('falls back to member when the id is missing or stale', () => {
    expect(selectedRole(roles, null)?.name).toBe('member');
    expect(selectedRole(roles, 'gone')?.name).toBe('member');
  });
});
