import { Avatar } from '@/components/ui/avatar';
import type { AssigneeView } from '../../taskBoardHelpers';

/**
 * The assignee's avatar.
 *
 * A person is a circle and an agent is a rounded square — the mock's cue that an
 * assignment is not necessarily a human, kept as a real distinction rather than a
 * decoration (the drawer says it in words too).
 */
export function TaskAssigneeAvatar({ assignee, size = 22 }: { assignee: AssigneeView; size?: number }) {
  return (
    <Avatar
      imageUrl={assignee.avatarUrl ?? null}
      label={assignee.initials}
      backgroundColor={assignee.avatarUrl ? 'transparent' : assignee.color}
      color="#fff"
      size={size}
      borderRadius={assignee.kind === 'agent' ? '7px' : '50%'}
      title={`${assignee.name}${assignee.kind === 'agent' ? ' (agent)' : ''}`}
    />
  );
}

/** The placeholder for a card nobody owns. */
export function UnassignedAvatar({ size = 22 }: { size?: number }) {
  return <Avatar label="?" backgroundColor="var(--bg-3)" color="var(--text-2)" size={size} title="Unassigned" />;
}
