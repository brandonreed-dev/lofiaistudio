import type { Agent, AgentCapabilities, AgentStatus, Skill } from '@lofiaistudio/shared';
import {
  DEFAULT_AGENT_PROMPT,
  INTERNAL_PROJECT_ID,
  JAYNE_AGENT_ID,
  JAYNE_AGENT_MODEL,
  JAYNE_AGENT_PROMPT,
} from '@lofiaistudio/shared';
import { AGENT_COLOR_PAIRS, colorPairFor, type AgentTemplate } from './agentCatalog';

/**
 * The agent editor's form, as data.
 *
 * The shared quick-create drawer submitted a `FormData` and read it back in a
 * payload builder, which is fine for a form that is only ever saved — but the
 * editor also has a **live preview**, an **unsaved-changes** marker, `Ctrl+S` and
 * a discard guard, and every one of those needs the draft in hand. So the draft
 * lives here as a plain object, with the conversions to and from an `Agent` as
 * pure functions:
 *
 * - **The draft is the only writable state.** Nothing reads the DOM to save.
 * - **Every capability the runner honours is written back.** The old builder
 *   returned four of the six `AgentCapabilities` flags, and because an update
 *   merges `{ ...existing, ...patch }` that silently erased `projectRead` /
 *   `projectWrite` on every save.
 * - **A partial row is a valid row.** Every field is read with a fallback, so an
 *   agent written before a field existed opens without throwing.
 */

/** What the editor writes. Mirrors `Agent` minus the fields it does not own. */
export interface AgentDraft {
  name: string;
  role: string;
  /** The project's **name**, kept for the card, the search and every legacy reader. */
  project: string;
  /**
   * The project's id — what the Studio-wide scope actually filters by (`P-3`).
   *
   * `''` means the row has none stored yet; the select resolves the legacy name against the project list so an
   * agent created before scoping still opens on the right row rather than on Internal.
   */
  projectId: string;
  /** `scope: 'global'` — an agent every project can see, chosen deliberately rather than by omission. */
  global: boolean;
  status: AgentStatus;
  model: string;
  systemPrompt: string;
  greeting: string;
  avatar: string;
  avatarImageUrl: string;
  colorA: string;
  colorB: string;
  ttsModel: string;
  sttModel: string;
  skillIds: string[];
  workflowIds: string[];
  /** ArtCraft apps this agent may call. Empty means none. */
  craftAppIds: string[];
  /**
   * True when the stored row had no `craftAppIds` at all.
   *
   * Absent means "legacy: every ready app", while `[]` means "none". The editor must preserve that
   * distinction: opening an old agent to rename it must not silently revoke its integrations.
   */
  craftAppIdsUnset: boolean;
  /** Configured MCP servers this agent may call. Empty means none. */
  mcpServerIds: string[];
  /** The same unset-vs-empty rule for MCP servers. */
  mcpServerIdsUnset: boolean;
  /** Other agents this one may delegate to. Empty means none. */
  subagentIds: string[];
  /** Context window override in tokens; `null` = engine/chat default. */
  contextLength: number | null;
  capabilities: AgentCapabilities;
}

/** The mock's default greeting, and the one the template picker seeds a new agent with. */
export const DEFAULT_AGENT_GREETING = 'Hello! How can I help?';
export const DEFAULT_TTS_MODEL = 'Qwen3-TTS';
export const DEFAULT_STT_MODEL = 'Qwen3-ASR';
/** The project a new agent lands in until it is pointed at a real one. */
export const DEFAULT_AGENT_PROJECT = 'Internal';

const EMPTY_CAPABILITIES: AgentCapabilities = {
  skillRead: false,
  skillCreate: false,
  skillUpdate: false,
  skillDelete: false,
  projectRead: false,
  projectWrite: false,
};

