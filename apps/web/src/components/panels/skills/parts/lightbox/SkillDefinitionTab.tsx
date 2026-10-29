import type { Workflow } from '@lofiaistudio/shared';
import {
  RUNTIME_LABELS,
  STUDIO_OPERATIONS,
  STUDIO_OPERATION_ORDER,
  studioOperationRequirement,
  studioOperationWrites,
} from '@lofiaistudio/shared';
import { Field } from '@/components/ui/field';
import { Input, Select, Textarea } from '@/components/ui/input';
import { SKILL_EXECUTION_META, SKILL_EXECUTION_ORDER, SKILL_NAME_HINT, skillNameHintProblem } from '../../skillCatalog';
import {
  SKILL_INPUT_TYPES,
  inputsFromSchemaText,
  schemaIsTableEditable,
  schemaTextFromInputs,
  type SkillDraft,
  type SkillInputRow,
} from '../../skillEditorHelpers';

/**
 * The Definition tab: what the skill is and what it does.
 *
 * Two things it deliberately does **not** draw. There is no timeout, no retry count and no
 * "confirm before running" switch, because `Skill` has none of those fields and the executor reads
 * none of them — a control that writes nothing is the failure the Jobs and Agents docs describe.
 *
 * The name field warns about the `category.action` convention instead of enforcing it: rows written
 * before it existed (and anything an agent drafted from a sentence) do not match it, and refusing
 * them would make an existing skill uneditable.
 */
