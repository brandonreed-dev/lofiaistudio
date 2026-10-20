import type { CodeApplyMode, CodeQuickAction } from './types';

/**
 * The assistant's prompts, as data.
 *
 * Kept pure and separate from the request so what the panel *asks the model* is
 * reviewable and testable — the alternative (prompt strings built inline in an
 * effect) is where "why did it answer that" becomes unanswerable.
 */

/**
 * How much of a file is sent as context.
 *
 * A workspace file can be 512 KB (the route's cap) and the model behind this is
 * usually a small local one, so the context is windowed: the head of the file, cut
 * at a line boundary, with the number of lines left out stated **in the prompt** so
 * the model can say it did not see everything instead of guessing about the rest.
 */
export const MAX_CONTEXT_CHARS = 12000;

/**
 * The starter actions in the assistant's empty state.
 *
 * `apply` marks the two that produce something the panel can write into the buffer,
 * and it also changes what the prompt asks for: an applied answer has to be *only*
 * the new text, where an explanatory one is prose.
 */
export const CODE_QUICK_ACTIONS: CodeQuickAction[] = [
  {
    id: 'explain',
    label: 'Explain this file',
    instruction:
      'Explain what this file does: its purpose, the main pieces, and anything surprising or risky. Be concise — a short paragraph and a few bullets.',
  },
  {
    id: 'fix',
    label: 'Fix problems',
    instruction:
      'Find the mistakes in this file and describe exactly how to fix each one, quoting the line it is on. Do not repeat the whole file.',
  },
  {
    id: 'yaml',
    label: 'Convert to YAML',
    instruction: 'Convert this file to YAML.',
    apply: 'replace',
  },
  {
    id: 'header',
    label: 'Add header comment',
    instruction: 'Write a short header comment for this file: what it is and what it is for. At most four lines.',
    apply: 'prepend',
  },
];

/** The quick action with this id, or `undefined`. */
export function quickActionById(id: string): CodeQuickAction | undefined {
  return CODE_QUICK_ACTIONS.find((action) => action.id === id);
}

export interface ContextWindow {
  /** The text to send — the head of the file, plus a note when it was cut. */
  text: string;
  /** True when the file did not fit. */
  truncated: boolean;
  /** Lines the model will not see; 0 when nothing was cut. */
  omittedLines: number;
}

/**
 * The head of `content`, cut at a line boundary, with an honest note about what was
 * left out.
 */
export function windowContext(content: string, maxChars: number = MAX_CONTEXT_CHARS): ContextWindow {
  if (content.length <= maxChars) return { text: content, truncated: false, omittedLines: 0 };

  const head = content.slice(0, maxChars);
  const cut = head.lastIndexOf('\n');
  const kept = cut > 0 ? head.slice(0, cut) : head;
  const omittedLines = content.slice(kept.length).split('\n').length - 1;
  return {
    text: `${kept}\n… (${omittedLines} more line${omittedLines === 1 ? '' : 's'} not shown)`,
    truncated: true,
    omittedLines,
  };
}

export interface FilePromptOptions {
  /** The task, as the quick action states it (or the user's own question). */
  instruction: string;
  /** Workspace path, so the model can reason about the language. */
  path: string;
  content: string;
  /** The editor selection, when the user asked about a part of the file. */
  selection?: string;
  /** When set, the answer is expected to be applied to the buffer. */
  apply?: CodeApplyMode;
}

/** The instruction clause that keeps an applied answer applicable. */
function applyClause(apply: CodeApplyMode | undefined, path: string): string {
  if (apply === 'replace') {
    return `Answer with the complete new contents of ${path} and nothing else — no explanation, no code fences.`;
  }
  if (apply === 'prepend') {
    return 'Answer with only the comment lines to place at the very top of the file — no code, no fences, no explanation.';
  }
  return 'Answer in plain prose.';
}

/**
 * The one-shot prompt for a file (and optionally a selection), as
 * `POST /api/text/complete` expects it.
 */
export function buildFilePrompt({ instruction, path, content, selection, apply }: FilePromptOptions): string {
  const context = windowContext(selection && selection.trim() ? selection : content);
  const scope = selection && selection.trim() ? `Selected text from ${path}` : `File: ${path}`;
  return [
    'You are a coding assistant working on a local workspace.',
    `${scope}:`,
    '```',
    context.text,
    '```',
    '',
    `Task: ${instruction}`,
    applyClause(apply, path),
  ].join('\n');
}

/**
 * A model reply as text the panel can show or apply: code fences stripped, and the
 * surrounding blank lines trimmed.
 *
 * Fences are stripped unconditionally rather than only for applied replies, because
 * a model that was told "no fences" still emits them often enough that showing them
 * to the user is the more surprising outcome.
 */
export function normalizeReply(reply: string): string {
  const trimmed = reply.trim();
  const fenced = /^```[^\n]*\n([\s\S]*?)\n?```$/.exec(trimmed);
  return (fenced?.[1] ?? trimmed).trim();
}

/** True when the reply carries nothing worth showing. */
export function isEmptyReply(reply: string): boolean {
  return normalizeReply(reply).length === 0;
}