/** Every capability off, keeping only the stored values that are really `true`. */
export function normalizeCapabilities(value?: Partial<AgentCapabilities> | null): AgentCapabilities {
  return {
    skillRead: value?.skillRead === true,
    skillCreate: value?.skillCreate === true,
    skillUpdate: value?.skillUpdate === true,
    skillDelete: value?.skillDelete === true,
    projectRead: value?.projectRead === true,
    projectWrite: value?.projectWrite === true,
  };
}

/** A blank agent, pre-filled with the same defaults the drawer used. */
export function emptyAgentDraft(index = 0): AgentDraft {
  const [colorA, colorB] = colorPairFor(index);
  return {
    name: '',
    role: '',
    project: DEFAULT_AGENT_PROJECT,
    projectId: INTERNAL_PROJECT_ID,
    global: false,
    status: 'active',
    model: JAYNE_AGENT_MODEL,
    systemPrompt: DEFAULT_AGENT_PROMPT,
    greeting: DEFAULT_AGENT_GREETING,
    avatar: '',
    avatarImageUrl: '',
    colorA,
    colorB,
    ttsModel: DEFAULT_TTS_MODEL,
    sttModel: DEFAULT_STT_MODEL,
    skillIds: [],
    workflowIds: [],
    craftAppIds: [],
    craftAppIdsUnset: false,
    mcpServerIds: [],
    mcpServerIdsUnset: false,
    subagentIds: [],
    contextLength: null,
    capabilities: { ...EMPTY_CAPABILITIES },
  };
}

/** Read an existing row into the draft. An absent row is a new agent. */
export function draftFromAgent(agent?: Agent): AgentDraft {
  if (!agent) return emptyAgentDraft();
  return {
    name: agent.name ?? '',
    role: agent.role ?? '',
    project: agent.project || DEFAULT_AGENT_PROJECT,
    projectId: agent.projectId ?? '',
    global: agent.scope === 'global',
    status: (agent.status ?? 'active') as AgentStatus,
    model: agent.model || JAYNE_AGENT_MODEL,
    systemPrompt: agent.systemPrompt ?? '',
    greeting: agent.greeting ?? DEFAULT_AGENT_GREETING,
    avatar: agent.avatar ?? '',
    avatarImageUrl: agent.avatarImageUrl ?? '',
    colorA: agent.colorA || AGENT_COLOR_PAIRS[0]![0],
    colorB: agent.colorB || AGENT_COLOR_PAIRS[0]![1],
    // `voiceModel` is the older field; either one is the agent's TTS model.
    ttsModel: agent.ttsModel || agent.voiceModel || DEFAULT_TTS_MODEL,
    sttModel: agent.sttModel || DEFAULT_STT_MODEL,
    skillIds: [...(agent.skillIds ?? [])],
    workflowIds: [...(agent.workflowIds ?? [])],
    craftAppIds: [...(agent.craftAppIds ?? [])],
    craftAppIdsUnset: agent.craftAppIds === undefined,
    mcpServerIds: [...(agent.mcpServerIds ?? [])],
    mcpServerIdsUnset: agent.mcpServerIds === undefined,
    subagentIds: [...(agent.subagentIds ?? [])],
    contextLength: agent.contextLength ?? null,
    capabilities: normalizeCapabilities(agent.capabilities),
  };
}

/**
 * The letter the avatar shows.
 *
 * A stored avatar wins, because an existing agent's initial is part of how it is
 * recognised; only a new one derives it from the name.
 */
export function draftAvatar(draft: AgentDraft, existing?: Agent): string {
  return existing?.avatar || draft.avatar || draft.name.trim()[0]?.toUpperCase() || 'A';
}

/**
 * The draft as a row, for the preview and the avatar.
 *
 * Not a saved entity — the id is synthetic for a new agent — but shaped like one so
 * the shared `AgentAvatar` and status chip can render the draft without a second,
 * subtly different copy of the same markup.
 */
