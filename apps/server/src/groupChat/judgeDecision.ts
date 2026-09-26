import type { GroupChatAgentInfo } from '@lofiaistudio/shared';

// Room limits live in `@lofiaistudio/shared` so the UI and the server agree.
export {
  clampMaxRounds,
  clampMaxTurns,
  DEFAULT_MAX_ROUNDS,
  DEFAULT_MAX_TURNS,
  MIN_MAX_ROUNDS,
  MAX_MAX_ROUNDS,
  MIN_MAX_TURNS,
  MAX_MAX_TURNS,
} from '@lofiaistudio/shared';

/**
 * Judge & Jury decision layer — pure functions only (no I/O), so the Judge's
 * prompt and its machine-readable directive are unit-testable without an LLM.
 *
 * The Judge is an *active project manager*: every judge turn is a visible chat
 * message whose first line is a JSON directive telling the server who speaks
 * next (or that the conversation is over). The server strips the directive
 * before streaming the message to the room.
 */

export type JudgeAction = 'speak' | 'stop';

export interface JudgeDecision {
  action: JudgeAction;
  /** Jury member to call next (`null` when stopping). */
  agentId: string | null;
  reason: string;
  /** What the Judge wants the chosen agent to do. */
  instruction: string;
  /** False when this came from {@link fallbackDecision} instead of a parsed directive. */
  parsed: boolean;
}

export interface JudgeDecisionContext {
  judge: GroupChatAgentInfo;
  jury: GroupChatAgentInfo[];
  /** Review cycle (1-based). */
  round: number;
  maxRounds: number;
  /** Total agent messages already used (judge + jury). */
  turnIndex: number;
  maxTurns: number;
  lastSpeakerId: string | null;
  /** Room-level instructions, forwarded to the Judge verbatim. */
  systemPrompt: string;
}

/** Judge turns allowed to be unreadable before the loop stops outright. */
export const MAX_JUDGE_PARSE_FAILURES = 2;

/** The jury, with the Judge filtered out defensively. */
export function fallbackOrder(ctx: Pick<JudgeDecisionContext, 'judge' | 'jury'>): GroupChatAgentInfo[] {
  return ctx.jury.filter((a) => a.id !== ctx.judge.id);
}

/**
 * Deterministic next speaker used when the Judge's directive cannot be read:
 * roster order, skipping the agent who just spoke. Guarantees the conversation
 * always progresses instead of stalling on an unparseable model.
 */
export function fallbackDecision(ctx: JudgeDecisionContext): JudgeDecision {
  const order = fallbackOrder(ctx);
  const next = order.find((a) => a.id !== ctx.lastSpeakerId) ?? order[0] ?? null;
  if (!next) {
    return {
      action: 'stop',
      agentId: null,
      reason: 'No jury agents are available to call.',
      instruction: '',
      parsed: false,
    };
  }
  return {
    action: 'speak',
    agentId: next.id,
    reason: 'Judge directive was not machine-readable; falling back to roster order.',
    instruction: '',
    parsed: false,
  };
}

/** Resolves a Judge-supplied id/name to a jury member. */
export function resolveJuryAgent(
  value: unknown,
  ctx: Pick<JudgeDecisionContext, 'judge' | 'jury'>,
): GroupChatAgentInfo | null {
  if (typeof value !== 'string') return null;
  const needle = value.trim().toLowerCase();
  if (!needle) return null;

  const candidates = fallbackOrder(ctx);
  const byId = candidates.find((a) => a.id.toLowerCase() === needle);
  if (byId) return byId;

  const byName = candidates.find((a) => a.name.toLowerCase() === needle);
  if (byName) return byName;

  // Loose match (e.g. the model wrote "Design" for "Design Agent") — only
  // accepted when it is unambiguous.
  const loose = candidates.filter(
    (a) =>
      needle.length >= 3 &&
      (a.name.toLowerCase().includes(needle) || needle.includes(a.name.toLowerCase())),
  );
  return loose.length === 1 ? loose[0]! : null;
}

/** Extracts the first balanced `{...}` object from model output. */
export function extractFirstJsonObject(text: string): string | null {
  const start = text.indexOf('{');
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < text.length; i++) {
    const ch = text[i]!;
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}

/**
 * Removes the JSON directive (and any stray code fences) so the message shown
 * to the room contains only the Judge's natural-language text.
 */
