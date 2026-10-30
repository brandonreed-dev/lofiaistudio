import { useChannels } from '@/lib/queries/channels';
import { channelPendingApprovals } from '../navBadges';

/**
 * How many channel drafts are waiting for a human.
 *
 * The **Chat** nav badge and the assistant dock's top-bar trigger both render this number, from the
 * same polled `GET /api/channels` read — so "something needs me" cannot mean one figure in the sidebar
 * and another in the top bar. React Query dedupes the two subscriptions.
 */
export function usePendingApprovals(): number {
  const { data: channels = [] } = useChannels();
  return channelPendingApprovals(channels);
}
