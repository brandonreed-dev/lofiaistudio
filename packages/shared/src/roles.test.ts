import { describe, expect, it } from 'vitest';
import {
  ROLE_CAPABILITIES,
  ROLE_NAMES,
  ROLE_NOTES,
  buildDefaultRoleMatrix,
  builtInRole,
  defaultRolePermissions,
  ensureBuiltInRoles,
  roleDefinitionProblem,
} from './roles.js';
import type { RoleDefinition } from './types/roles.js';

const NOW = '2026-01-01T00:00:00.000Z';

describe('role capability catalogue', () => {
  it('covers every role union member exactly once', () => {
    expect(ROLE_NAMES).toEqual(['owner', 'admin', 'member', 'viewer']);
    for (const role of ROLE_NAMES) expect(ROLE_NOTES[role]).toBeTruthy();
  });

  it('flattens the grouped matrix without duplicating a capability', () => {
    expect(new Set(ROLE_CAPABILITIES).size).toBe(ROLE_CAPABILITIES.length);
    expect(ROLE_CAPABILITIES).toContain('Manage users');
  });

  it('grants owner and admin everything, and viewer nothing', () => {
    expect(defaultRolePermissions('owner')).toEqual(
      Object.fromEntries(ROLE_CAPABILITIES.map((capability) => [capability, true])),
    );
    expect(defaultRolePermissions('admin')).toEqual(defaultRolePermissions('owner'));
    expect(Object.values(defaultRolePermissions('viewer')).every((granted) => granted === false)).toBe(true);
  });

  it('gives member a subset that includes running workflows but not user management', () => {
    const member = defaultRolePermissions('member');
    expect(member['Run workflows']).toBe(true);
    expect(member['Manage users']).toBe(false);
    expect(Object.values(member).some(Boolean)).toBe(true);
  });

  it('builds a matrix with a column for every capability on every role', () => {
    const matrix = buildDefaultRoleMatrix();
    for (const role of ROLE_NAMES) {
      expect(Object.keys(matrix[role])).toEqual([...ROLE_CAPABILITIES]);
    }
  });
});

describe('builtInRole', () => {
  it('derives the id, note and defaults from the role', () => {
    expect(builtInRole('member', NOW)).toEqual({
      id: 'role-member',
      name: 'member',
      description: ROLE_NOTES.member,
      permissions: defaultRolePermissions('member'),
      builtIn: true,
      createdAt: NOW,
      updatedAt: NOW,
    });
  });
});

describe('ensureBuiltInRoles', () => {
  it('seeds all four built-ins on a fresh install', () => {
    const seeded = ensureBuiltInRoles([], NOW);
    expect(seeded.map((role) => role.name)).toEqual([...ROLE_NAMES]);
    expect(seeded.every((role) => role.builtIn)).toBe(true);
  });

  it('keeps an edited row instead of overwriting it with defaults', () => {
    const edited: RoleDefinition = {
      ...builtInRole('member', '2025-06-01T00:00:00.000Z'),
      permissions: { ...defaultRolePermissions('member'), 'Manage users': true },
    };

    const reconciled = ensureBuiltInRoles([edited], NOW);

    expect(reconciled.find((role) => role.name === 'member')).toBe(edited);
    expect(reconciled.find((role) => role.name === 'member')?.permissions['Manage users']).toBe(true);
  });

  it('only ever adds roles — a stored role outside the union is not returned', () => {
    const legacy = { ...builtInRole('owner', NOW), name: 'superuser' } as unknown as RoleDefinition;
    const reconciled = ensureBuiltInRoles([legacy], NOW);
    expect(reconciled.map((role) => role.name)).toEqual([...ROLE_NAMES]);
  });
});

describe('roleDefinitionProblem', () => {
  it('accepts a known role name with no matrix yet', () => {
    expect(roleDefinitionProblem({ name: 'admin' })).toBeUndefined();
  });

  it('accepts a well-formed matrix', () => {
    expect(roleDefinitionProblem({ name: 'member', permissions: { 'Run workflows': true } })).toBeUndefined();
  });

  it('rejects an unknown or missing role name', () => {
    expect(roleDefinitionProblem({ name: 'superuser' })).toMatch(/name must be one of/);
    expect(roleDefinitionProblem({})).toMatch(/name must be one of/);
    expect(roleDefinitionProblem({ name: 7 })).toMatch(/name must be one of/);
  });

  it('rejects a capability the UI could never render', () => {
    expect(roleDefinitionProblem({ name: 'member', permissions: { 'Launch missiles': true } })).toMatch(
      /Unknown capability/,
    );
  });

  it('rejects a non-boolean grant, which would read as checked for the string "false"', () => {
    expect(roleDefinitionProblem({ name: 'member', permissions: { 'Manage users': 'false' } })).toMatch(
      /must be a boolean/,
    );
  });

  it('rejects a permissions value that is not a plain object', () => {
    expect(roleDefinitionProblem({ name: 'member', permissions: ['Manage users'] })).toMatch(/must be an object/);
    expect(roleDefinitionProblem({ name: 'member', permissions: null })).toMatch(/must be an object/);
  });
});
