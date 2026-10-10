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
