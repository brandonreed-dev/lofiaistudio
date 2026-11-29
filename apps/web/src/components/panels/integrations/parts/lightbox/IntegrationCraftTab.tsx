import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Field } from '@/components/ui/field';
import { Input, Select, Textarea } from '@/components/ui/input';
import { api, ApiError } from '@/lib/api';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import {
  craftAppDefinition,
  craftGrantSummary,
  craftPermissionFields,
  craftToolNeedsApproval,
  type CraftToolInfo,
  type CraftToolResult,
} from '@lofiaistudio/shared';
import { craftKeys } from '../../hooks/useIntegrationSources';
import type { IntegrationDraft, IntegrationSourceRecord } from '../../types';

/**
 * The Craft `tools` tab: what the app may touch, and one call.
 *
 * Two halves, both driven by the app's own contract rather than by this file:
 *
 * 1. **The folder grants** come from `craftPermissionFields(def)` and nowhere else. An app with no
 *    grant flag renders no grant field, because a box whose value the CLI ignores is a control that
 *    cannot act — and it would leave a user believing they had confined something they had not.
 * 2. **The runner** lists what the app reports. A tool whose own annotations do not say
 *    `readOnlyHint: true` is a **write**, and Run stays disabled with the reason beside it until
 *    "This call changes the document" is ticked — the same rule the server enforces with a 409, so
 *    neither side is relying on the other to be careful.
 */
export function IntegrationCraftTab({
  record,
  draft,
  patch,
}: {
  record: IntegrationSourceRecord;
  draft: IntegrationDraft;
  patch: (partial: Partial<IntegrationDraft>) => void;
}) {
  if (record.kind !== 'craft') return null;
  const { app } = record;
  const def = craftAppDefinition(app.id);
  if (!def) return <p className="text-[13px] text-[var(--text-2)]">This build does not know this app.</p>;

  const fields = craftPermissionFields(def);
  const craft = draft.craft;
  const patchCraft = (partial: Partial<IntegrationDraft['craft']>) => patch({ craft: { ...craft, ...partial } });

  return (
    <div className="flex flex-col gap-5">
      <section className="flex flex-col gap-3.5">
        <div>
          <h3 className="text-[13px] font-semibold text-[var(--text-0)]">What it may reach</h3>
          <p className="mt-0.5 text-[11.5px] text-[var(--text-3)]">{craftGrantSummary(def)}</p>
        </div>

        {fields.length === 0 ? (
          <p className="text-[13px] text-[var(--text-2)]">
            This app takes no folder grant, so there is nothing to set here.
          </p>
        ) : (
          fields.map((field) => {
            const value = craft[field.id];
            const defaultHint = record.app.defaultRoot
              ? def.grants.kind === 'read-write-roots'
                ? ` Leave both folder fields blank to use the Studio outputs folder: ${record.app.defaultRoot}.`
                : ` Leave blank to use the Studio outputs folder: ${record.app.defaultRoot}.`
              : '';
            const hint = `${field.flag ? `${field.hint} Reaches the CLI as ${field.flag}.` : field.hint}${defaultHint}`;
            const placeholder =
              record.app.defaultRoot ??
              (field.multiple ? 'C:\\Projects\\Renders\nD:\\Shared\\Assets' : 'C:\\Projects\\Current');
            return (
              <Field key={field.id} label={field.label} hint={hint}>
                {field.multiple ? (
                  <Textarea
                    className="min-h-[72px] font-mono text-[12px]"
                    rows={3}
                    placeholder={placeholder}
                    value={value}
                    onChange={(event) => patchCraft({ [field.id]: event.target.value })}
                  />
                ) : (
                  <Input
                    className="font-mono"
                    placeholder={placeholder}
                    value={value}
                    onChange={(event) => patchCraft({ [field.id]: event.target.value })}
                  />
                )}
              </Field>
            );
          })
        )}

        {fields.some((field) => field.multiple) ? (
          <p className="text-[11.5px] text-[var(--text-3)]">One folder per line.</p>
        ) : null}
      </section>

      <CraftRunner appId={app.id} ready={app.session.state === 'ready'} />
    </div>
  );
}

/**
 * The form half, split out so `CraftRunner`'s hooks are not conditional and so the disabled-with-
 * reason rule reads as one expression.
 */
