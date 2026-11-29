import { Field } from '@/components/ui/field';
import { Input, Select, Textarea } from '@/components/ui/input';
import { RUNTIME_LABELS, craftAppDefinition } from '@lofiaistudio/shared';
import type { IntegrationDraft, IntegrationRow, IntegrationSourceRecord } from '../../types';

/**
 * The credentials tab.
 *
 * What is rendered here is what the kind can actually store — the same capability
 * rule the row buttons follow:
 *
 * - **cloud** — a write-only API key and a base URL.
 * - **account** — the real IMAP/SMTP settings, with both passwords write-only.
 * - **channel** — a write-only bot token; the chat id is discovered, not typed.
 * - **third-party** — the fields the `integrations` collection holds.
 * - **runtime / calendar** — read-only facts, because neither has an editable
 *   field: a runtime's endpoint comes from its adapter and a calendar's from the
 *   server's sync state.
 */
export function IntegrationCredentialsTab({
  record,
  row,
  draft,
  patch,
  patchAccount,
}: {
  record: IntegrationSourceRecord;
  /** Absent for a record that does not exist yet (a new integration). */
  row?: IntegrationRow | undefined;
  draft: IntegrationDraft;
  patch: (partial: Partial<IntegrationDraft>) => void;
  patchAccount: (partial: Partial<IntegrationDraft['account']>) => void;
}) {
  switch (record.kind) {
    case 'cloud':
      return (
        <div className="flex flex-col gap-3.5">
          <Field
            label="API key"
            hint={
              record.provider.apiKey
                ? 'A key is already stored (encrypted at rest). Leave this blank to keep it.'
                : 'Stored encrypted at rest; it is never returned to the browser.'
            }
          >
            <Input
              type="password"
              autoComplete="off"
              placeholder={record.provider.apiKey ? '•••••••• (stored)' : 'sk-…'}
              value={draft.apiKey}
              onChange={(event) => patch({ apiKey: event.target.value })}
            />
          </Field>
          <Field label="Base URL" hint="Leave blank to use the provider's own endpoint.">
            <Input
              className="font-mono"
              placeholder={`https://api.${record.provider.id}.com/v1`}
              value={draft.baseUrl}
              onChange={(event) => patch({ baseUrl: event.target.value })}
            />
          </Field>
          <Field label="Models" hint="Fixed by the provider catalogue.">
            <p className="text-[13px] text-[var(--text-2)]">{row?.modalities?.join(' · ') ?? '—'}</p>
          </Field>
        </div>
      );

    case 'account': {
      const account = draft.account;
      return (
        <div className="flex flex-col gap-3.5">
          <div className="grid grid-cols-2 gap-3.5">
            <Field label="Display label">
              <Input value={account.label} onChange={(event) => patchAccount({ label: event.target.value })} />
            </Field>
            <Field label="Mailbox address">
              <Input
                type="email"
                value={account.email}
                onChange={(event) => patchAccount({ email: event.target.value })}
              />
            </Field>
          </div>

          <h3 className="text-[13px] font-semibold">IMAP (incoming)</h3>
          <div className="grid grid-cols-2 gap-3.5">
            <Field label="Host">
              <Input value={account.imapHost} onChange={(event) => patchAccount({ imapHost: event.target.value })} />
            </Field>
            <Field label="Port">
              <Input
                type="number"
                value={account.imapPort}
                onChange={(event) => patchAccount({ imapPort: event.target.value })}
              />
            </Field>
            <Field label="Security">
              <Select
                value={account.imapSecurity}
                onChange={(event) =>
                  patchAccount({ imapSecurity: event.target.value as IntegrationDraft['account']['imapSecurity'] })
                }
              >
                <option value="ssl">SSL (993)</option>
                <option value="starttls">STARTTLS (143)</option>
                <option value="none">None</option>
              </Select>
            </Field>
            <Field label="Username">
              <Input
                value={account.imapUsername}
                onChange={(event) => patchAccount({ imapUsername: event.target.value })}
              />
            </Field>
          </div>
          <Field label="Password" hint="Write-only. Leave blank to keep the stored password.">
            <Input
              type="password"
              autoComplete="new-password"
              placeholder={record.account.imapPassword ? '•••••••• (stored)' : ''}
              value={account.imapPassword}
              onChange={(event) => patchAccount({ imapPassword: event.target.value })}
            />
          </Field>
        </div>
      );
    }
    case 'channel':
      return (
        <div className="flex flex-col gap-3.5">
          <Field
            label="Bot token"
            hint={
              record.channel.botToken
                ? 'A token is stored (encrypted at rest). Leave this blank to keep it.'
                : 'From @BotFather. Verified with Test before it is used.'
            }
          >
            <Input
              type="password"
              autoComplete="off"
              placeholder={record.channel.botToken ? '•••••••• (stored)' : '123456789:AAH…'}
              value={draft.botToken}
              onChange={(event) => patch({ botToken: event.target.value })}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3.5">
            <Field label="Platform" hint="Fixed once the channel exists.">
              <p className="text-[13px] text-[var(--text-2)]">{record.channel.platform}</p>
            </Field>
            <Field label="Chat" hint="Adopted from the platform on first contact.">
              <p className="text-[13px] text-[var(--text-2)]">
                {record.channel.chatTitle ?? record.channel.chatId ?? 'Not discovered yet'}
              </p>
            </Field>
          </div>
        </div>
      );

    case 'third-party':
      return (
        <div className="flex flex-col gap-3.5">
          <div className="grid grid-cols-2 gap-3.5">
            <Field label="Name">
              <Input value={draft.name} onChange={(event) => patch({ name: event.target.value })} />
            </Field>
            <Field label="Category">
              <Input value={draft.category} onChange={(event) => patch({ category: event.target.value })} />
            </Field>
            <Field label="Environment">
              <Input
                placeholder="production, staging, development"
                value={draft.environment}
                onChange={(event) => patch({ environment: event.target.value })}
              />
            </Field>
            <Field label="Client-side ID">
              <Input value={draft.clientSideId} onChange={(event) => patch({ clientSideId: event.target.value })} />
            </Field>
          </div>
          <Field label="Config (JSON)" hint="Stored as-is on the integration row.">
            <Textarea
              className="min-h-[110px] font-mono text-xs"
              placeholder='{ "workspace": "acme" }'
              value={draft.configJson}
              onChange={(event) => patch({ configJson: event.target.value })}
            />
          </Field>
        </div>
      );

    /**
     * A Craft app: how it is launched, not a credential.
     *
     * `mode` is a real select rather than an implicit default because two apps (VectorCraft,
     * LightCraft) *attach to the running desktop app* unless told otherwise — so the choice has to be
     * visible, and the panel never infers "attach" from a blank field.
     */
    case 'craft': {
      const def = craftAppDefinition(record.app.id);
      const craft = draft.craft;
      return (
        <div className="flex flex-col gap-3.5">
          <ReadOnly label="CLI" value={record.app.cliPath ?? 'Not found on this machine'} />
          <ReadOnly
            label="Desktop app"
            value={
              record.app.bridgeAvailable
                ? 'Publishing a control port — it can be attached to'
                : 'No control port published (headless only)'
            }
          />
          <Field
            label="Path to the CLI"
            hint="Leave blank to use the copy this machine already has. An explicit path is used as-is."
          >
            <Input
              className="font-mono"
              placeholder="C:\\Program Files\\ArtCraft\\PhotoCraft\\photocraft-cli.exe"
              value={craft.cliPath}
              onChange={(event) => patch({ craft: { ...craft, cliPath: event.target.value } })}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3.5">
            <Field
              label="Mode"
              hint={
                def?.bridge
                  ? 'Headless starts its own engine; bridge attaches to the open desktop app.'
                  : 'This app has no bridge mode, so it always starts headless.'
              }
            >
              <Select
                value={craft.mode}
                disabled={!def?.bridge}
                onChange={(event) =>
                  patch({ craft: { ...craft, mode: event.target.value === 'bridge' ? 'bridge' : 'headless' } })
                }
              >
                <option value="headless">Headless</option>
                {def?.bridge ? <option value="bridge">Bridge (attach)</option> : null}
              </Select>
            </Field>
            <Field label="What a chat may call" hint="Read-only hides every writing tool from an agent.">
              <Select
                value={craft.allowedTools}
                onChange={(event) =>
                  patch({
                    craft: { ...craft, allowedTools: event.target.value === 'all' ? 'all' : 'read-only' },
                  })
                }
              >
                <option value="read-only">Read-only tools</option>
                <option value="all">All tools, writes need approval</option>
              </Select>
            </Field>
          </div>
          {record.app.defaultRoot ? (
            <p className="text-xs text-[var(--text-2)]">
              With no folder grant, a headless launch uses the Studio outputs folder:{' '}
              <span className="font-mono">{record.app.defaultRoot}</span>. Set one on the Tools &amp; Folder Grants tab.
            </p>
          ) : null}
          {record.app.session.state === 'ready' ? (
            <>
              <ReadOnly
                label="Session"
                value={`${record.app.session.serverName ?? record.app.id} ${
                  record.app.session.serverVersion ?? ''
                } — ${record.app.session.toolCount} tools`.trim()}
              />
              {record.app.session.argv ? (
                <ReadOnly label="Started with" value={record.app.session.argv.join(' ')} />
              ) : null}
            </>
          ) : null}
        </div>
      );
    }

    case 'runtime':
      return (
        <div className="flex flex-col gap-3.5">
          <ReadOnly label="Endpoint" value={record.runtime.endpoint} />
          <ReadOnly label="Runtime" value={RUNTIME_LABELS[record.runtime.type] ?? record.runtime.type} />
          <ReadOnly label="Version" value={record.runtime.version ?? 'Not reported'} />
          <ReadOnly
            label="Models"
            value={`${record.runtime.models.length} advertised${row?.status === 'connected' ? '' : ' (offline)'}`}
          />
          {typeof record.runtime.vramTotal === 'number' && (
            <ReadOnly label="VRAM" value={`${record.runtime.vramUsage ?? 0} / ${record.runtime.vramTotal} MB`} />
          )}
          <p className="text-xs text-[var(--text-2)]">
            A runtime&apos;s endpoint comes from its adapter in <b>Servers</b>, so there is nothing to edit here. Use
            Reconnect on the row to re-probe it.
          </p>
        </div>
      );

    case 'calendar':
      return (
        <div className="flex flex-col gap-3.5">
          <ReadOnly label="Calendar" value={record.source.name} />
          <ReadOnly
            label="Source"
            value={record.source.kind === 'account' ? 'Email account' : 'Built into the Studio'}
          />
          {record.sync && <ReadOnly label="Provider" value={record.sync.provider} />}
          {record.sync?.providerCalendarName && (
            <ReadOnly label="Remote calendar" value={record.sync.providerCalendarName} />
          )}
          <ReadOnly
            label="Last synced"
            value={record.sync?.lastSyncedAt ? new Date(record.sync.lastSyncedAt).toLocaleString() : 'Never'}
          />
          {record.sync?.lastError && <ReadOnly label="Last error" value={record.sync.lastError} tone="error" />}
          <p className="text-xs text-[var(--text-2)]">
            {record.source.kind === 'account'
              ? 'Calendar sign-in lives in Inbox → edit the account → Calendar, because Microsoft Graph needs its own consent.'
              : 'Built-in calendars are local: there is no connection to configure.'}
          </p>
        </div>
      );
  }
}

/** A labelled read-only fact, for the two kinds that have no editable field. */
function ReadOnly({ label, value, tone }: { label: string; value: string; tone?: 'error' }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs font-semibold text-[var(--text-1)]">{label}</span>
      <span className={`text-[13px] ${tone === 'error' ? 'text-[var(--red)]' : 'text-[var(--text-2)]'}`}>{value}</span>
    </div>
  );
}
