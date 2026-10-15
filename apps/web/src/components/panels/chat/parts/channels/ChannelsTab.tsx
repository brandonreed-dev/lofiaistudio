import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useCollection } from '@/lib/queries/collections';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { useChannelsStore } from '@/stores/channelsStore';
import { CHANNEL_PLATFORMS, platformMeta } from '@/lib/services/channelsService';
import { Select } from '@/components/ui/input';
import type { ChannelBehavior, ChannelPlatform } from '../../types';
import { AddChannelDialog } from './AddChannelDialog';

const BEHAVIORS: { value: ChannelBehavior; label: string }[] = [
  { value: 'respond', label: 'Respond automatically' },
  { value: 'approval', label: 'Ask approval' },
  { value: 'readonly', label: 'Read only' },
];

/**
 * Channels tab: the configured channels plus the platform tiles that open the
 * add dialog. Channels are local-only in this build, so the status reads
 * "Local"/"Paused" — never a live bot that does not exist yet.
 */
export function ChannelsTab() {
  const channels = useChannelsStore((s) => s.channels);
  const removeChannel = useChannelsStore((s) => s.removeChannel);
  const toggleChannel = useChannelsStore((s) => s.toggleChannel);
  const setBehavior = useChannelsStore((s) => s.setBehavior);
  const { data: agents = [] } = useCollection('agents');
  const pushToast = useOrchestrationStore((s) => s.pushToast);
  const [dialogPlatform, setDialogPlatform] = useState<ChannelPlatform | null>(null);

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
            onClick={() => setDialogPlatform('slack')}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
          >
            <Plus size={14} />
            Add channel
          </button>
        </div>
        <p className="mb-4 mt-0.5 text-[13.5px] text-[var(--text-2)]">
          Let you and your agents talk where your team already is. Bots run locally and relay through your own tokens.
        </p>
        <div
          className="overflow-hidden rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)]"
          data-testid="channel-list"
        >
          {channels.length === 0 ? (
            <div className="p-8 text-center text-sm text-[var(--text-2)]">
              No channels yet. Connect a platform below.
            </div>
          ) : (
            channels.map((channel) => {
              const meta = platformMeta(channel.platform);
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
                    <div className="mt-0.5 flex flex-wrap gap-1">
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
                    </div>
                  </div>
                  <Select
                    value={channel.behavior}
                    onChange={(e) => setBehavior(channel.id, e.target.value as ChannelBehavior)}
                    aria-label={`Behavior for ${channel.name}`}
                    className="w-auto"
                  >
                    {BEHAVIORS.map((entry) => (
                      <option key={entry.value} value={entry.value}>
                        {entry.label}
                      </option>
                    ))}
                  </Select>
                  <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-[var(--text-3)]">
                    <span
                      className={`h-[7px] w-[7px] rounded-full ${channel.enabled ? 'bg-green-500' : 'bg-[var(--bg-4)]'}`}
                    />
                    {channel.enabled ? 'Local' : 'Paused'}
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={channel.enabled}
                    aria-label={`Enable ${channel.name}`}
                    className={toggleClass(channel.enabled)}
                    onClick={() => toggleChannel(channel.id)}
                  />
                  <button
                    type="button"
                    aria-label={`Remove ${channel.name}`}
                    title="Remove channel"
                    onClick={() => {
                      removeChannel(channel.id);
                      pushToast('Channel removed');
                    }}
                    className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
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
          {CHANNEL_PLATFORMS.map((entry) => (
            <button
              key={entry.id}
              type="button"
              onClick={() => setDialogPlatform(entry.id)}
              className="flex cursor-pointer items-center gap-3 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] p-3.5 text-left transition-colors hover:border-[var(--accent)]"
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
                <div className="text-xs text-[var(--text-3)]">Connect</div>
              </div>
            </button>
          ))}
        </div>
      </div>

      {dialogPlatform && (
        <AddChannelDialog
          initialPlatform={dialogPlatform}
          onClose={() => setDialogPlatform(null)}
          onConnected={pushToast}
        />
      )}
    </div>
  );
}
