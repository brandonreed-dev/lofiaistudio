import { useMemo } from 'react';
import type { View } from '@/stores';
import { agendaItemCountForDay, todayKey } from '@/components/panels/calendar/calendarHelpers';
import { useCollection } from '@/lib/queries/collections';
import { useInboxSummary } from '@/lib/queries/inbox';
import { useSocialSummary } from '@/lib/queries/social';
import { useAllModels } from '@/lib/queries/models';
import { useRuntimes } from '@/lib/queries/runtimes';
import { navBadges } from '../navBadges';
import { usePendingApprovals } from './usePendingApprovals';

/**
 * The sidebar's live counters.
 *
 * Each count is read from the query its panel already uses, so the sidebar is a
 * second view of the same server state rather than a hand-rolled cache:
 * collections for Calendar/Agents/Workflows/Skills/Tasks/Jobs/Projects, the
 * inbox summary for Inbox (unread), the channel list for Chat (drafts awaiting
 * approval), the runtime list for Servers and the five model lists for Models.
 *
 * The Calendar figure is the one derivation rather than a raw collection count:
 * `agendaItemCountForDay` is the same pure helper the panel builds its views
 * with (stored events + the scheduled-run overlay), so the badge and the Agenda
 * view agree.
 *
 * `useChannels` and `useInboxSummary` poll; that is deliberate — an inbound
 * channel message and newly synced mail should move their badges without a
 * navigation. The other sources invalidate themselves through the existing query
 * cache (a write, a load/unload or a `download_complete` frame).
 */
export function useNavBadges(): Partial<Record<View, string>> {
  const { data: inbox } = useInboxSummary();
  const { data: social } = useSocialSummary();
  const { data: calendarEvents = [] } = useCollection('calendarEvents');
  const { data: agents = [] } = useCollection('agents');
  const { data: workflows = [] } = useCollection('workflows');
  const { data: skills = [] } = useCollection('skills');
  const { data: taskSchedules = [] } = useCollection('taskSchedules');
  const { data: boardTasks = [] } = useCollection('tasks');
  const { data: projects = [] } = useCollection('projects');
  // Channel drafts: one hook, so the Chat badge and the assistant trigger read the same sum.
  const pendingApprovals = usePendingApprovals();
  const { data: runtimes = [] } = useRuntimes();
  const models = useAllModels();
  // Read once per render rather than inside the memo: the string only changes at
  // local midnight, and including it as a dependency is what lets the badge roll
  // over to the new day on the next polling tick.
  const today = todayKey();

  return useMemo(
    () =>
      navBadges({
        unreadMessages: inbox?.totalUnread ?? 0,
        socialUnread: social?.unreadInbound ?? 0,
        calendarItemsToday: agendaItemCountForDay(calendarEvents, taskSchedules, today),
        agents: agents.length,
        workflows: workflows.length,
        skills: skills.length,
        taskSchedules: taskSchedules.length,
        openTasks: boardTasks.filter((task) => task.status !== 'done').length,
        pendingApprovals,
        projects: projects.length,
        runningRuntimes: runtimes.filter((runtime) => runtime.connected).length,
        totalRuntimes: runtimes.length,
        models: Object.values(models).reduce((total, list) => total + list.length, 0),
      }),
    [
      inbox,
      social,
      calendarEvents,
      today,
      agents,
      workflows,
      skills,
      taskSchedules,
      boardTasks,
      projects,
      pendingApprovals,
      runtimes,
      models,
    ],
  );
}
