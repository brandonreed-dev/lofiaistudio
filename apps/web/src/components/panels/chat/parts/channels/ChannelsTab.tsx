import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useCollection } from '@/lib/queries/collections';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { useChannels, useDeleteChannel, useUpdateChannel } from '@/lib/queries/channels';
import { CHANNEL_PLATFORM_META, isPlatformImplemented, platformMeta } from '@/lib/services/channelsService';
import { Select } from '@/components/ui/input';
import type { ChannelBehavior, ChannelPlatform } from '../../types';
import { AddChannelDialog } from './AddChannelDialog';
import { PendingApprovals } from './PendingApprovals';
import { TranscriptDialog } from './TranscriptDialog';

const BEHAVIORS: { value: ChannelBehavior; label: string }[] = [
  { value: 'respond', label: 'Respond automatically' },
  { value: 'approval', label: 'Ask approval' },
  { value: 'readonly', label: 'Read only' },
];

/** How a relay phase reads on the row. */
const PHASE_META: Record<string, { label: string; dot: string }> = {
  polling: { label: 'Live', dot: 'bg-green-500' },
  connecting: { label: 'Connecting', dot: 'bg-amber-500' },
  retrying: { label: 'Reconnecting', dot: 'bg-amber-500' },
  stopped: { label: 'Paused', dot: 'bg-[var(--bg-4)]' },
};

interface ChannelsTabProps {
  /** Reports what the server actually did, so failures are never silent. */
  onFeedback: (message: string) => void;
}

/**
 * Channels tab: the configured channels with their live relay phase, the
 * approval queue, and the platform tiles.
 *
 * The status it shows is the relay's real phase, and every failure carries the
 * server's own wording — a refused token, a bot already being polled elsewhere,
 * a chat that has not been messaged yet — rather than a generic error.
 */
