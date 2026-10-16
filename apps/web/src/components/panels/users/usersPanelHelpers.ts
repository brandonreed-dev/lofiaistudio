/**
 * Pure helpers for the Users panel.
 *
 * The panel's active tab lives in the URL (`?tab=`) rather than in `useState`,
 * because `/roles` redirects here and has to be able to open the Roles tab. That
 * makes the URL the single source of truth for the tab, which is the same rule
 * the router follows for navigation.
 */

export type UsersTab = 'members' | 'roles' | 'workers' | 'settings';

export const USERS_TABS: readonly UsersTab[] = ['members', 'roles', 'workers', 'settings'];

const TAB_SET = new Set<string>(USERS_TABS);

/** The tab a `?tab=` value names, falling back to Members. */
export function parseUsersTab(value: string | null | undefined): UsersTab {
  return value && TAB_SET.has(value) ? (value as UsersTab) : 'members';
}

/**
 * The search string that selects a tab.
 *
 * `members` is the default, so it writes nothing — the panel's base URL stays
 * `/users` and a stale `?tab=roles` link cannot survive a click on Members.
 */
export function usersTabSearch(tab: UsersTab): string {
  return tab === 'members' ? '' : `?tab=${tab}`;
}

/**
 * Whether a tab's content belongs to a selected organization.
 *
 * Members, Workers and Settings all describe one organization; Roles is
 * app-wide (the `Role` union is not per-org), so it is always available.
 */
export function tabNeedsOrganization(tab: UsersTab): boolean {
  return tab === 'workers' || tab === 'settings';
}
