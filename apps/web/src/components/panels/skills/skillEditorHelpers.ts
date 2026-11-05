import type { Skill, StudioOperation } from '@lofiaistudio/shared';
import { isSkillExecutionType, isStudioOperation } from '@lofiaistudio/shared';
import type { SkillExecutionType } from './skillCatalog';

/**
 * The payload the editor sends.
 *
 * `operation` is a plain string here rather than `Skill['operation']`: a field this editor does
 * not apply to the chosen kind is sent as `''` so the merge-patch really clears it, and `''` is
 * not a member of the operation union. The server reads an empty value as "not set", which is
 * exactly what the validator and the executor do with it.
 */
export interface SkillPayload extends Omit<Partial<Skill>, 'operation'> {
  operation?: string;
}

/**
 * The editor's pure rules: the draft, the payload it produces, and the input rows both the
 * Definition and Test tabs render.
 *
 * A draft rather than a `FormData` for the reason the Agents and Jobs editors document: the
 * live preview, the `● Unsaved changes` marker, `Ctrl+S` and the discard guard all need the
 * form in hand, and a payload built inside JSX is a payload nobody can test.
 *
 * The conversions are deliberately **total** — `draftToPayload` never throws for a *shape*
 * reason, and a half-typed JSON blob is reported by {@link draftProblem} rather than taking the
 * editor down (the `integrationPatch` lesson, where a render-time parse crash was found by the
 * tests rather than in use).
 */

export interface SkillDraft {
  name: string;
  category: string;
  description: string;
  enabled: boolean;
  executionType: SkillExecutionType;
  /** The Studio operation a `studio` skill runs; `''` when none is picked. */
  operation: StudioOperation | '';
  endpoint: string;
  method: 'GET' | 'POST';
  workflowId: string;
  /** The runtime this skill needs, when it needs one. Declared, never inferred. */
  requires: string;
  /** A declared cost note ("Free", "Paid API"), never a measurement. */
  cost: string;
  /** `configSchema` as JSON text, so a half-typed object stays editable. */
  configSchema: string;
  /** `runInputDefaults` as JSON text, for the same reason. */
  runInputDefaults: string;
}

/** JSON text for a stored object, or `''` for one that is absent. */
function jsonText(value: Record<string, unknown> | undefined): string {
  return value ? JSON.stringify(value, null, 2) : '';
}

/** The draft for an existing skill. */
export function skillToDraft(skill: Skill): SkillDraft {
  return {
    name: skill.name,
    category: skill.category,
    description: skill.description,
    enabled: skill.enabled,
    executionType: skill.executionType ?? 'internal',
    operation: skill.operation ?? '',
    endpoint: skill.endpoint ?? '',
    method: skill.method ?? 'GET',
    workflowId: skill.workflowId ?? '',
    requires: skill.requires ?? '',
    cost: skill.cost ?? '',
    configSchema: jsonText(skill.configSchema),
    runInputDefaults: jsonText(skill.runInputDefaults),
  };
}

/** A draft for a skill that does not exist yet. */
export function emptySkillDraft(): SkillDraft {
  return {
    name: '',
    category: 'Custom',
    description: '',
    enabled: true,
    executionType: 'http',
    operation: '',
    endpoint: '',
    method: 'GET',
    workflowId: '',
    requires: '',
    cost: '',
    configSchema: '',
    runInputDefaults: '',
  };
}

/** Parse a JSON object field, or `undefined` when it is blank. Throws on malformed JSON. */
function parseObjectField(text: string): Record<string, unknown> | undefined {
  const trimmed = text.trim();
  if (!trimmed) return undefined;
  const parsed: unknown = JSON.parse(trimmed);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('must be a JSON object');
  }
  return parsed as Record<string, unknown>;
}

