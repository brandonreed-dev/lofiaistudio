import { useMemo } from 'react';
import type { Agent } from '@lofiaistudio/shared';
import { useCollection } from '@/lib/queries/collections';
import { useChannels } from '@/lib/queries/channels';
import { useGroupChatStore } from '@/stores/groupChatStore';
import { associationsFor, type AssociationSources } from '../agentHelpers';
import type { AgentAssociations } from '../types';

/**
 * What each agent is wired to.
 *
 * An agent has no stored "tools" or "triggers" fields, so the panel reads the real
 * wiring instead: board cards assigned to it, cron schedules that name it, channels
 * it may answer on, group rooms it is in, and the graphs that reference it. Every
 * collection is already cached by the panel that owns it, so this adds reads rather
 * than a new endpoint.
 *
 * Group rooms are the one client-side source — they live in `groupChatStore` — so they
 * are passed into the pure helper as plain data.
 */
export function useAgentAssociations(agents: Agent[]): Map<string, AgentAssociations> {
  const { data: tasks = [] } = useCollection('tasks');
  const { data: schedules = [] } = useCollection('taskSchedules');
  const { data: workflows = [] } = useCollection('workflows');
  const { data: projects = [] } = useCollection('projects');
  const { data: skills = [] } = useCollection('skills');
  // Polling off: this panel does not need the relay phase, only the membership.
  const { data: channels = [] } = useChannels({ poll: false });
  const rooms = useGroupChatStore((state) => state.rooms);

  const sources = useMemo<AssociationSources>(
    () => ({
      tasks,
      schedules,
      workflows,
      projects,
      skills,
      channels,
      // `Object.values(rooms ?? {})`: a persisted store read can hand back `null`,
      // and `Object.values(null)` throws inside render.
      rooms: Object.values(rooms ?? {}).map((room) => ({ agentIds: room.agentIds })),
    }),
    [channels, projects, rooms, schedules, skills, tasks, workflows],
  );

  return useMemo(() => associationsFor(agents, sources), [agents, sources]);
}
