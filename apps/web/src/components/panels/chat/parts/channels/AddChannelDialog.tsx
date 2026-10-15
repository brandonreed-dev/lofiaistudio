import { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useCollection } from '@/lib/queries/collections';
import { CHANNEL_PLATFORMS, verifyChannelToken } from '@/lib/services/channelsService';
import { Field } from '@/components/ui/field';
import { Input, Select } from '@/components/ui/input';
import { useChannelsStore } from '@/stores/channelsStore';
import type { ChannelBehavior, ChannelPlatform } from '../../types';

const BEHAVIORS: { value: ChannelBehavior; label: string }[] = [
  { value: 'respond', label: 'Respond automatically' },
  { value: 'approval', label: 'Ask approval' },
  { value: 'readonly', label: 'Read only' },
];

interface AddChannelDialogProps {
  /** Platform preselected by the tile that opened the dialog. */
  initialPlatform: ChannelPlatform;
  onClose: () => void;
  /** Reports the honest connection result (relays are deferred). */
  onConnected: (message: string) => void;
}

/**
 * "Add channel" dialog. The token is stored locally with the channel; the
 * platform relay is deferred, so `verifyChannelToken` returns the reason the UI
 * reports instead of a fake success.
 */
export function AddChannelDialog({ initialPlatform, onClose, onConnected }: AddChannelDialogProps) {
  const addChannel = useChannelsStore((s) => s.addChannel);
  const { data: agents = [] } = useCollection('agents');
  const [platform, setPlatform] = useState<ChannelPlatform>(initialPlatform);
  const [token, setToken] = useState('');
  const [name, setName] = useState('');
  const [agentId, setAgentId] = useState(agents[0]?.id ?? '');
  const [behavior, setBehavior] = useState<ChannelBehavior>('approval');

  const connect = async () => {
    const result = await verifyChannelToken(platform, token);
    addChannel({
      platform,
      name,
      workspace: token.trim() ? 'Token saved locally' : 'New connection',
      agentIds: agentId ? [agentId] : [],
      behavior,
    });
    onConnected(result.reason);
    onClose();
  };

  return (
    <Dialog.Root
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(460px,92vw)] -translate-x-1/2 -translate-y-1/2 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] p-5">
          <Dialog.Title className="text-sm font-semibold">Add channel</Dialog.Title>
          <Dialog.Description className="mt-1 text-xs text-[var(--text-2)]">
            Tokens are stored on this machine only. Platform relays are not enabled in this build.
          </Dialog.Description>

          <div className="mt-4 flex flex-col gap-3">
            <Field label="Platform">
              <Select value={platform} onChange={(e) => setPlatform(e.target.value as ChannelPlatform)}>
                {CHANNEL_PLATFORMS.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.label}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label="Bot token / webhook URL">
              <Input
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="Paste token"
                autoComplete="off"
              />
            </Field>

            <Field label="Channel or room">
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="#general" />
            </Field>

            {agents.length > 0 ? (
              <Field label="Agent">
                <Select value={agentId} onChange={(e) => setAgentId(e.target.value)}>
                  {agents.map((agent) => (
                    <option key={agent.id} value={agent.id}>
                      {agent.name}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : (
              <p className="text-xs text-[var(--text-3)]">
                No agents yet — create one under Agents, then add it to this channel.
              </p>
            )}

            <Field label="Behavior">
              <Select value={behavior} onChange={(e) => setBehavior(e.target.value as ChannelBehavior)}>
                {BEHAVIORS.map((entry) => (
                  <option key={entry.value} value={entry.value}>
                    {entry.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void connect()}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
            >
              Connect
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