/**
 * The same parse, for the payload builder: an unparseable blob becomes `{}`.
 *
 * `draftToPayload` runs during render (through the dirty marker), so a throw here would take
 * the editor down while the user is mid-keystroke — the `integrationPatch` crash. The message
 * is {@link draftProblem}'s job, and it blocks the save.
 */
function safeObjectField(text: string): Record<string, unknown> {
  try {
    return parseObjectField(text) ?? {};
  } catch {
    return {};
  }
}

/**
 * The draft as a create/update payload.
 *
 * Three rules, each one because a `PUT` **merges** (`{ ...existing, ...patch }`) and the wire
 * is JSON:
 *
 * - **A cleared field is sent as an empty value, not omitted.** `JSON.stringify` drops
 *   `undefined`, so `{ endpoint: undefined }` reaches the server as `{}` and the stored value
 *   survives — which is why the old drawer could never clear an endpoint. An empty string is a
 *   real value the validator, `skillAvailability` and the executor all read as "not set".
 * - **A field that does not apply to the execution type is emptied.** Switching a skill from
 *   HTTP to internal must clear its endpoint, or the stored row keeps one nothing reads.
 * - **The retired `usedBy`/`runs7d`/`avgLatency` fields are never written.** They are
 *   unmaintained, and writing them back is how the old drawer kept a fabricated count alive.
 *
 * Total by design: an unparseable JSON blob becomes `{}` here and is reported by
 * {@link draftProblem}.
 */
export function draftToPayload(draft: SkillDraft): SkillPayload {
  const endpoint = draft.executionType === 'http' ? draft.endpoint.trim() : '';
  const workflowId = draft.executionType === 'workflow' ? draft.workflowId.trim() : '';
  // `operation` is cleared the same way the other two are, and it is typed as a plain string in
  // the payload because `''` is a real value: `Skill.operation` is a `StudioOperation`, so the
  // "explicitly clear it" value cannot be written in that type without a cast.
  const operation = draft.executionType === 'studio' ? draft.operation : '';

  return {
    name: draft.name.trim(),
    category: draft.category.trim() || 'Custom',
    description: draft.description.trim(),
    enabled: draft.enabled,
    executionType: draft.executionType,
    operation,
    endpoint,
    method: draft.method,
    workflowId,
    requires: draft.requires.trim(),
    cost: draft.cost.trim(),
    configSchema: safeObjectField(draft.configSchema),
    runInputDefaults: safeObjectField(draft.runInputDefaults),
  };
}

/**
 * The payload as a request body.
 *
 * One cast, in one place, because the gap it spans is real: the server accepts `operation: ''` as
 * "cleared" (it is a string, and the studio rule only applies to a studio skill), which
 * `Skill['operation']` cannot express. Everything else in {@link SkillPayload} is exactly
 * `Partial<Skill>`.
 */
export function skillRequestBody(payload: SkillPayload): Partial<Skill> {
  return payload as Partial<Skill>;
}

/**
 * What is wrong with the draft, if anything.
 *
 * Total by design: it runs during render (through the dirty marker), so it returns a message
 * instead of throwing. `null` means "saveable".
 */
export function draftProblem(draft: SkillDraft): string | null {
  if (!draft.name.trim()) return 'Give the skill a name.';
  if (draft.executionType === 'http' && !draft.endpoint.trim()) {
    return 'An HTTP skill needs an endpoint — otherwise every run would fail.';
  }
  if (draft.executionType === 'workflow' && !draft.workflowId.trim()) {
    return 'A workflow skill needs a workflow to trigger.';
  }
  if (draft.executionType === 'studio' && !draft.operation) {
    return 'A Studio skill needs an operation — otherwise there is nothing to run.';
  }
  for (const [label, text] of [
    ['Config schema', draft.configSchema],
    ['Run defaults', draft.runInputDefaults],
  ] as const) {
    if (!text.trim()) continue;
    try {
      parseObjectField(text);
    } catch (error) {
      return `${label}: ${error instanceof Error ? error.message : 'is not valid JSON'}`;
    }
  }
  return null;
}

