import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  ChannelApproval,
  ChannelMessage,
  ChannelPlatform,
  ChannelTestResult,
  ChannelWithStatus,
} from '@lofiaistudio/shared';
import {
  approveChannelReply,
  createChannel,
  deleteChannel,
  discoverChannel,
  fetchApprovals,
  fetchChannelMessages,
  fetchChannels,
  rejectChannelReply,
  sendChannelMessage,
  testChannel,
  testDraftToken,
  updateChannel,
  type ChannelInput,
} from '@/lib/services/channelsService';

/**
 * Channel reads and writes.
 *
 * The list is polled rather than pushed: the relay's phase lives on the server
 * and is cheap to read, which keeps the tab honest without a second WebSocket
 * protocol to maintain.
 */

export const channelKeys = {
  list: ['channels'] as const,
  messages: (channelId: string) => ['channels', channelId, 'messages'] as const,
  approvals: (channelId?: string) => ['channels', 'approvals', channelId ?? 'all'] as const,
};

/** Every channel, with its live relay phase and approval count. */
export function useChannels(options: { poll?: boolean } = {}) {
  return useQuery({
    queryKey: channelKeys.list,
    queryFn: fetchChannels,
    // Polling is on only while at least one channel is enabled. A disabled channel has no relay
    // to report, so a five-second read was pure noise (the server already skips it).
    refetchInterval:
      options.poll === false
        ? false
        : (query) => {
            const channels = query.state.data as ChannelWithStatus[] | undefined;
            return channels?.some((channel) => channel.enabled) ? 5_000 : false;
          },
  });
}

export function useChannelMessages(channelId: string | null) {
  return useQuery({
    queryKey: channelKeys.messages(channelId ?? ''),
    queryFn: () => fetchChannelMessages(channelId as string),
    enabled: Boolean(channelId),
  });
}

export function useApprovals(channelId?: string) {
  return useQuery({
    queryKey: channelKeys.approvals(channelId),
    queryFn: () => fetchApprovals(channelId),
  });
}

/** Invalidate every channel read (the list carries the counts the others show). */
function useInvalidateChannels() {
  const queryClient = useQueryClient();
  return () => void queryClient.invalidateQueries({ queryKey: channelKeys.list });
}

export function useCreateChannel() {
  const invalidate = useInvalidateChannels();
  return useMutation({ mutationFn: (input: ChannelInput) => createChannel(input), onSuccess: invalidate });
}

export function useUpdateChannel() {
  const invalidate = useInvalidateChannels();
  return useMutation({
    mutationFn: ({ channelId, input }: { channelId: string; input: ChannelInput }) => updateChannel(channelId, input),
    onSuccess: invalidate,
  });
}

export function useDeleteChannel() {
  const invalidate = useInvalidateChannels();
  return useMutation({ mutationFn: (channelId: string) => deleteChannel(channelId), onSuccess: invalidate });
}

/**
 * Verify a token. Not invalidated on success: the caller decides whether to save
 * the result, and re-saving is what changes the list.
 */
export function useTestChannel() {
  return useMutation({
    mutationFn: ({ channelId, botToken }: { channelId: string; botToken?: string }): Promise<ChannelTestResult> =>
      testChannel(channelId, botToken),
  });
}

/** Verify a token before saving it (the add dialog's Test button). */
export function useTestDraftToken() {
  return useMutation({
    mutationFn: (input: { token: string; platform?: ChannelPlatform }): Promise<ChannelTestResult> =>
      testDraftToken(input.token, input.platform),
  });
}

export function useDiscoverChannel() {
  const invalidate = useInvalidateChannels();
  return useMutation({
    mutationFn: (channelId: string): Promise<ChannelTestResult> => discoverChannel(channelId),
    onSuccess: invalidate,
  });
}

export function useSendChannelMessage(channelId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (text: string): Promise<ChannelMessage> => sendChannelMessage(channelId, text),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: channelKeys.messages(channelId) });
      void queryClient.invalidateQueries({ queryKey: channelKeys.list });
    },
  });
}

export function useResolveApproval() {
  const queryClient = useQueryClient();
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['channels', 'approvals'] });
    void queryClient.invalidateQueries({ queryKey: channelKeys.list });
  };
  const approve = useMutation({
    mutationFn: ({ approvalId, text }: { approvalId: string; text?: string }): Promise<ChannelApproval> =>
      approveChannelReply(approvalId, text),
    onSuccess: refresh,
  });
  const reject = useMutation({
    mutationFn: (approvalId: string): Promise<ChannelApproval> => rejectChannelReply(approvalId),
    onSuccess: refresh,
  });
  return { approve, reject };
}

export type { ChannelWithStatus };
