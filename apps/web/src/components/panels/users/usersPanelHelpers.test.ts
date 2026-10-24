import { describe, expect, it } from 'vitest';
import { USERS_TABS, parseUsersTab, usersTabSearch } from './usersPanelHelpers';

describe('parseUsersTab', () => {
  it('accepts every declared tab', () => {
    for (const tab of USERS_TABS) expect(parseUsersTab(tab)).toBe(tab);
  });

  it('falls back to Members for a missing or unknown value', () => {
    expect(parseUsersTab(null)).toBe('members');
    expect(parseUsersTab(undefined)).toBe('members');
    expect(parseUsersTab('')).toBe('members');
    expect(parseUsersTab('nope')).toBe('members');
  });

  it('no longer accepts the retired org-scoped tabs', () => {
    // `workers` was an empty placeholder and org settings moved into the
    // organization dialog, so a stale bookmark lands on Members rather than on a
    // tab that does not exist.
    expect(parseUsersTab('workers')).toBe('members');
    expect(parseUsersTab('settings')).toBe('members');
  });
});

describe('usersTabSearch', () => {
  it('writes nothing for the default tab, so /users stays the base URL', () => {
    expect(usersTabSearch('members')).toBe('');
  });

  it('names every other tab', () => {
    expect(usersTabSearch('roles')).toBe('?tab=roles');
    expect(usersTabSearch('organizations')).toBe('?tab=organizations');
    expect(usersTabSearch('security')).toBe('?tab=security');
    expect(usersTabSearch('audit')).toBe('?tab=audit');
  });

  it('round-trips through parseUsersTab', () => {
    for (const tab of USERS_TABS) {
      const search = usersTabSearch(tab);
      expect(parseUsersTab(search ? search.replace('?tab=', '') : null)).toBe(tab);
    }
  });

  it('keeps the /roles redirect target working', () => {
    // `RolesRedirect` navigates to `/users?tab=roles`; this is the contract it
    // depends on.
    expect(parseUsersTab(usersTabSearch('roles').replace('?tab=', ''))).toBe('roles');
  });
});