/**
 * Whether the draft differs from the stored skill — the `● Unsaved changes` marker.
 *
 * Compares two **payloads** rather than two drafts, so a field the payload never writes cannot
 * make a skill look edited when saving it would change nothing (the `jobDraftDirty` rule).
 */
export function skillDraftDirty(draft: SkillDraft, skill: Skill): boolean {
  const payload = draftToPayload(draft) as Record<string, unknown>;
  const stored = draftToPayload(skillToDraft(skill)) as Record<string, unknown>;
  return Object.keys(payload).some((key) => {
    const left = payload[key];
    const right = stored[key];
    if (typeof left === 'object' || typeof right === 'object') {
      return JSON.stringify(left ?? null) !== JSON.stringify(right ?? null);
    }
    return left !== right;
  });
}

/** Whether a new draft has anything in it, so Discard can skip a pointless confirmation. */
export function skillDraftIsEmpty(draft: SkillDraft): boolean {
  return (
    !draft.name.trim() &&
    !draft.description.trim() &&
    !draft.endpoint.trim() &&
    !draft.workflowId.trim() &&
    !draft.configSchema.trim() &&
    !draft.runInputDefaults.trim()
  );
}

// ── Duplicate and import ────────────────────────────────────────────────────

/**
 * A copy of a skill: the same body, a new name, and fresh provenance.
 *
 * `source: 'user'` rather than the original's: a duplicate was written by a person, and
 * inheriting `'comfyui'` would file the copy under a node class it no longer is.
 */
export function duplicateSkillPayload(skill: Skill): SkillPayload {
  return {
    name: `${skill.name}_copy`,
    category: skill.category,
    description: skill.description,
    enabled: skill.enabled,
    executionType: skill.executionType ?? 'internal',
    operation: skill.operation ?? '',
    endpoint: skill.endpoint ?? '',
    method: skill.method ?? 'GET',
    workflowId: skill.workflowId ?? '',
    requires: skill.requires ?? '',
    cost: skill.cost ?? '',
    configSchema: skill.configSchema ?? {},
    runInputDefaults: skill.runInputDefaults ?? {},
    source: 'user',
    // A copy belongs where the original does — including "global", which a copy of a universal
    // skill must keep or it would silently vanish from every project but one.
    projectId: skill.projectId ?? '',
    scope: skill.scope ?? 'project',
  };
}

/** The entries an imported document holds: the array itself, or the one object. */
export function importEntries(parsed: unknown): unknown[] {
  return Array.isArray(parsed) ? parsed : [parsed];
}

/**
 * A skill body from imported JSON, or `null` when there is nothing to import.
 *
 * Deliberately a **whitelist**. The retired `usedBy`/`runs7d`/`avgLatency` fields are ignored —
 * importing them would restore a fabricated figure that nothing maintains — and
 * `id`/`createdAt`/`updatedAt` are the server's to assign, so an exported file cannot overwrite
 * an existing row by carrying its id.
 */
export function skillImportPayload(value: unknown): Partial<Skill> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const name = typeof record.name === 'string' ? record.name.trim() : '';
  if (!name) return null;

  const text = (key: string): string => (typeof record[key] === 'string' ? (record[key] as string).trim() : '');
  const object = (key: string): Record<string, unknown> => {
    const candidate = record[key];
    return typeof candidate === 'object' && candidate !== null && !Array.isArray(candidate)
      ? (candidate as Record<string, unknown>)
      : {};
  };
  const executionType = text('executionType');
  /**
   * The operation, when the file names one this build can run.
   *
   * A studio skill that arrived without one would be refused at the write — which is the honest
   * outcome, because the alternative is importing it as `internal` and silently turning it into a
   * row that records a skip.
   */
  const operation = text('operation');

  return {
    name,
    category: text('category') || 'Imported',
    description: text('description'),
    enabled: record.enabled !== false,
    executionType: isSkillExecutionType(executionType) ? executionType : 'internal',
    ...(isStudioOperation(operation) ? { operation } : {}),
    endpoint: text('endpoint'),
    method: text('method') === 'POST' ? 'POST' : 'GET',
    workflowId: text('workflowId'),
    requires: text('requires'),
    cost: text('cost'),
    configSchema: object('configSchema'),
    runInputDefaults: object('runInputDefaults'),
    source: 'imported',
  };
}

