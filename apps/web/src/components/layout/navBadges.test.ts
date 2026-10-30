import { describe, expect, it } from 'vitest';
import { channelPendingApprovals, navBadges, type NavBadgeCounts } from './navBadges';

const counts: NavBadgeCounts = {
  unreadMessages: 7,
  socialUnread: 4,
  calendarItemsToday: 3,
  agents: 4,
  workflows: 6,
  skills: 3,
  taskSchedules: 2,
  openTasks: 5,
  pendingApprovals: 9,
  projects: 2,
  runningRuntimes: 3,
  totalRuntimes: 7,
  models: 19,
};

describe('navBadges', () => {
  it('maps every counted view to the same number its panel shows', () => {
    expect(navBadges(counts)).toEqual({
      inbox: '7',
      socials: '4',
      calendar: '3',
      agents: '4',
      workflows: '6',
      skills: '3',
      tasks: '5',
      jobs: '2',
      text: '9',
      projects: '2',
      servers: '3/7',
      models: '19',
    });
  });

  it('renders Servers as running-of-total, including offline runtimes', () => {
    expect(navBadges({ ...counts, runningRuntimes: 0, totalRuntimes: 0 }).servers).toBe('0/0');
    expect(navBadges({ ...counts, runningRuntimes: 5, totalRuntimes: 5 }).servers).toBe('5/5');
  });

  it('shows zero rather than dropping the badge when a collection is empty', () => {
    const empty = navBadges({
      ...counts,
      unreadMessages: 0,
      socialUnread: 0,
      calendarItemsToday: 0,
      agents: 0,
      pendingApprovals: 0,
      models: 0,
    });

    expect(empty.inbox).toBe('0');
    expect(empty.socials).toBe('0');
    expect(empty.calendar).toBe('0');
    expect(empty.agents).toBe('0');
    expect(empty.text).toBe('0');
    expect(empty.models).toBe('0');
  });

  it('leaves uncounted views without a badge', () => {
    const badges = navBadges(counts);

    for (const view of ['dashboard', 'image', 'storage', 'settings'] as const) {
      expect(badges[view]).toBeUndefined();
    }
  });

  describe('channelPendingApprovals', () => {
    it('sums the channels and treats a missing count as zero', () => {
      expect(channelPendingApprovals([{ pendingApprovals: 2 }, { pendingApprovals: 1 }])).toBe(3);
      // A channel whose row has not been written yet contributes nothing rather than `NaN`.
      expect(channelPendingApprovals([{}, { pendingApprovals: 2 }])).toBe(2);
      expect(channelPendingApprovals([])).toBe(0);
    });
  });
});
