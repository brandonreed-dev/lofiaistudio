import type { Organization, OrganizationMember, User } from '@lofiaistudio/shared';
import { securityPolicyChanges } from '@lofiaistudio/shared';
import type { OrganizationDraft, UserDraft } from './types';

/**
 * The Users console's draft ↔ payload rules.
 *
 * Pure, and separate from the components, because a payload built inside JSX is a
 * payload nobody can test — and because three of these rules are the kind that fail
 * silently: a PUT **merges**, so a field the payload forgets to send keeps its old
 * value, and a field it sends as `undefined` is *erased*.
 */

/** The profile tab's draft, seeded from the account and its memberships. */
export function userDraftFrom(user: User, memberships: readonly OrganizationMember[]): UserDraft {
  return {
    name: user.name,
    email: user.email,
    role: user.role,
    status: user.status,
    organizationIds: memberships.filter((member) => member.userId === user.id).map((member) => member.orgId),
  };
}

/**
 * The patch for a profile save: **only the fields that changed**.
 *
 * A full-body write would re-send `status` on a rename, which is harmless here but
 * is the habit that breaks when a second editor is open — and it would carry the
 * `updatedAt` the route stamps anyway.
 */
export function userPatchFromDraft(draft: UserDraft, original: User): Partial<User> {
  const patch: Partial<User> = {};
  if (draft.name.trim() !== original.name) patch.name = draft.name.trim();
  if (draft.email.trim() !== original.email) patch.email = draft.email.trim();
  if (draft.role !== original.role) patch.role = draft.role;
  if (draft.status !== original.status) patch.status = draft.status;
  return patch;
}

/** Whether anything the profile tab owns has been edited. */
export function userDraftDirty(draft: UserDraft, original: User, memberships: readonly OrganizationMember[]): boolean {
  if (Object.keys(userPatchFromDraft(draft, original)).length > 0) return true;
  const current = memberships
    .filter((member) => member.userId === original.id)
    .map((member) => member.orgId)
    .sort();
  const next = [...draft.organizationIds].sort();
  return current.join('|') !== next.join('|');
}

/** A URL-safe slug from a name, matching what the create form used to do inline. */
export function slugify(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Which memberships to add and which to remove.
 *
 * Memberships are their own collection with a composite key (`orgId` + `userId`),
 * so changing an account's organizations is a set of adds and removes rather than a
 * field write. Returning both halves lets the caller do exactly that many requests.
 */
export function membershipPlan(
  userId: string,
  nextOrganizationIds: readonly string[],
  members: readonly OrganizationMember[],
): { add: string[]; removeMemberIds: string[] } {
  const current = members.filter((member) => member.userId === userId);
  const next = new Set(nextOrganizationIds);
  return {
    add: [...next].filter((orgId) => !current.some((member) => member.orgId === orgId)),
    removeMemberIds: current.filter((member) => !next.has(member.orgId)).map((member) => member.id),
  };
}

/** The organization dialog's draft. */
export function organizationDraftFrom(organization: Organization): OrganizationDraft {
  return { name: organization.name, slug: organization.slug, status: organization.status };
}

/**
 * The patch for an organization save: the changed fields, plus a slug.
 *
 * The slug is derived from the name when the name changed and the slug did not, so
 * a rename cannot leave a URL-ish identifier describing the old name — while an
 * explicitly edited slug is respected.
 */
export function organizationPatchFromDraft(draft: OrganizationDraft, original: Organization): Partial<Organization> {
  const patch: Partial<Organization> = {};
  const name = draft.name.trim();
  const slug = draft.slug.trim();
  if (name !== original.name) patch.name = name;
  if (slug !== original.slug) patch.slug = slug;
  else if (name !== original.name) patch.slug = slugify(name);
  if (draft.status !== original.status) patch.status = draft.status;
  return patch;
}

/** Whether the organization dialog has been edited. */
export function organizationDraftDirty(draft: OrganizationDraft, original: Organization): boolean {
  return Object.keys(organizationPatchFromDraft(draft, original)).length > 0;
}

/**
 * The security tab's unsaved-changes summary.
 *
 * Delegates to the shared `securityPolicyChanges`, so the sentence in the panel and
 * the sentence in the audit row are the same sentence.
 */
export function securityDraftChanges(
  before: Parameters<typeof securityPolicyChanges>[0],
  after: typeof before,
): string[] {
  return securityPolicyChanges(before, after);
}