// ── Inputs ──────────────────────────────────────────────────────────────────

/** The input types the table can express — the JSON Schema types `buildToolParameters` writes. */
export const SKILL_INPUT_TYPES = ['string', 'number', 'boolean', 'array', 'object', 'path'] as const;
export type SkillInputType = (typeof SKILL_INPUT_TYPES)[number];

export interface SkillInputRow {
  name: string;
  type: SkillInputType;
  required: boolean;
  description: string;
}

/** A property's declared JSON Schema type, narrowed to one the table can show. */
function inputTypeOf(property: unknown): SkillInputType {
  const type = (property as { type?: unknown } | null)?.type;
  return typeof type === 'string' && (SKILL_INPUT_TYPES as ReadonlyArray<string>).includes(type)
    ? (type as SkillInputType)
    : 'string';
}

/**
 * Whether a stored schema is one the **table** can edit without losing anything.
 *
 * The table models flat properties with a primitive type, a description and a required flag. A
 * schema that nests (`properties.config.properties…`) or uses `enum`/`anyOf` cannot round-trip
 * through it, so the editor shows the raw JSON instead of silently discarding half the schema on
 * the next save — the same "a control that cannot act is not rendered" rule the rest of the
 * panel follows, applied to a form.
 */
export function schemaIsTableEditable(schema: Record<string, unknown> | undefined): boolean {
  if (!schema) return true;
  const properties = schema.properties;
  if (properties === undefined) return true;
  if (typeof properties !== 'object' || properties === null || Array.isArray(properties)) return false;

  return Object.values(properties as Record<string, unknown>).every((property) => {
    if (typeof property !== 'object' || property === null || Array.isArray(property)) return false;
    const keys = Object.keys(property as Record<string, unknown>);
    if (keys.some((key) => key === 'enum' || key === 'anyOf' || key === 'oneOf' || key === 'allOf')) return false;
    return keys.every((key) => key === 'type' || key === 'description' || key === 'items' || key === 'default');
  });
}

/**
 * The input rows a skill declares.
 *
 * Derived from `configSchema.properties` when there is a schema, and from the **keys of
 * `runInputDefaults`** when there is not — exactly the fallback `buildToolParameters` uses
 * server-side, so the form the user tests with and the tool schema an agent is handed cannot
 * disagree about what this skill takes.
 */
export function inputsFromSkill(skill: Pick<Skill, 'configSchema' | 'runInputDefaults'>): SkillInputRow[] {
  const properties = skill.configSchema?.properties;
  if (properties && typeof properties === 'object' && !Array.isArray(properties)) {
    const required = new Set(
      Array.isArray(skill.configSchema?.required) ? (skill.configSchema.required as unknown[]).map(String) : [],
    );
    return Object.entries(properties as Record<string, unknown>).map(([name, property]) => ({
      name,
      type: inputTypeOf(property),
      required: required.has(name),
      description: String((property as { description?: unknown } | null)?.description ?? ''),
    }));
  }

  return Object.entries(skill.runInputDefaults ?? {}).map(([name, value]) => ({
    name,
    type: typeof value === 'number' ? 'number' : typeof value === 'boolean' ? 'boolean' : 'string',
    required: true,
    description: '',
  }));
}

/**
 * The input rows a `configSchema` **text** implies.
 *
 * The editor's table edits the JSON through this, so the schema text stays the single source of
 * truth: a row is added by writing a new schema, not by keeping a parallel array in component
 * state that could drift from the field the user can also paste into.
 */