export function stripJudgeDirective(raw: string): string {
  const json = extractFirstJsonObject(raw);
  const withoutJson = json ? raw.replace(json, ' ') : raw;
  return withoutJson
    .replace(/```(?:json)?/gi, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const STOP_WORDS = new Set(['stop', 'done', 'finish', 'finished', 'end', 'complete', 'completed']);
const TARGET_KEYS = ['agentId', 'agent', 'nextAgent', 'target', 'speaker'] as const;

/**
 * Parses a Judge turn into a decision. Returns `null` when the output carries
 * no usable directive (the caller then falls back deterministically).
 */
export function parseJudgeDirective(raw: string, ctx: JudgeDecisionContext): JudgeDecision | null {
  const json = extractFirstJsonObject(raw);
  if (!json) {
    if (/^\s*stop\b/i.test(raw)) {
      return { action: 'stop', agentId: null, reason: '', instruction: '', parsed: true };
    }
    return null;
  }

  let data: Record<string, unknown>;
  try {
    data = JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }

  const reason = typeof data.reason === 'string' ? data.reason.trim() : '';
  const instruction = typeof data.instruction === 'string' ? data.instruction.trim() : '';

  // Accept `{action:'stop'}`, `{decision:'stop'}` and `{next:'stop'}` shortcuts.
  const rawAction = [data.action, data.decision, data.next].find((v) => typeof v === 'string') as
    | string
    | undefined;
  if (STOP_WORDS.has(rawAction?.trim().toLowerCase() ?? '')) {
    return { action: 'stop', agentId: null, reason, instruction, parsed: true };
  }

  let target: unknown;
  for (const key of TARGET_KEYS) {
    const value = data[key];
    if (typeof value === 'string' && value.trim()) {
      target = value;
      break;
    }
  }
  if (target === undefined && typeof data.next === 'string' && !STOP_WORDS.has(data.next.trim().toLowerCase())) {
    target = data.next;
  }

  const agent = resolveJuryAgent(target, ctx);
  if (!agent) return null;

  return { action: 'speak', agentId: agent.id, reason, instruction, parsed: true };
}

/**
 * Builds the Judge's system + user prompt. `transcript` is the windowed,
 * speaker-attributed conversation history.
 */
export function buildJudgeDecisionPrompt(
  ctx: JudgeDecisionContext,
  transcript: string,
): { system: string; user: string } {
  const roster = fallbackOrder(ctx)
    .map((a) => `- id="${a.id}" | ${a.name} — ${a.role}`)
    .join('\n');

  const lastSpeaker = ctx.lastSpeakerId
    ? ctx.jury.find((a) => a.id === ctx.lastSpeakerId)?.name ?? ctx.lastSpeakerId
    : 'none';
  const remaining = Math.max(0, ctx.maxTurns - ctx.turnIndex);

  const system = `You are ${ctx.judge.name}, the orchestrator (project manager) of a group conversation.
Your role: ${ctx.judge.role}

You do not do the work yourself. You plan, delegate to the best-suited jury member, review their reply, and decide when the request is fully answered.

=== Jury (the ONLY agents you may call) ===
${roster || '(no jury members available)'}

=== Rules ===
1. Call exactly one jury agent per turn, using their exact id.
2. Never call yourself, and never call an agent that is not listed above.
3. Prefer the jury member whose role best matches the next step of the work.
4. Avoid calling the same agent twice in a row unless you explain why in "reason".
5. Answer "stop" once the request is fully addressed, or when the message budget is nearly exhausted.
6. ALWAYS begin your reply with one single-line JSON directive, followed by your visible message to the room.

=== Required output format ===
{"action":"speak","agentId":"<jury id>","reason":"<one short sentence>","instruction":"<what that agent must do>"}
<your visible message: the plan, the delegation, the review, or a summary>

or, when finished:

{"action":"stop","reason":"<one short sentence>"}
<your visible final summary>`;

  const user = `${ctx.systemPrompt ? `Room instructions:\n${ctx.systemPrompt}\n\n` : ''}=== Conversation so far ===
${transcript || '(the user has just sent the opening message)'}

=== Your turn ===
Review cycle ${ctx.round} of ${ctx.maxRounds}. Messages used: ${ctx.turnIndex} of ${ctx.maxTurns} (${remaining} left).
Last speaker: ${lastSpeaker}
Decide what happens next and reply using the required format.`;

  return { system, user };
}
