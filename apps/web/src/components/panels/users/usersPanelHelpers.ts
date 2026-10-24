/**
 * Pure helpers for the Users panel's tab contract.
 *
 * The panel's active tab lives in the URL (`?tab=`) rather than in `useState`,
 * because `/roles` redirects here and has to be able to open the Roles tab. That
 * makes the URL the single source of truth for the tab, which is the same rule
 * the router follows for navigation.
 */

export type UsersTab = 'members' | 'roles' | 'organizations' | 'security' | 'audit';

export const USERS_TABS: readonly UsersTab[] = ['members', 'roles', 'organizations', 'security', 'audit'];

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