export function inputsFromSchemaText(text: string): SkillInputRow[] {
  const parsed = safeObjectField(text);
  // `runInputDefaults: {}` rather than omitting it: `inputsFromSkill` only falls back to the
  // defaults when the schema declares no `properties`, and an empty map yields no rows either way.
  return inputsFromSkill({ configSchema: parsed, runInputDefaults: {} });
}

/** The `configSchema` text a set of input rows implies. */
export function schemaTextFromInputs(rows: SkillInputRow[]): string {
  const properties: Record<string, unknown> = {};
  const required: string[] = [];
  for (const row of rows) {
    if (!row.name.trim()) continue;
    properties[row.name.trim()] = {
      type: row.type,
      ...(row.description.trim() ? { description: row.description.trim() } : {}),
    };
    if (row.required) required.push(row.name.trim());
  }
  if (Object.keys(properties).length === 0) return '';
  return JSON.stringify({ type: 'object', properties, ...(required.length ? { required } : {}) }, null, 2);
}

/**
 * The values a Test run sends.
 *
 * Prefilled from `runInputDefaults`, overridden by whatever the user typed. An empty box is
 * **omitted** rather than sent as `''`, so a placeholder in the endpoint stays visible as a
 * missing input instead of quietly becoming an empty string.
 */
export function testValuesFor(skill: Skill, entered: Record<string, string>): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const row of inputsFromSkill(skill)) {
    const fallback = skill.runInputDefaults?.[row.name];
    const raw = entered[row.name] ?? (fallback === undefined ? '' : String(fallback));
    if (raw === '') continue;
    values[row.name] = coerceInputValue(row.type, raw);
  }
  return values;
}

/** A typed value for one input, from the text a form field holds. */
export function coerceInputValue(type: SkillInputType, raw: string): unknown {
  if (type === 'number') {
    const value = Number(raw);
    return Number.isFinite(value) ? value : raw;
  }
  if (type === 'boolean') return raw === 'true' || raw === '1' || raw === 'yes';
  if (type === 'array' || type === 'object') {
    try {
      return JSON.parse(raw) as unknown;
    } catch {
      // A half-typed array is sent as the text the user wrote rather than dropped: the
      // server's own answer is a better report than the panel silently sending nothing.
      return raw;
    }
  }
  return raw;
}

// ── Starting points ─────────────────────────────────────────────────────────

/** The draft each "New skill" card starts from. */
export function draftForTemplate(template: 'http' | 'comfyui' | 'blank'): SkillDraft {
  if (template === 'comfyui') {
    return {
      ...emptySkillDraft(),
      name: 'comfyui.UpscaleModelLoader',
      description: 'Imported ComfyUI node class: UpscaleModelLoader',
      category: 'ComfyUI',
      executionType: 'internal',
      requires: 'comfyui',
      configSchema: schemaTextFromInputs([
        { name: 'inputs', type: 'object', required: true, description: 'Node inputs as JSON' },
      ]),
    };
  }
  if (template === 'http') {
    return {
      ...emptySkillDraft(),
      name: 'web.my_endpoint',
      description: 'Call an HTTP API.',
      category: 'Web',
      endpoint: 'https://api.example.com/{id}',
      configSchema: schemaTextFromInputs([{ name: 'id', type: 'string', required: true, description: 'Resource id' }]),
    };
  }
  return emptySkillDraft();
}

/**
 * The prompt for the "Describe it" path.
 *
 * The reply is parsed as JSON by {@link applyDescribedSkill}, so the prompt asks for exactly
 * that and nothing else — the Image panel's Enhance asks for "the complete new prompt" in the
 * same way, because a chatty answer is what breaks a one-shot request.
 */
