import { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { CheckCircle2, XCircle } from 'lucide-react';
import type { ChannelTestResult } from '@lofiaistudio/shared';
import { useCollection } from '@/lib/queries/collections';
import { useCreateChannel, useTestDraftToken } from '@/lib/queries/channels';
import {
  CHANNEL_PLATFORM_META,
  credentialFields,
  isPlatformImplemented,
  platformBlocker,
} from '@/lib/services/channelsService';
import { Field } from '@/components/ui/field';
import { Input, Select } from '@/components/ui/input';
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
  /** Reports the outcome once the channel is saved. */
  onConnected: (message: string) => void;
}

/**
 * "Add channel" dialog.
 *
 * The token is verified **before** anything is saved, so a typo never leaves a
 * half-configured channel behind. Saving enables the channel, which starts the
 * relay: the bot then picks the chat up from the first message it receives, so
 * there is no separate wiring step.
 */
export function AddChannelDialog({ initialPlatform, onClose, onConnected }: AddChannelDialogProps) {
  const createChannel = useCreateChannel();
  const testToken = useTestDraftToken();
  const { data: agents = [] } = useCollection('agents');

  const [platform, setPlatform] = useState<ChannelPlatform>(initialPlatform);
  const [credentials, setCredentials] = useState<Record<string, string>>({
    botToken: '',
    appToken: '',
    homeserverUrl: '',
  });
  const [name, setName] = useState('');
  const [agentId, setAgentId] = useState(agents[0]?.id ?? '');
  const [behavior, setBehavior] = useState<ChannelBehavior>('approval');
  const [result, setResult] = useState<ChannelTestResult | null>(null);

  const implemented = isPlatformImplemented(platform);
  /** Why this platform cannot work here at all, when that is permanent (webhook-only APIs). */
  const blocker = platformBlocker(platform);
  // A verified token is the gate: editing it again requires a fresh test.
  const verified = result?.success === true;
  const canSave = verified && Boolean(name.trim()) && !createChannel.isPending;

  const fields = credentialFields(platform);
  const botToken = credentials.botToken ?? '';
  const onCredentialChange = (key: string, value: string) => {
    setCredentials((current) => ({ ...current, [key]: value }));
    setResult(null);
  };

  const runTest = () => {
    testToken.mutate({ token: botToken, platform }, { onSuccess: (outcome) => setResult(outcome) });
  };

  const save = () => {
    createChannel.mutate(
      {
        platform,
        name: name.trim(),
        botToken,
        appToken: credentials.appToken ?? '',
        homeserverUrl: credentials.homeserverUrl ?? '',
        agentIds: agentId ? [agentId] : [],
        behavior,
        enabled: true,
      },
      {
        onSuccess: (channel) => {
          const nextStep =
            platform === 'slack'
              ? 'Run Discover to pick the conversation, or message the app in Slack — it will answer.'
              : 'Message your bot in Telegram — it will pick up the chat and reply.';
          onConnected(`${channel.name} saved. ${nextStep}`);
        },
        onError: () => onConnected('Could not save the channel.'),
      },
    );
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
            The bot token is encrypted on this machine and never sent back to the browser.
          </Dialog.Description>

          <div className="mt-4 flex flex-col gap-3">
            <Field label="Platform" {...(blocker ? { hint: blocker } : {})}>
              <Select value={platform} onChange={(event) => setPlatform(event.target.value as ChannelPlatform)}>
                {CHANNEL_PLATFORM_META.map((entry) => (
                  <option key={entry.id} value={entry.id} disabled={!isPlatformImplemented(entry.id)}>
                    {entry.label}
                    {isPlatformImplemented(entry.id) ? '' : ' (coming soon)'}
                  </option>
                ))}
              </Select>
            </Field>

            {fields.map((field) => (
              <Field key={field.key} label={field.label} hint={field.hint}>
                <Input
                  aria-label={field.label}
                  value={credentials[field.key] ?? ''}
                  onChange={(event) => onCredentialChange(field.key, event.target.value)}
                  placeholder={field.placeholder}
                  autoComplete="off"
                  spellCheck={false}
                />
              </Field>
            ))}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={runTest}
                disabled={!implemented || !botToken.trim() || testToken.isPending}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors disabled:cursor-not-allowed disabled:opacity-50"
              >
                {testToken.isPending ? 'Testing…' : 'Test connection'}
              </button>
              {verified && (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent)]">
                  <CheckCircle2 size={13} />
                  Connected as {result?.identity}
                </span>
              )}
            </div>

            {result && !result.success && (
              <div className="rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-3 py-2 text-xs">
                <div className="flex items-start gap-1.5 font-semibold text-red-500">
                  <XCircle size={13} className="mt-px shrink-0" />
                  <span>{result.error}</span>
                </div>
                {result.hint && <p className="mt-1 text-[var(--text-2)]">{result.hint}</p>}
              </div>
            )}

            <Field label="Channel name" hint="Just a label for this list.">
              <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="Brandon DM" />
            </Field>

            {agents.length > 0 ? (
              <Field label="Agent">
                <Select value={agentId} onChange={(event) => setAgentId(event.target.value)}>
                  {agents.map((agent) => (
                    <option key={agent.id} value={agent.id}>
                      {agent.name}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : (
              <p className="text-xs text-[var(--text-3)]">
                No agents yet — the channel will answer with the default text model. Create one under Agents to give it
                a persona.
              </p>
            )}

            <Field label="Behavior">
              <Select value={behavior} onChange={(event) => setBehavior(event.target.value as ChannelBehavior)}>
                {BEHAVIORS.map((entry) => (
                  <option key={entry.value} value={entry.value}>
                    {entry.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="mt-5 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={save}
              disabled={!canSave}
              title={verified ? undefined : 'Test the token first'}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff] disabled:cursor-not-allowed disabled:opacity-50"
            >
              Save channel
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
