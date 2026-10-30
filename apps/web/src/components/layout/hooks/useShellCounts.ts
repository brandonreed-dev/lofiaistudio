import { useMemo } from 'react';
import { agendaItemCountForDay, todayKey } from '@/components/panels/calendar/calendarHelpers';
import { useCollection } from '@/lib/queries/collections';
import { useInboxSummary } from '@/lib/queries/inbox';
import { useSocialSummary } from '@/lib/queries/social';
import { useAllModels } from '@/lib/queries/models';
import { useRuntimes } from '@/lib/queries/runtimes';
import type { NavBadgeCounts } from '../navBadges';
import { usePendingApprovals } from './usePendingApprovals';

/**
 * The shell's live counts, read once.
 *
 * Two consumers derive from these numbers and neither should fetch them again: the sidebar's badges
 * (`navBadges`) and the assistant's page context (`pageContextFor`). Each read is the query its own
 * panel already uses, so the shell is a second view of the same server state rather than a
 * hand-rolled cache.
 *
 * The Calendar figure is the one derivation rather than a raw collection count:
 * `agendaItemCountForDay` is the same pure helper the panel builds its views with, so the badge, the
 * Agenda view and the assistant's sentence agree.
 *
 * `useChannels` and `useInboxSummary` poll; that is deliberate — an inbound channel message and newly
 * synced mail should move without a navigation. The other sources invalidate themselves through the
 * existing query cache (a write, a load/unload or a `download_complete` frame).
 */
export function useShellCounts(): NavBadgeCounts {
  const { data: inbox } = useInboxSummary();
  const { data: social } = useSocialSummary();
  const { data: calendarEvents = [] } = useCollection('calendarEvents');
  const { data: agents = [] } = useCollection('agents');
  const { data: workflows = [] } = useCollection('workflows');
  const { data: skills = [] } = useCollection('skills');
  const { data: taskSchedules = [] } = useCollection('taskSchedules');
  const { data: boardTasks = [] } = useCollection('tasks');
  const { data: projects = [] } = useCollection('projects');
  const pendingApprovals = usePendingApprovals();
  const { data: runtimes = [] } = useRuntimes();
  const models = useAllModels();
  // Read once per render rather than inside the memo: the counts only change at local midnight, and
  // including it as a dependency is what lets the badges roll over on the next polling tick.
  const today = todayKey();

  return useMemo(
    () => ({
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