export function describeSkillPrompt(description: string): string {
  return [
    'Turn this request into a single skill definition for a local AI studio.',
    'Answer with JSON only — no prose, no code fences — using this shape:',
    '{"name":"category.action","category":"Web","description":"one line","executionType":"http","endpoint":"https://…","inputs":[{"name":"id","type":"string","required":true,"description":"what it is"}]}',
    '`executionType` is "http" when the request names a URL or API, otherwise "internal".',
    `Request: ${description.trim()}`,
  ].join('\n');
}

/** The JSON object inside a model's reply, tolerating fences and surrounding prose. */
function extractJsonObject(reply: string): Record<string, unknown> | null {
  const withoutFences = reply.replace(/```(?:json)?/gi, '').trim();
  const start = withoutFences.indexOf('{');
  const end = withoutFences.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    const parsed: unknown = JSON.parse(withoutFences.slice(start, end + 1));
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** `category.action` from a sentence — the fallback when no model is available. */
export function draftFromDescription(description: string): SkillDraft {
  const text = description.trim();
  const lower = text.toLowerCase();
  const category = /\b(image|picture|draw|photo)\b/.test(lower)
    ? 'Image'
    : /\b(voice|speech|audio|sound|tts)\b/.test(lower)
      ? 'Audio'
      : /\b(video|clip|short)\b/.test(lower)
        ? 'Video'
        : /\b(http|api|url|fetch|search|reddit|rss|web)\b/.test(lower)
          ? 'Web'
          : 'Custom';
  const words = lower
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length > 2 && !['the', 'and', 'for', 'that', 'with', 'from', 'when', 'use'].includes(word));
  const action = words.slice(0, 3).join('_') || 'new_skill';
  const placeholders = [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]!);
  const isHttp = /\b(http|api|url|endpoint)\b/.test(lower);

  return {
    ...emptySkillDraft(),
    name: `${category === 'Custom' ? 'custom' : category.toLowerCase()}.${action}`,
    category,
    description: text ? text.charAt(0).toUpperCase() + text.slice(1) : '',
    executionType: isHttp ? 'http' : 'internal',
    configSchema: schemaTextFromInputs(
      placeholders.length > 0
        ? placeholders.map((name) => ({
            name,
            type: 'string' as const,
            required: true,
            description: `Value for {${name}}`,
          }))
        : [{ name: words[0] ?? 'input', type: 'string', required: true, description: 'Main input' }],
    ),
  };
}

/**
 * Fold the model's reply into a draft.
 *
 * **Total**: a reply that is not JSON, or that carries a field of the wrong shape, leaves that
 * field alone. The model is drafting a *starting point* the user then reviews, so a partial
 * answer is useful and a thrown error is not.
 */
export function applyDescribedSkill(draft: SkillDraft, reply: string): SkillDraft {
  const parsed = extractJsonObject(reply);
  if (!parsed) return draft;

  const text = (value: unknown, fallback: string): string =>
    typeof value === 'string' && value.trim() ? value.trim() : fallback;
  const executionType: SkillExecutionType =
    parsed.executionType === 'http' || parsed.executionType === 'workflow' || parsed.executionType === 'internal'
      ? parsed.executionType
      : draft.executionType;

  const inputs = Array.isArray(parsed.inputs)
    ? parsed.inputs
        .filter((row): row is Record<string, unknown> => typeof row === 'object' && row !== null)
        .map((row) => ({
          name: String(row.name ?? '').trim(),
          type: (SKILL_INPUT_TYPES as ReadonlyArray<string>).includes(String(row.type))
            ? (String(row.type) as SkillInputType)
            : ('string' as const),
          required: row.required !== false,
          description: String(row.description ?? ''),
        }))
        .filter((row) => row.name)
    : [];

  return {
    ...draft,
    name: text(parsed.name, draft.name),
    category: text(parsed.category, draft.category),
    description: text(parsed.description, draft.description),
    executionType,
    endpoint: text(parsed.endpoint, draft.endpoint),
    ...(inputs.length > 0 ? { configSchema: schemaTextFromInputs(inputs) } : {}),
  };
}