export function ChannelsTab({ onFeedback }: ChannelsTabProps) {
  const { data: channels = [], isLoading } = useChannels();
  const { data: agents = [] } = useCollection('agents');
  const updateChannel = useUpdateChannel();
  const deleteChannel = useDeleteChannel();
  const pushToast = useOrchestrationStore((s) => s.pushToast);
  const [dialogPlatform, setDialogPlatform] = useState<ChannelPlatform | null>(null);
  const [transcriptId, setTranscriptId] = useState<string | null>(null);

  const agentName = (id: string) => agents.find((agent) => agent.id === id)?.name ?? id.slice(0, 6);

  const toggleClass = (on: boolean) =>
    on
      ? "relative h-[19px] w-[34px] shrink-0 cursor-pointer rounded-[10px] border-none p-0 transition-colors after:absolute after:top-0.5 after:h-[15px] after:w-[15px] after:rounded-full after:bg-white after:content-[''] bg-[var(--accent)] after:left-[17px]"
      : "relative h-[19px] w-[34px] shrink-0 cursor-pointer rounded-[10px] border-none p-0 transition-colors after:absolute after:top-0.5 after:h-[15px] after:w-[15px] after:rounded-full after:bg-white after:content-[''] bg-[var(--bg-4)] after:left-0.5";

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[980px]">
        <div className="flex items-center gap-2">
          <h2 className="mr-auto text-[22px] font-bold tracking-[-0.015em]">Channels</h2>
          <button
            type="button"
            onClick={() => setDialogPlatform('telegram')}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
          >
            <Plus size={14} />
            Add channel
          </button>
        </div>
        <p className="mb-4 mt-0.5 text-[13.5px] text-[var(--text-2)]">
          Let you and your agents talk where your team already is. Bots run locally and relay through your own tokens.
        </p>

        <PendingApprovals onFeedback={onFeedback} />
        <div
          className="overflow-hidden rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)]"
          data-testid="channel-list"
        >
          {isLoading ? (
            <div className="p-8 text-center text-sm text-[var(--text-2)]">Loading channels…</div>
          ) : channels.length === 0 ? (
            <div className="p-8 text-center text-sm text-[var(--text-2)]">
              No channels yet. Connect a platform below.
            </div>
          ) : (
            channels.map((channel) => {
              const meta = platformMeta(channel.platform);
              const phase = PHASE_META[channel.relay.phase] ?? PHASE_META.stopped!;
              const broken = Boolean(channel.lastError);
              return (
                <div
                  key={channel.id}
                  className="flex items-center gap-3 border-b border-[var(--border-c)] px-3.5 py-2.5 transition-colors last:border-b-0 hover:bg-[var(--bg-2)]"
                >
                  <div
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] font-extrabold text-white"
                    style={{ background: meta.color }}
                    aria-hidden
                  >
                    {meta.glyph}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13.5px] font-semibold">
                      {channel.name} <span className="font-normal text-[var(--text-3)]">· {channel.workspace}</span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1">
                      {channel.agentIds.length === 0 ? (
                        <span className="text-[11px] text-[var(--text-3)]">No agents</span>
                      ) : (
                        channel.agentIds.map((id) => (
                          <span
                            key={id}
                            className="rounded-full bg-[var(--accent)]/15 px-2 py-px text-[11px] font-semibold text-[var(--accent)]"
                          >
                            {agentName(id)}
                          </span>
                        ))
                      )}
                      {channel.pendingApprovals > 0 && (
                        <span className="rounded-full bg-amber-500/15 px-2 py-px text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                          {channel.pendingApprovals} to approve
                        </span>
                      )}
                      {channel.lastError && (
                        <span
                          className="max-w-[220px] truncate text-[11px] text-[var(--text-3)]"
                          title={channel.lastError}
                        >
                          {channel.lastError}
                        </span>
                      )}
                    </div>
                  </div>
                  <Select
                    value={channel.behavior}
                    onChange={(e) =>
                      updateChannel.mutate(
                        { channelId: channel.id, input: { behavior: e.target.value as ChannelBehavior } },
                        { onError: () => onFeedback('Could not change the behaviour.') },
                      )
                    }
                    aria-label={`Behavior for ${channel.name}`}
                    className="w-auto"
                  >
                    {BEHAVIORS.map((entry) => (
                      <option key={entry.value} value={entry.value}>
                        {entry.label}
                      </option>
                    ))}
                  </Select>
                  <button
                    type="button"
                    onClick={() => setTranscriptId(channel.id)}
                    className="inline-flex h-7 shrink-0 cursor-pointer items-center rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors"
                  >
                    Transcript
                  </button>
                  <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-[var(--text-3)]">
                    <span className={`h-[7px] w-[7px] rounded-full ${broken ? 'bg-red-500' : phase.dot}`} />
                    {broken ? 'Error' : phase.label}
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={channel.enabled}
                    aria-label={`Enable ${channel.name}`}
                    className={toggleClass(channel.enabled)}
                    onClick={() =>
                      updateChannel.mutate(
                        { channelId: channel.id, input: { enabled: !channel.enabled } },
                        { onError: () => onFeedback('Could not change the channel.') },
                      )
                    }
                  />
                  <button
                    type="button"
                    aria-label={`Remove ${channel.name}`}
                    title="Remove channel"
                    onClick={() =>
                      deleteChannel.mutate(channel.id, {
                        onSuccess: () => pushToast('Channel removed'),
                        onError: () => onFeedback('Could not remove the channel.'),
                      })
                    }
                    className="inline-flex h-6 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              );
            })
          )}
        </div>

        <h2 className="mb-2.5 mt-6 text-[16px] font-semibold">Connect a platform</h2>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-3">
          {CHANNEL_PLATFORM_META.map((entry) => {
            const implemented = isPlatformImplemented(entry.id);
            return (
              <button
                key={entry.id}
                type="button"
                onClick={() => setDialogPlatform(entry.id)}
                disabled={!implemented}
                className="flex cursor-pointer items-center gap-3 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] p-3.5 text-left transition-colors hover:border-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-[var(--border-c)]"
              >
                <div
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] font-extrabold text-white"
                  style={{ background: entry.color }}
                  aria-hidden
                >
                  {entry.glyph}
                </div>
                <div>
                  <b className="text-[13.5px]">{entry.label}</b>
                  <div className="text-xs text-[var(--text-3)]">{implemented ? 'Connect' : 'Coming soon'}</div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {dialogPlatform && (
        <AddChannelDialog
          initialPlatform={dialogPlatform}
          onClose={() => setDialogPlatform(null)}
          onConnected={onFeedback}
        />
      )}

      {transcriptId && (
        <TranscriptDialog
          channelId={transcriptId}
          channelName={channels.find((c) => c.id === transcriptId)?.name ?? 'Channel'}
          onClose={() => setTranscriptId(null)}
          onFeedback={onFeedback}
        />
      )}
    </div>
  );
}
