import type { ChatToolEvent, ToolCallInfo } from '@lofiaistudio/shared';

export interface CodeBlock {
  lang: string;
  code: string;
  /** Start offset of the fenced block (inclusive), in `text`. */
  start: number;
  /** End offset of the fenced block (exclusive), in `text`. */
  end: number;
}

/**
 * Extracts fenced code blocks (```lang ... ```) from a markdown string.
 *
 * Lifted out of `ChatMessage` so it can be shared and unit-tested in isolation
 * (e.g. for the "copy all code" affordance). Returns offset metadata so callers
 * can preserve surrounding text if needed.
 */
export function extractCodeBlocks(text: string): CodeBlock[] {
  const blocks: CodeBlock[] = [];
  const regex = /```(\w+)?\n?([\s\S]*?)```/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(text)) !== null) {
    blocks.push({
      lang: m[1] || '',
      code: (m[2] ?? '').replace(/\n$/, ''),
      start: m.index,
      end: m.index + m[0].length,
    });
  }
  return blocks;
}

/**
 * Builds the context preamble injected before the user's prompt from the
 * attached chat context documents. Returns '' when there are none.
 */
export function buildContextString(docs: Array<{ id: string; name: string; content: string }>): string {
  if (docs.length === 0) return '';
  const contextParts = docs.map((doc) => `--- Context from ${doc.name} ---\n${doc.content}\n`);
  return '\n' + contextParts.join('\n') + '--- End Context ---\n';
}

/**
 * Folds one tool event into a message's tool-call list.
 *
 * The server sends a `tool_call` frame when a call starts and a `tool_result` when it ends, so the two
 * frames are matched on `callId` (the row appears on the start and is updated by the result). Pure and
 * order-preserving, because the transcript shows the calls in the order the model made them.
 */
export function applyToolEvent(calls: ToolCallInfo[], event: ChatToolEvent): ToolCallInfo[] {
  const entry: ToolCallInfo = {
    id: event.callId,
    name: event.name,
    status: event.status === 'started' ? 'running' : event.status,
    ...(event.durationMs !== undefined ? { durationMs: event.durationMs } : {}),
    // A failed or skipped call keeps its reason where the indicator can show it. A skip is not a
    // failure: it is the Studio saying it did not act alone, and the trace says so in its own colour.
    ...(event.error || event.reason ? { result: event.error ?? event.reason } : {}),
  };
  const index = calls.findIndex((call) => call.id === event.callId);
  if (index === -1) return [...calls, entry];
  return calls.map((call, position) => (position === index ? { ...call, ...entry } : call));
}
