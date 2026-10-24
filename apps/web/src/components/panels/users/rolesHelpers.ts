import type { RoleDefinition } from '@lofiaistudio/shared';
import { ROLE_CAPABILITIES, ROLE_NAMES } from '@lofiaistudio/shared';

/** Pure derivations for the permission matrix, so its logic is unit-testable. */

/**
 * The matrix's columns: the stored roles in the app's own role order.
 *
 * Sorted rather than taken as stored, so the strip cannot reorder itself when a
 * role row is written back by a save.
 */
export function roleMatrixOrder(roles: readonly RoleDefinition[]): RoleDefinition[] {
  return [...roles].sort((a, b) => ROLE_NAMES.indexOf(a.name) - ROLE_NAMES.indexOf(b.name));
}

/** How many capabilities a role grants. */
export function enabledCount(permissions: Record<string, boolean>): number {
  return ROLE_CAPABILITIES.filter((capability) => permissions[capability]).length;
}

/** Flip one capability, returning a new map — the stored row is never mutated. */
export function toggleCapability(permissions: Record<string, boolean>, capability: string): Record<string, boolean> {
  return { ...permissions, [capability]: !permissions[capability] };
}

/**
 * The role the tab opens on.
 *
 * `member` is the interesting default (it is the role people are usually given),
 * and it falls back to the first row so a catalogue without it still renders.
 */
export function initialRoleId(roles: readonly RoleDefinition[]): string | undefined {
  return (roles.find((role) => role.name === 'member') ?? roles[0])?.id;
}

/** The row a stored id names, or the fallback when the id no longer exists. */
export function selectedRole(roles: readonly RoleDefinition[], id: string | null): RoleDefinition | undefined {
  return (
    (id ? roles.find((role) => role.id === id) : undefined) ?? roles.find((role) => role.name === 'member') ?? roles[0]
  );
}