function CraftRunForm({
  list,
  selected,
  onSelect,
  args,
  onArgs,
  approved,
  onApproved,
  blocked,
  running,
  onRun,
  result,
  failure,
}: {
  list: CraftToolInfo[];
  selected: string;
  onSelect: (name: string) => void;
  args: string;
  onArgs: (value: string) => void;
  approved: boolean;
  onApproved: (value: boolean) => void;
  blocked: string | undefined;
  running: boolean;
  onRun: () => void;
  result: CraftToolResult | undefined;
  failure: string | undefined;
}) {
  const tool = list.find((entry) => entry.name === selected);
  return (
    <>
      <Field label="Tool" hint={tool?.description ?? 'Everything this app offers a client.'}>
        <Select value={selected} onChange={(event) => onSelect(event.target.value)}>
          <option value="">Choose a tool…</option>
          {list.map((entry) => (
            <option key={entry.name} value={entry.name}>
              {entry.title ?? entry.name}
              {craftToolNeedsApproval(entry) ? ' — changes the document' : ' — reads only'}
            </option>
          ))}
        </Select>
      </Field>

      <Field label="Arguments (JSON)" hint="The tool's own input schema; leave {} for a tool that takes none.">
        <Textarea
          className="min-h-[64px] font-mono text-[12px]"
          rows={3}
          value={args}
          onChange={(event) => onArgs(event.target.value)}
        />
      </Field>

      <label className="flex items-start gap-2 text-[12.5px] text-[var(--text-1)]">
        <input
          type="checkbox"
          checked={approved}
          onChange={(event) => onApproved(event.target.checked)}
          className="mt-0.5"
        />
        <span>This call changes the document</span>
      </label>

      <div className="flex items-center gap-3">
        <button
          type="button"
          disabled={Boolean(blocked) || running}
          onClick={onRun}
          title={blocked}
          className="inline-flex h-8 cursor-pointer items-center rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white transition-colors hover:bg-[#8c6cff] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {running ? 'Running…' : 'Run tool'}
        </button>
        {/* The reason, not a silent dead button: a disabled control with no explanation is the
            failure mode this panel avoids everywhere else. */}
        {blocked ? <span className="text-[11.5px] text-[var(--text-3)]">{blocked}</span> : null}
      </div>

      {failure ? <p className="text-[12.5px] text-[var(--red)]">{failure}</p> : null}

      {result ? (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-2 text-[11.5px]">
            <span className={result.isError ? 'text-[var(--red)]' : 'text-[var(--green)]'}>
              {result.isError ? 'The app reported an error' : 'The app answered'}
            </span>
            {result.truncated ? <span className="text-[var(--amber)]">· truncated</span> : null}
          </div>
          <pre className="max-h-[220px] overflow-auto rounded-lg border border-[var(--border-c)] bg-[var(--bg-2)] p-3 font-mono text-[11.5px] whitespace-pre-wrap">
            {result.text || '(no output)'}
          </pre>
        </div>
      ) : null}
    </>
  );
}

/**
 * The runner.
 *
 * The tool list is a **server read** (`GET …/tools`), not something derived from the config: the app
 * is the authority on what it offers, and a cached list is how a panel offers a tool a new version
 * renamed. It is fetched only when a session is up, so opening the tab never starts an engine.
 */
function CraftRunner({ appId, ready }: { appId: string; ready: boolean }) {
  const pushToast = useOrchestrationStore((state) => state.pushToast);
  const [selected, setSelected] = useState('');
  const [args, setArgs] = useState('{}');
  const [approved, setApproved] = useState(false);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<CraftToolResult | undefined>(undefined);
  const [failure, setFailure] = useState<string | undefined>(undefined);

  const tools = useQuery({
    queryKey: [...craftKeys.apps, appId, 'tools'],
    queryFn: () => api<{ tools: CraftToolInfo[] }>(`/api/craft/apps/${encodeURIComponent(appId)}/tools`),
    enabled: ready,
    // A tool list is a property of the running app, so it is not a background-polling resource.
    staleTime: 30_000,
  });

  const list = useMemo(() => tools.data?.tools ?? [], [tools.data]);
  const tool = list.find((entry) => entry.name === selected);

  if (!ready) {
    return (
      <section className="flex flex-col gap-2">
        <h3 className="text-[13px] font-semibold text-[var(--text-0)]">Run a tool</h3>
        <p className="text-[13px] text-[var(--text-2)]">
          Connect this app to list what it offers. Nothing is started until you do.
        </p>
      </section>
    );
  }

  const needsApproval = tool ? craftToolNeedsApproval(tool) : false;
  /** The one reason Run is unavailable, in the order a user would hit them. */
  const blocked = !tool
    ? 'Choose a tool first.'
    : needsApproval && !approved
      ? 'This tool can change the document — tick the box to run it.'
      : undefined;

  const run = async () => {
    if (!tool || blocked) return;
    let parsed: Record<string, unknown> = {};
    if (args.trim()) {
      try {
        parsed = JSON.parse(args) as Record<string, unknown>;
      } catch {
        setFailure('The arguments must be valid JSON.');
        return;
      }
    }
    setRunning(true);
    setFailure(undefined);
    try {
      const response = await api<{ result: CraftToolResult }>(
        `/api/craft/apps/${encodeURIComponent(appId)}/tools/${encodeURIComponent(tool.name)}`,
        { method: 'POST', body: JSON.stringify({ args: parsed, approved }) },
      );
      setResult(response.result);
      pushToast(`${tool.title ?? tool.name}: done${response.result.truncated ? ' (truncated)' : ''}`);
    } catch (error) {
      // The route's own words: a 409 names the approval it wanted, a 502 names the app's failure.
      setFailure(error instanceof ApiError ? error.message : `Could not run ${tool.name}.`);
    } finally {
      setRunning(false);
    }
  };

  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-[13px] font-semibold text-[var(--text-0)]">Run a tool</h3>
        <span className="text-[11.5px] text-[var(--text-3)]">{list.length} tool(s) offered</span>
      </div>

      {tools.isLoading ? (
        <p className="text-[13px] text-[var(--text-2)]">Reading the tool list…</p>
      ) : tools.isError ? (
        <p className="text-[13px] text-[var(--red)]">
          {tools.error instanceof ApiError ? tools.error.message : 'Could not read the tool list.'}
        </p>
      ) : (
        <CraftRunForm
          list={list}
          selected={selected}
          onSelect={(name) => {
            setSelected(name);
            setResult(undefined);
            setFailure(undefined);
            setApproved(false);
          }}
          args={args}
          onArgs={setArgs}
          approved={approved}
          onApproved={setApproved}
          blocked={blocked}
          running={running}
          onRun={() => void run()}
          result={result}
          failure={failure}
        />
      )}
    </section>
  );
}