export function SkillDefinitionTab({
  draft,
  patch,
  workflows,
  runtimes,
}: {
  draft: SkillDraft;
  patch: (partial: Partial<SkillDraft>) => void;
  workflows: Workflow[];
  runtimes: Array<{ type: string; connected: boolean }>;
}) {
  const nameProblem = skillNameHintProblem(draft.name);
  const rows = inputsFromSchemaText(draft.configSchema);
  const tableEditable = schemaIsTableEditable(parseSchema(draft.configSchema));

  const updateRow = (index: number, partial: Partial<SkillInputRow>) => {
    const next = rows.map((row, position) => (position === index ? { ...row, ...partial } : row));
    patch({ configSchema: schemaTextFromInputs(next) });
  };

  return (
    <div className="flex flex-col gap-5">
      <section className="flex flex-col gap-3">
        <h4 className="m-0 text-[15px] font-bold">Identity</h4>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name" hint={nameProblem ?? SKILL_NAME_HINT}>
            <Input
              value={draft.name}
              onChange={(event) => patch({ name: event.target.value })}
              placeholder="domain.check_availability"
            />
          </Field>
          <Field label="Category">
            <Input
              value={draft.category}
              onChange={(event) => patch({ category: event.target.value })}
              placeholder="Web"
            />
          </Field>
        </div>
        <Field label="Description" hint="Agents read this to decide when to use the skill.">
          <Input value={draft.description} onChange={(event) => patch({ description: event.target.value })} />
        </Field>
      </section>

      <section className="flex flex-col gap-3">
        <h4 className="m-0 text-[15px] font-bold">Execution</h4>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="How it runs" hint={SKILL_EXECUTION_META[draft.executionType].hint}>
            <Select
              value={draft.executionType}
              onChange={(event) => patch({ executionType: event.target.value as SkillDraft['executionType'] })}
            >
              {SKILL_EXECUTION_ORDER.map((type) => (
                <option key={type} value={type}>
                  {SKILL_EXECUTION_META[type].label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Enabled" hint="A disabled skill stays installed but nothing can run it.">
            <Select
              value={draft.enabled ? 'on' : 'off'}
              onChange={(event) => patch({ enabled: event.target.value === 'on' })}
            >
              <option value="on">Enabled</option>
              <option value="off">Disabled</option>
            </Select>
          </Field>
        </div>

        {draft.executionType === 'http' && (
          <div className="grid gap-3 sm:grid-cols-[120px_1fr]">
            <Field label="Method">
              <Select
                value={draft.method}
                onChange={(event) => patch({ method: event.target.value as 'GET' | 'POST' })}
              >
                <option value="GET">GET</option>
                <option value="POST">POST</option>
              </Select>
            </Field>
            <Field label="Endpoint" hint="Use {placeholder} for values filled from the run inputs.">
              <Input
                className="font-mono text-xs"
                value={draft.endpoint}
                onChange={(event) => patch({ endpoint: event.target.value })}
                placeholder="https://api.example.com/{id}"
              />
            </Field>
          </div>
        )}

        {draft.executionType === 'workflow' && (
          <Field label="Workflow to trigger" hint="The nested run keeps its own duration in the runs list.">
            <Select value={draft.workflowId} onChange={(event) => patch({ workflowId: event.target.value })}>
              <option value="">Choose a workflow…</option>
              {workflows.map((workflow) => (
                <option key={workflow.id} value={workflow.id}>
                  {workflow.name}
                </option>
              ))}
            </Select>
          </Field>
        )}

        {draft.executionType === 'studio' && (
          <Field
            label="Studio operation"
            hint={
              draft.operation
                ? `${STUDIO_OPERATIONS[draft.operation].summary}${
                    studioOperationRequirement(draft.operation)
                      ? ` Needs ${studioOperationRequirement(draft.operation)}.`
                      : ''
                  }${
                    studioOperationWrites(draft.operation)
                      ? ' This changes something, so its runs should be confirmed.'
                      : ''
                  }`
                : 'What this skill does inside the Studio. A run cannot do anything without one.'
            }
          >
            <Select
              value={draft.operation}
              onChange={(event) => patch({ operation: event.target.value as SkillDraft['operation'] })}
            >
              <option value="">Choose an operation…</option>
              {STUDIO_OPERATION_ORDER.map((operation) => (
                <option key={operation} value={operation}>
                  {STUDIO_OPERATIONS[operation].label}
                  {STUDIO_OPERATIONS[operation].writes ? ' — writes' : ''}
                </option>
              ))}
            </Select>
          </Field>
        )}

        <div className={draft.executionType === 'studio' ? '' : 'grid gap-3 sm:grid-cols-2'}>
          {/* A studio skill's requirement comes from its operation, so a runtime declaration on one
              would be a field nothing reads. */}
          {draft.executionType !== 'studio' && (
            <Field
              label="Requires runtime"
              hint="Declared, so “unavailable” is a fact about a service rather than a guess from the name."
            >
              <Select value={draft.requires} onChange={(event) => patch({ requires: event.target.value })}>
                <option value="">No requirement</option>
                {runtimes.map((runtime) => (
                  <option key={runtime.type} value={runtime.type}>
                    {RUNTIME_LABELS[runtime.type as keyof typeof RUNTIME_LABELS] ?? runtime.type}
                    {runtime.connected ? '' : ' — offline'}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Field label="Cost note" hint="Declared, not measured — this build records no per-run cost.">
            <Input value={draft.cost} onChange={(event) => patch({ cost: event.target.value })} placeholder="Free" />
          </Field>
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h4 className="m-0 text-[15px] font-bold">Inputs</h4>
        {tableEditable ? (
          <>
            <div className="flex flex-col gap-2">
              {rows.map((row, index) => (
                <div key={index} className="grid items-center gap-2 sm:grid-cols-[1.2fr_100px_70px_1.6fr_28px]">
                  <Input
                    className="text-xs"
                    value={row.name}
                    aria-label="Input name"
                    onChange={(event) => updateRow(index, { name: event.target.value })}
                  />
                  <Select
                    className="text-xs"
                    value={row.type}
                    aria-label="Input type"
                    onChange={(event) => updateRow(index, { type: event.target.value as SkillInputRow['type'] })}
                  >
                    {SKILL_INPUT_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {type}
                      </option>
                    ))}
                  </Select>
                  <label className="flex items-center gap-1 text-[12px]">
                    <input
                      type="checkbox"
                      className="accent-[var(--accent)]"
                      checked={row.required}
                      onChange={(event) => updateRow(index, { required: event.target.checked })}
                    />
                    req
                  </label>
                  <Input
                    className="text-xs"
                    value={row.description}
                    aria-label="Input description"
                    onChange={(event) => updateRow(index, { description: event.target.value })}
                  />
                  <button
                    type="button"
                    aria-label="Remove input"
                    onClick={() =>
                      patch({ configSchema: schemaTextFromInputs(rows.filter((_, position) => position !== index)) })
                    }
                    className="h-7 cursor-pointer rounded-md border-0 bg-transparent text-[var(--text-2)] hover:bg-[var(--bg-3)]"
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() =>
                patch({
                  configSchema: schemaTextFromInputs([
                    ...rows,
                    { name: '', type: 'string', required: false, description: '' },
                  ]),
                })
              }
              className="h-8 w-fit cursor-pointer rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold"
            >
              ＋ Add input
            </button>
          </>
        ) : (
          <Field
            label="Config schema (JSON)"
            hint="This schema nests or uses enum/anyOf, which the table cannot edit without losing part of it — so it is shown raw."
          >
            <Textarea
              className="font-mono text-xs"
              rows={6}
              value={draft.configSchema}
              onChange={(event) => patch({ configSchema: event.target.value })}
            />
          </Field>
        )}

        <Field label="Run defaults (JSON)" hint="Prefilled into every run, including an agent's tool call.">
          <Textarea
            className="font-mono text-xs"
            rows={4}
            value={draft.runInputDefaults}
            onChange={(event) => patch({ runInputDefaults: event.target.value })}
            placeholder='{"subreddit":"gamedev","limit":25}'
          />
        </Field>
      </section>
    </div>
  );
}

/** The stored schema as an object, for the table-editable check. Never throws. */
function parseSchema(text: string): Record<string, unknown> | undefined {
  try {
    const parsed: unknown = JSON.parse(text.trim() || '{}');
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}
