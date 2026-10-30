import { useState } from 'react';
import { ArrowLeft, Check, Send, X } from 'lucide-react';
import type { ChannelBehavior, ChannelWithStatus } from '@lofiaistudio/shared';
import {
  useApprovals,
  useChannelMessages,
  useChannels,
  useResolveApproval,
  useSendChannelMessage,
} from '@/lib/queries/channels';
import { platformMeta } from '@/lib/services/channelsService';
import { Textarea } from '@/components/ui/input';
import { useOrchestrationStore } from '@/stores/orchestrationStore';

/**
 * The dock's Channels tab: what the relays are doing, the transcript of one, and the drafts waiting
 * for a human.
 *
 * It is deliberately **not** a second channel manager — connecting, token dialogs, discover and the
 * per-channel settings stay in Chat → Channels, and this tab says so rather than offering a form that
 * would duplicate them. What it does offer is the two things the assistant's own badge points at: a
 * reply, and Approve / Discard on a held draft.
 */

const BEHAVIOUR_LABEL: Record<ChannelBehavior, string> = {
  respond: 'Respond automatically',
  approval: 'Ask approval',
  readonly: 'Read only',
};

/** The relay's phase in words. `stopped` is "Paused": the relay is not trying, which is not an error. */
function relayLabel(channel: ChannelWithStatus): string {
  switch (channel.relay?.phase) {
    case 'polling':
      return 'Live';
    case 'connecting':
      return 'Connecting';
    case 'retrying':
      return 'Reconnecting';
    default:
      return 'Paused';
  }
}

