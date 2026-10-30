import type { View } from '@/stores';

/**
 * The raw counts the sidebar turns into its badges.
 *
 * Kept as a plain object (rather than reading queries here) so the mapping is a
 * pure function the hook can memoise and the tests can drive without a query
 * client.
 */
export interface NavBadgeCounts {
  /** Messages the inbox has not marked read — `InboxSummary.totalUnread`. */
  unreadMessages: number;
  /** Inbound social items not yet read — `SocialSummary.unreadInbound`. */
  socialUnread: number;
  /** Agenda items dated today: stored events plus scheduled-run overlays. */
  calendarItemsToday: number;
  agents: number;
  workflows: number;
  skills: number;
  /** Cron schedules — the Jobs panel (`taskSchedules`, not the board). */
  taskSchedules: number;
  /** Board cards that are still in flight — not the whole backlog. */
  openTasks: number;
  /** Channel drafts waiting for a human — the Chat badge. */
  pendingApprovals: number;
  projects: number;
  runningRuntimes: number;
  totalRuntimes: number;
  models: number;
}

/**
 * The sidebar's counters, keyed by view.
 *
 * Each value comes from the same source its panel reads, so a badge can never
 * disagree with the page it points at:
 *
 * | View | Counter | Source |
 * | --- | --- | --- |
 * | Inbox | unread messages | `InboxSummary.totalUnread` (`/api/inbox/summary`) |
 * | Socials | unread inbound items | `SocialSummary.unreadInbound` (`/api/social/summary`) |
 * | Calendar | agenda items today | `calendarEvents` + `taskSchedules` overlays |
 * | Agents / Workflows / Skills | collection rows | `/api/<collection>` |
 * | Tasks | cards not in `done` | `tasks` collection |
 * | Jobs | cron schedules | `taskSchedules` collection |
 * | Chat | drafts awaiting approval | `ChannelWithStatus.pendingApprovals` |
 * | Projects | all projects | `projects` collection |
 * | Servers | connected of configured | `/api/runtimes` (`3/7`) |
 * | Models | installed models, all modalities | `/api/models/:modality` |
 *
 * Values are strings because the nav renders them verbatim (`3/7`, `0`).
 * A view absent from the result renders no badge.
 */
export function navBadges(counts: NavBadgeCounts): Partial<Record<View, string>> {
  return {
    inbox: String(counts.unreadMessages),
    socials: String(counts.socialUnread),
    calendar: String(counts.calendarItemsToday),
    agents: String(counts.agents),
    workflows: String(counts.workflows),
    skills: String(counts.skills),
    tasks: String(counts.openTasks),
    jobs: String(counts.taskSchedules),
    text: String(counts.pendingApprovals),
    projects: String(counts.projects),
    servers: `${counts.runningRuntimes}/${counts.totalRuntimes}`,
    models: String(counts.models),
  };
}

/**
 * Channel drafts waiting for a human.
 *
 * One sum, two readers: the sidebar's **Chat** badge and the assistant dock's top-bar trigger. Both
 * read the same `GET /api/channels` list, so "something needs me" cannot mean two different numbers
 * depending on where you look.
 */
export function channelPendingApprovals(channels: ReadonlyArray<{ pendingApprovals?: number }>): number {
  return channels.reduce((total, channel) => total + (channel.pendingApprovals ?? 0), 0);
}