export function draftPreviewAgent(draft: AgentDraft, existing?: Agent): Agent {
  return {
    id: existing?.id ?? 'draft',
    name: draft.name.trim() || 'New agent',
    role: draft.role.trim(),
    model: draft.model,
    systemPrompt: draft.systemPrompt,
    status: draft.status,
    project: draft.project.trim() || DEFAULT_AGENT_PROJECT,
    projectId: draft.projectId || INTERNAL_PROJECT_ID,
    scope: draft.global ? 'global' : 'project',
    avatar: draftAvatar(draft, existing),
    ...(draft.avatarImageUrl.trim() ? { avatarImageUrl: draft.avatarImageUrl.trim() } : {}),
    colorA: draft.colorA,
    colorB: draft.colorB,
    skillIds: [...draft.skillIds],
    workflowIds: [...draft.workflowIds],
    craftAppIds: [...draft.craftAppIds],
    mcpServerIds: [...draft.mcpServerIds],
    subagentIds: [...draft.subagentIds],
    contextLength: draft.contextLength,
    runCount: existing?.runCount ?? 0,
    capabilities: normalizeCapabilities(draft.capabilities),
    ttsModel: draft.ttsModel,
    sttModel: draft.sttModel,
    greeting: draft.greeting,
    createdAt: existing?.createdAt ?? '',
    updatedAt: existing?.updatedAt ?? '',
  };
}

/** The name a template seeds — "Blank" leaves it empty so the user must name it. */
export function templateAgentName(template: AgentTemplate): string {
  return template.id === 'blank' ? '' : template.name;
}

/** Fill a draft from a starter persona. */
export function applyTemplate(draft: AgentDraft, template: AgentTemplate): AgentDraft {
  return {
    ...draft,
    name: templateAgentName(template),
    role: template.role,
    systemPrompt: template.systemPrompt,
    avatar: '',
  };
}

/** `null` when the draft is saveable, otherwise the reason it is not. */
export function nameProblem(draft: AgentDraft): string | null {
  return draft.name.trim() ? null : 'Give the agent a name first.';
}

/** Add or remove an id, without mutating the array the draft came from. */
export function toggleId(ids: string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((value) => value !== id) : [...ids, id];
}

/**
 * The payload an agent is created or updated with.
 *
 * Field by field the same shape the drawer wrote, except that **all six**
 * capabilities are returned — dropping `projectRead` / `projectWrite` here is
 * what used to erase an agent's project access on every save.
 */
export function agentPayloadFromDraft(draft: AgentDraft, existing?: Agent): Partial<Agent> {
  const name = draft.name.trim() || 'Untitled';
  const ttsModel = draft.ttsModel || existing?.ttsModel || existing?.voiceModel || DEFAULT_TTS_MODEL;
  const isSpokesperson = existing?.id === JAYNE_AGENT_ID;
  return {
    name,
    role: draft.role.trim() || (isSpokesperson ? 'LoFi AI Studio spokesperson' : 'Local AI worker'),
    model: draft.model || JAYNE_AGENT_MODEL,
    systemPrompt: draft.systemPrompt.trim() || (isSpokesperson ? JAYNE_AGENT_PROMPT : DEFAULT_AGENT_PROMPT),
    status: draft.status,
    project: draft.project.trim() || DEFAULT_AGENT_PROJECT,
    // The id the scope filters by, and the scope itself — `P-3` closed the hole where only a free-text name
    // was written, which left a new agent invisible to every project filter.
    projectId: draft.projectId || INTERNAL_PROJECT_ID,
    // Written on every save rather than only when global: a PUT merges, so leaving the key out would leave a
    // once-global agent global for ever — a setting that cannot be turned off is the `isWorkflowTab` failure.
    scope: draft.global ? 'global' : 'project',
    avatar: draftAvatar(draft, existing),
    avatarImageUrl: draft.avatarImageUrl.trim(),
    colorA: draft.colorA,
    colorB: draft.colorB,
    capabilities: normalizeCapabilities(draft.capabilities),
    skillIds: [...draft.skillIds],
    workflowIds: [...draft.workflowIds],
    // Omitted only while the stored row had no value **and** nothing was added, so a rename cannot
    // turn "legacy: every ready app" into "none". A non-empty list on an unset draft is an explicit
    // grant (the test and any caller that sets ids without clearing the sentinel), so it is written.
    ...(draft.craftAppIdsUnset && draft.craftAppIds.length === 0 ? {} : { craftAppIds: [...draft.craftAppIds] }),
    ...(draft.mcpServerIdsUnset && draft.mcpServerIds.length === 0 ? {} : { mcpServerIds: [...draft.mcpServerIds] }),
    subagentIds: [...draft.subagentIds],
    // Always written (null clears): a PUT merges, so leaving the key out would keep a previously
    // configured window for ever — the same "setting that cannot be turned off" failure `scope` fixed.
    contextLength: draft.contextLength,
    ttsModel,
    sttModel: draft.sttModel || existing?.sttModel || DEFAULT_STT_MODEL,
    // The older field, kept in step so both readers agree.
    voiceModel: ttsModel,
    greeting: draft.greeting.trim() || existing?.greeting || DEFAULT_AGENT_GREETING,
    ...(existing ? {} : { runCount: 0 }),
  };
}

