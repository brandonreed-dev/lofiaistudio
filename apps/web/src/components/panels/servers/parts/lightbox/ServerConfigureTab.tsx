import { AlertTriangle } from 'lucide-react';
import { RUNTIME_PROCESS_LIMITS, RUNTIME_SERVICES } from '@lofiaistudio/shared';
import { Field } from '@/components/ui/field';
import { Input, Select } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { btnPrimary, btnSecondary, card } from '../shared/buttons';
import { startBlockedReason } from '../../serverEditorHelpers';
import type { ServerRow } from '../../types';
import type { useServerDraft } from '../../hooks/useServerDraft';

/**
 * The Configure tab.
 *
 * What it edits is exactly what the settings record holds for this service: its endpoint,
 * its bearer key (Unsloth only), and its process config. It draws **no** request timeout —
 * no adapter reads one — and the process fields appear only for a service Studio can launch.
 *
 * `Save` is disabled while nothing changed, and the reason a save would be refused appears
 * above the buttons rather than as a toast after a failed request.
 */
export function ServerConfigureTab({
  row,
  draftApi,
  supervisionEnabled,
}: {
  row: ServerRow;
  draftApi: ReturnType<typeof useServerDraft>;
  supervisionEnabled: boolean;
}) {
  const { draft, patch, dirty, problem, save, reset, saving, error } = draftApi;
  const definition = RUNTIME_SERVICES[row.service];
  if (!draft) return null;

  const blocked = startBlockedReason(row.service, draft.command, supervisionEnabled);

  return (
    <div className="flex flex-col gap-4">
      <div className={card + ' p-4'}>
        <h3 className="mb-1 text-[14px] font-semibold">Connection</h3>
        <p className="mb-3 text-[12.5px] text-[var(--text-2)]">
          {definition.endpointKey
            ? 'The address Studio probes and sends requests to.'
            : 'This runtime runs inside the Studio process, so it has no address.'}
        </p>
        {definition.endpointKey ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Endpoint" hint="http://host:port — an empty value means “not configured”.">
              <Input
                value={draft.endpoint}
                onChange={(event) => patch({ endpoint: event.target.value })}
                placeholder="http://localhost:1234"
                spellCheck={false}
              />
            </Field>
            {definition.apiKeyKey && (
              <Field
                label="API key"
                hint="Write-only: the stored key is never returned, and leaving this blank keeps it."
              >
                <Input
                  type="password"
                  value={draft.apiKey}
                  onChange={(event) => patch({ apiKey: event.target.value })}
                  placeholder="sk-…"
                  autoComplete="off"
                />
              </Field>
            )}
          </div>
        ) : (
          <p className="text-[12.5px] text-[var(--text-3)]">No fields to edit here.</p>
        )}
      </div>

      {definition.kind === 'external' && (
        <div className={card + ' p-4'}>
          <h3 className="mb-1 text-[14px] font-semibold">Process</h3>
          <p className="mb-3 text-[12.5px] text-[var(--text-2)]">
            Studio can only start this if you tell it how. The command is stored verbatim and shown here before it ever
            runs.
          </p>
          <div className="flex flex-col gap-3">
            <Field
              label="Launch command"
              hint={
                definition.commandHint
                  ? `Runs through a shell. A typical command: ${definition.commandHint}`
                  : 'Runs through a shell. Studio has no suggestion for this server — type the command you use.'
              }
            >
              <Input
                value={draft.command}
                onChange={(event) => patch({ command: event.target.value })}
                placeholder={definition.commandHint || 'your-server --port 1234'}
                spellCheck={false}
                className="font-mono"
              />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Working directory" hint="Absolute path, or empty to use the server’s own.">
                <Input
                  value={draft.cwd}
                  onChange={(event) => patch({ cwd: event.target.value })}
                  placeholder="C:\\Servers\\myserver"
                  spellCheck={false}
                  className="font-mono"
                />
              </Field>
              <Field
                label="Health check every"
                hint={`Seconds, ${RUNTIME_PROCESS_LIMITS.minHealthIntervalSec}–${RUNTIME_PROCESS_LIMITS.maxHealthIntervalSec}.`}
              >
                <Select
                  value={String(draft.healthIntervalSec)}
                  onChange={(event) => patch({ healthIntervalSec: Number(event.target.value) })}
                >
                  {[5, 10, 15, 30, 60, 120, 300].map((seconds) => (
                    <option key={seconds} value={seconds}>
                      {seconds} s
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <div className="flex items-center gap-3 text-[12.5px]">
              <Switch
                checked={draft.autoStart}
                onChange={(next) => patch({ autoStart: next })}
                label="Start with LoFi AI Studio"
              />
              <span>Start with LoFi AI Studio</span>
            </div>
            <div className="flex items-center gap-3 text-[12.5px]">
              <Switch
                checked={draft.restartOnCrash}
                onChange={(next) => patch({ restartOnCrash: next })}
                label="Restart on crash"
              />
              <span>Restart on crash</span>
              <span className="text-[11.5px] text-[var(--text-3)]">
                Relaunches with backoff; more than three crashes in five minutes stops the retries.
              </span>
            </div>
            {blocked && <p className="text-[12px] text-[var(--amber)]">{blocked}</p>}
          </div>
        </div>
      )}

      {(problem || error) && (
        <p role="alert" className="flex items-center gap-2 text-[12.5px] text-[var(--red)]">
          <AlertTriangle size={14} aria-hidden="true" /> {problem ?? error}
        </p>
      )}

      <div className="flex items-center gap-2">
        <span className="text-[12px] text-[var(--text-3)]">{dirty ? '● Unsaved changes' : 'Saved'}</span>
        <span className="flex-1" />
        <button type="button" className={btnSecondary} onClick={reset} disabled={!dirty || saving}>
          Discard
        </button>
        <button
          type="button"
          className={btnPrimary}
          onClick={() => void save()}
          disabled={!dirty || saving || problem !== undefined}
        >
          {saving ? 'Saving…' : 'Save changes'}
        </button>
      </div>
    </div>
  );
}
