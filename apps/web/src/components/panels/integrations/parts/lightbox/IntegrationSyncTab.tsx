import { Field } from '@/components/ui/field';
import { Input, Select } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import type { IntegrationDraft, IntegrationSourceRecord } from '../../types';

/**
 * The second tab — "Sync Settings & Relay Rules".
 *
 * Only three kinds have real fields behind it: a mailbox has `syncEnabled` and
 * `syncIntervalMinutes`, a relay has `enabled` and `behavior`, and a third-party
 * integration has the `status` the Tasks board reads. The other three kinds do not
 * render this tab at all (see `row.capabilities.tabs`), because an empty tab is a
 * promise the panel cannot keep.
 */
export function IntegrationSyncTab({
  record,
  draft,
  patch,
}: {
  record: IntegrationSourceRecord;
  draft: IntegrationDraft;
  patch: (partial: Partial<IntegrationDraft>) => void;
}) {
  if (record.kind === 'account') {
    return (
      <div className="flex flex-col gap-3.5">
        <div className="flex items-center gap-3 rounded-xl border border-[var(--border-c)] bg-[var(--bg-2)] px-3.5 py-3">
          <div className="flex-1">
            <b className="block text-[13px]">Keep this mailbox in sync</b>
            <span className="text-[11.5px] text-[var(--text-2)]">
              Off stops both the live connection and the polling fallback.
            </span>
          </div>
          <Switch
            checked={draft.account.syncEnabled}
            label="Keep this mailbox in sync"
            onChange={(checked) => patch({ account: { ...draft.account, syncEnabled: checked } })}
          />
        </div>
        <Field
          label="Poll interval (minutes)"
          hint="The fallback used when a live IMAP connection cannot be held. New mail is fetched as it arrives when it can."
        >
          <Input
            type="number"
            min={1}
            value={draft.account.syncIntervalMinutes}
            onChange={(event) => patch({ account: { ...draft.account, syncIntervalMinutes: event.target.value } })}
          />
        </Field>
      </div>
    );
  }

  if (record.kind === 'channel') {
    return (
      <div className="flex flex-col gap-3.5">
        <div className="flex items-center gap-3 rounded-xl border border-[var(--border-c)] bg-[var(--bg-2)] px-3.5 py-3">
          <div className="flex-1">
            <b className="block text-[13px]">Relay enabled</b>
            <span className="text-[11.5px] text-[var(--text-2)]">
              The relay long-polls the platform while this is on. Telegram allows one consumer per bot token.
            </span>
          </div>
          <Switch checked={draft.enabled} label="Relay enabled" onChange={(checked) => patch({ enabled: checked })} />
        </div>
        <Field
          label="Behaviour"
          hint="Read only records the transcript; Ask approval holds each reply until you approve it."
        >
          <Select
            value={draft.behavior}
            onChange={(event) => patch({ behavior: event.target.value as IntegrationDraft['behavior'] })}
          >
            <option value="respond">Respond automatically</option>
            <option value="approval">Ask approval</option>
            <option value="readonly">Read only</option>
          </Select>
        </Field>
        <Field label="Agents" hint="Which agents may speak here — changed in Chat → Channels.">
          <p className="text-[13px] text-[var(--text-2)]">
            {record.channel.agentIds.length > 0
              ? `${record.channel.agentIds.length} agent(s) attached`
              : 'None attached'}
          </p>
        </Field>
      </div>
    );
  }

  if (record.kind === 'third-party') {
    return (
      <div className="flex flex-col gap-3.5">
        <Field label="Connection status" hint="What the Tasks board reads when it lists this tracker.">
          <Select
            value={draft.status}
            onChange={(event) => patch({ status: event.target.value as IntegrationDraft['status'] })}
          >
            <option value="connected">Connected</option>
            <option value="needs_config">Needs configuration</option>
            <option value="disconnected">Disconnected</option>
          </Select>
        </Field>
        <p className="text-xs text-[var(--text-2)]">
          The Studio stores this row and reports it; it does not import or export issues from a tracker yet.
        </p>
      </div>
    );
  }

  return null;
}
