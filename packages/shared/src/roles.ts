// ============================================
// Roles: the capability catalogue and its defaults
// ============================================
//
// One source of truth for what a role can do, shared by the server (seeding the
// `roles` collection on a fresh install and validating writes) and the web UI
// (the Users panel's Roles tab). Before this, the catalogue and its defaults
// existed only inside `panels/roles/RolesPanel.tsx` as `useState` constants, so
// nothing could persist or validate them.

import type { Role, RoleDefinition } from './types/index.js';

/** Every role the app understands, in the order the UI shows them. */
export const ROLE_NAMES: readonly Role[] = ['owner', 'admin', 'member', 'viewer'];

/** Human-readable note per role, shown above the permission matrix. */
export const ROLE_NOTES: Record<Role, string> = {
  owner: 'Full control, including user and license management.',
  admin: 'Everything except owner-only account settings.',
  member: 'Use local/cloud models, run workflows, and manage their work.',
  viewer: 'Read-only access to shared resources.',
};

export interface RoleCapabilityGroup {
  category: string;
  items: readonly string[];
}

/** The capability matrix, grouped the way the Roles tab renders it. */
export const ROLE_CAPABILITY_GROUPS: readonly RoleCapabilityGroup[] = [
  { category: 'Model Access', items: ['Local inference', 'Cloud inference', 'Model management'] },
  { category: 'Automation', items: ['Create agents', 'Create workflows', 'Run workflows', 'Manage skills'] },
  { category: 'Workspace', items: ['Manage projects', 'View activity', 'Manage integrations', 'Manage settings'] },
  { category: 'Administration', items: ['Manage users', 'Manage license'] },
];

/** Every capability label, flattened — the column set of the matrix. */
export const ROLE_CAPABILITIES: readonly string[] = ROLE_CAPABILITY_GROUPS.flatMap((group) => group.items);

/** Capabilities each built-in role is granted out of the box. */
export const DEFAULT_ROLE_PERMISSIONS: Record<Role, readonly string[]> = {
  owner: ROLE_CAPABILITIES,
  admin: ROLE_CAPABILITIES,
  member: ['Local inference', 'Cloud inference', 'Run workflows', 'Manage projects', 'View activity'],
  viewer: [],
};

/** The default grant set for one role, as a `capability → granted` record. */
export function defaultRolePermissions(role: Role): Record<string, boolean> {
  const granted = DEFAULT_ROLE_PERMISSIONS[role];
  return Object.fromEntries(ROLE_CAPABILITIES.map((capability) => [capability, granted.includes(capability)]));
}

/** The whole default matrix, keyed by role. */
export function buildDefaultRoleMatrix(): Record<Role, Record<string, boolean>> {
  return Object.fromEntries(ROLE_NAMES.map((role) => [role, defaultRolePermissions(role)])) as Record<
    Role,
    Record<string, boolean>
  >;
}

/** A built-in role definition, ready to store. */
export function builtInRole(role: Role, now: string): RoleDefinition {
  return {
    id: `role-${role}`,
    name: role,
    description: ROLE_NOTES[role],
    permissions: defaultRolePermissions(role),
    builtIn: true,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Reconcile the stored rows with the built-ins.
 *
 * A fresh install has none, so all four are returned; an existing install keeps
 * its edited permissions and only gains a role the catalogue added (and only
 * ever gains — removing a role somebody is signed in as is not a migration this
 * build performs). The caller decides whether the result differs and needs
 * saving.
 */
export function ensureBuiltInRoles(existing: readonly RoleDefinition[], now: string): RoleDefinition[] {
  const byName = new Map(existing.map((role) => [role.name, role]));
  return ROLE_NAMES.map((role) => byName.get(role) ?? builtInRole(role, now));
}

/**
 * Validate a role body before it is stored.
 *
 * A `permissions` map with an unknown capability key is silently useless (the UI
 * renders from `ROLE_CAPABILITY_GROUPS`, so the entry would never appear), and a
 * non-boolean value would make the checkbox read as checked for `"false"` — both
 * are rejected here rather than stored. `existing` is the row an update would
 * produce, so a partial update is judged on its result, not the body alone.
 */
export function roleDefinitionProblem(record: Record<string, unknown>): string | undefined {
  const name = record.name;
  if (typeof name !== 'string' || !(ROLE_NAMES as readonly string[]).includes(name)) {
    return `name must be one of: ${ROLE_NAMES.join(', ')}`;
  }
  const permissions = record.permissions;
  if (permissions === undefined) return undefined; // create without a matrix: the UI fills defaults
  if (typeof permissions !== 'object' || permissions === null || Array.isArray(permissions)) {
    return 'permissions must be an object of capability → boolean';
  }
  for (const [capability, granted] of Object.entries(permissions)) {
    if (!ROLE_CAPABILITIES.includes(capability)) return `Unknown capability: ${capability}`;
    if (typeof granted !== 'boolean') return `permissions.${capability} must be a boolean`;
  }
  return undefined;
}