export function AssistantChannelsTab() {
  const { data: channels = [] } = useChannels({ poll: false });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = channels.find((channel) => channel.id === selectedId) ?? null;

  if (selected) return <ChannelThread channel={selected} onBack={() => setSelectedId(null)} />;

  if (channels.length === 0) {
    return (
      <div className="flex-1 px-4 py-8 text-center text-[12.5px] text-[var(--text-2)]">
        <p>No channels yet.</p>
        <p className="mt-1 text-[11.5px] text-[var(--text-3)]">
          Connect one in Chat → Channels. This tab lists what that manager created.
        </p>
      </div>
    );
  }

  return (
    <ul className="flex-1 overflow-y-auto">
      {channels.map((channel) => (
        <li key={channel.id}>
          <button
            type="button"
            onClick={() => setSelectedId(channel.id)}
            className="flex w-full cursor-pointer items-center gap-2.5 border-b border-[var(--border-c)] px-3.5 py-2.5 text-left transition-colors hover:bg-[var(--bg-3)]"
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-semibold">{channel.name}</span>
              <span
                className="block truncate text-[11.5px] text-[var(--text-2)]"
                title={channel.relay?.lastError ?? undefined}
              >
                {platformMeta(channel.platform).label} · {BEHAVIOUR_LABEL[channel.behavior]} · {relayLabel(channel)}
              </span>
            </span>
            {channel.pendingApprovals > 0 && (
              <span className="shrink-0 rounded-full bg-[var(--red)] px-1.5 py-px text-[10px] font-bold text-white">
                {channel.pendingApprovals}
              </span>
            )}
          </button>
        </li>
      ))}
    </ul>
  );

  /**
   * One channel: its transcript, the drafts it is holding, and a reply box.
   *
   * The reply goes out through the same `POST /api/channels/:id/messages` the Chat tab uses, so this is
   * a second view of one write path rather than a second implementation of it.
   */
  function ChannelThread({ channel, onBack }: { channel: ChannelWithStatus; onBack: () => void }) {
    const pushToast = useOrchestrationStore((s) => s.pushToast);
    const { data: messages = [] } = useChannelMessages(channel.id);
    const { data: approvals = [] } = useApprovals(channel.id);
    const { approve, reject } = useResolveApproval();
    const send = useSendChannelMessage(channel.id);
    const [draft, setDraft] = useState('');

    const pending = approvals.filter((approval) => approval.status === 'pending' && approval.channelId === channel.id);

    const submit = () => {
      const text = draft.trim();
      if (!text) return;
      send.mutate(text, {
        onSuccess: () => setDraft(''),
        onError: (error) => pushToast(error instanceof Error ? error.message : 'Could not send the message'),
      });
    };

    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-center gap-2 border-b border-[var(--border-c)] px-2 py-1.5">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to channels"
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-[var(--text-2)] hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
          >
            <ArrowLeft size={14} />
          </button>
          <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold">{channel.name}</span>
          <span className="rounded-full bg-[var(--bg-3)] px-2 py-px text-[10.5px] font-semibold text-[var(--text-2)]">
            {BEHAVIOUR_LABEL[channel.behavior]}
          </span>
        </div>

        {pending.length > 0 && (
          <section aria-label="Held drafts" className="border-b border-[var(--border-c)] bg-[var(--bg-0)] p-2.5">
            <p className="mb-1 text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--text-3)]">
              Waiting for you · {pending.length}
            </p>
            {pending.map((approval) => (
              <div key={approval.id} className="mb-2 last:mb-0 rounded-lg border border-[var(--border-c)] p-2">
                <p className="text-[11px] text-[var(--text-3)]">They said: {approval.inboundText}</p>
                <p className="mt-1 text-[12px] text-[var(--text-1)]">{approval.draftReply}</p>
                <div className="mt-1.5 flex gap-1.5">
                  <button
                    type="button"
                    disabled={approve.isPending}
                    onClick={() =>
                      approve.mutate(
                        { approvalId: approval.id },
                        {
                          onSuccess: () => pushToast('Reply sent'),
                          onError: () => pushToast('Could not send the reply — check the channel error.'),
                        },
                      )
                    }
                    className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border border-[var(--accent)] bg-[var(--accent)] px-2 text-[11px] font-semibold text-white disabled:opacity-50"
                  >
                    <Check size={11} /> Approve &amp; send
                  </button>
                  <button
                    type="button"
                    disabled={reject.isPending}
                    onClick={() =>
                      reject.mutate(approval.id, {
                        onSuccess: () => pushToast('Draft discarded'),
                        onError: () => pushToast('Could not discard the draft.'),
                      })
                    }
                    className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-[11px] font-semibold disabled:opacity-50"
                  >
                    <X size={11} /> Discard
                  </button>
                </div>
              </div>
            ))}
          </section>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto p-2.5">
          {messages.length === 0 ? (
            <p className="py-6 text-center text-[12px] text-[var(--text-2)]">Nothing in this transcript yet.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {messages.map((message) => (
                <li
                  key={message.id}
                  className={`max-w-[88%] rounded-lg px-2.5 py-1.5 text-[12.5px] ${
                    message.direction === 'out'
                      ? 'self-end bg-[var(--accent)] text-white'
                      : 'self-start bg-[var(--bg-3)] text-[var(--text-1)]'
                  }`}
                >
                  {message.content}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="border-t border-[var(--border-c)] p-2.5">
          <div className="flex items-end gap-1.5">
            <Textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              rows={1}
              aria-label={`Reply in ${channel.name}`}
              placeholder={channel.behavior === 'readonly' ? 'Send as you — the agent stays silent here' : 'Reply…'}
              className="max-h-[80px] min-h-[34px] flex-1"
            />
            <button
              type="button"
              onClick={submit}
              disabled={!draft.trim() || send.isPending}
              title="Send"
              aria-label="Send reply"
              className="grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-md bg-[var(--accent)] text-white disabled:opacity-40"
            >
              <Send size={13} />
            </button>
          </div>
          <p className="mt-1 text-center text-[10.5px] text-[var(--text-3)]">
            Connecting, editing and removing channels lives in Chat → Channels.
          </p>
        </div>
      </div>
    );
  }
}