/** Compare two id sets without caring about order. */
function sameIds(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((id) => b.includes(id));
}

/**
 * Whether an allow-list changed, respecting the legacy "unset" sentinel.
 *
 * Both unset is unchanged; one unset is a real edit; both set compares the ids. Without this, opening
 * an old agent would look dirty immediately (its empty draft vs. an absent row) and saving would
 * convert the legacy grant into an empty one.
 */
function idSetDirty(current: string[], currentUnset: boolean, base: string[], baseUnset: boolean): boolean {
  // Two untouched legacy rows are both "every ready app" and have no ids to compare.
  if (currentUnset && current.length === 0 && baseUnset && base.length === 0) return false;
  // A non-empty list on an unset draft is an explicit grant; compare it with whatever the base holds.
  if (currentUnset && baseUnset) return !sameIds(current, base);
  if (currentUnset || baseUnset) return true;
  return !sameIds(current, base);
}

/**
 * Whether the draft differs from the row it came from.
 *
 * Compared field by field rather than by serialising: key order is not a promise
 * anyone made, and a false "unsaved changes" would train the user to ignore it.
 */
export function isDraftDirty(draft: AgentDraft, existing?: Agent): boolean {
  const base = draftFromAgent(existing);
  const before = normalizeCapabilities(base.capabilities);
  const after = normalizeCapabilities(draft.capabilities);
  return (
    draft.name.trim() !== base.name.trim() ||
    draft.role.trim() !== base.role.trim() ||
    draft.project.trim() !== base.project.trim() ||
    draft.status !== base.status ||
    draft.model !== base.model ||
    draft.systemPrompt !== base.systemPrompt ||
    draft.greeting.trim() !== base.greeting.trim() ||
    draft.avatarImageUrl.trim() !== base.avatarImageUrl.trim() ||
    draft.colorA !== base.colorA ||
    draft.colorB !== base.colorB ||
    draft.ttsModel !== base.ttsModel ||
    draft.sttModel !== base.sttModel ||
    !sameIds(draft.skillIds, base.skillIds) ||
    !sameIds(draft.workflowIds, base.workflowIds) ||
    idSetDirty(draft.craftAppIds, draft.craftAppIdsUnset, base.craftAppIds, base.craftAppIdsUnset) ||
    idSetDirty(draft.mcpServerIds, draft.mcpServerIdsUnset, base.mcpServerIds, base.mcpServerIdsUnset) ||
    !sameIds(draft.subagentIds, base.subagentIds) ||
    (Object.keys(before) as Array<keyof AgentCapabilities>).some((key) => before[key] !== after[key])
  );
}

/** One capability checkbox. */
export interface CapabilityMeta {
  key: keyof AgentCapabilities;
  label: string;
  hint: string;
}

/** The capability toggles, in the order the Permissions section shows them. */
export const AGENT_CAPABILITY_META: ReadonlyArray<CapabilityMeta> = [
  { key: 'skillRead', label: 'Read skills', hint: 'Look up what a skill does before using it.' },
  { key: 'skillCreate', label: 'Create skills', hint: 'Add a new skill during a run.' },
  { key: 'skillUpdate', label: 'Update skills', hint: 'Change a skill it can already read.' },
  { key: 'skillDelete', label: 'Delete skills', hint: 'Remove installed skills (it must ask first).' },
  { key: 'projectRead', label: 'Read project files', hint: 'Open files in the projects it is pointed at.' },
  { key: 'projectWrite', label: 'Write project files', hint: 'Create or edit files in those projects.' },
];

/** The capabilities the draft grants, as labels — for the preview and the summary. */
export function grantedCapabilityLabels(draft: AgentDraft): string[] {
  const capabilities = normalizeCapabilities(draft.capabilities);
  return AGENT_CAPABILITY_META.filter((meta) => capabilities[meta.key]).map((meta) => meta.label);
}

/** Skills grouped by their category, in catalogue order. */
export function skillGroups(skills: Skill[]): Array<{ category: string; skills: Skill[] }> {
  const groups = new Map<string, Skill[]>();
  for (const skill of skills) {
    const category = skill.category?.trim() || 'Uncategorised';
    const bucket = groups.get(category);
    if (bucket) bucket.push(skill);
    else groups.set(category, [skill]);
  }
  return [...groups].map(([category, items]) => ({ category, skills: items }));
}

/**
 * The names of the selected ids, in catalogue order.
 *
 * Catalogue order (not selection order) so the preview reads the way the picker
 * does, and unknown ids are skipped rather than shown as raw ids.
 */
export function namedSelection(ids: string[], items: ReadonlyArray<{ id: string; name?: string }>): string[] {
  return items.filter((item) => ids.includes(item.id)).map((item) => item.name?.trim() || item.id);
}

/** The categories of the skills the *draft* has selected — its tool set as it will be. */
export function draftSkillCategories(draft: AgentDraft, skills: Skill[]): string[] {
  const selected = skills.filter((skill) => draft.skillIds.includes(skill.id));
  return [...new Set(selected.map((skill) => skill.category?.trim() || 'Uncategorised'))].sort((a, b) =>
    a.localeCompare(b),
  );
}

// ── Section navigation ──────────────────────────────────────────────────────

export type AgentEditorSectionId =
  'identity' | 'brain' | 'voice' | 'skills' | 'integrations' | 'permissions' | 'triggers';

export interface AgentEditorSection {
  id: AgentEditorSectionId;
  label: string;
}

/** The left nav's sections, in scroll order. */
export const AGENT_EDITOR_SECTIONS: ReadonlyArray<AgentEditorSection> = [
  { id: 'identity', label: 'Identity' },
  { id: 'brain', label: 'Brain' },
  { id: 'voice', label: 'Voice' },
  { id: 'skills', label: 'Skills & workflows' },
  { id: 'integrations', label: 'Integrations' },
  { id: 'permissions', label: 'Permissions' },
  { id: 'triggers', label: 'Triggers' },
];

/**
 * Which nav entry is current, from measured section offsets.
 *
 * The last section whose top has reached the viewport wins, and the first is
 * returned while the list is still at the top — so the nav always shows exactly
 * one entry rather than flickering to none.
 */
export function activeSectionId(
  tops: ReadonlyArray<{ id: string; top: number }>,
  scrollTop: number,
  threshold = 24,
): string | null {
  if (tops.length === 0) return null;
  let active = tops[0]!.id;
  for (const entry of tops) {
    if (entry.top <= scrollTop + threshold) active = entry.id;
    else break;
  }
  return active;
}
