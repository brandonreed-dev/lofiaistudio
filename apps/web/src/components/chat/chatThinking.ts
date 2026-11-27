/** What a reply separates into: the chain of thought and the visible answer. */
export interface ThinkingSplit {
  thinking: string;
  answer: string;
  /** True when a thinking block was opened but not closed yet (mid-stream). */
  open: boolean;
}

const OPEN_TAG = '<think>';
const CLOSE_TAG = '</think>';

/**
 * Split a reply on its thinking delimiters.
 *
 * Local runtimes stream their chain of thought as a literal `<think>` … `</think>` block; this
 * parser is display-only, so an unclosed block while tokens are still arriving simply stays
 * marked open. It never changes what is sent to the model or stored.
 */
export function splitThinking(content: string): ThinkingSplit {
  if (!content) return { thinking: '', answer: '', open: false };

  let thinking = '';
  let answer = '';
  let open = false;
  let rest = content;

  while (true) {
    const start = rest.toLowerCase().indexOf(OPEN_TAG);
    if (start === -1) {
      answer += rest;
      break;
    }
    answer += rest.slice(0, start);
    const after = rest.slice(start + OPEN_TAG.length);
    const end = after.toLowerCase().indexOf(CLOSE_TAG);
    if (end === -1) {
      thinking += (thinking ? '\n' : '') + after;
      open = true;
      break;
    }
    thinking += (thinking ? '\n' : '') + after.slice(0, end);
    rest = after.slice(end + CLOSE_TAG.length);
  }

  return { thinking: thinking.trim(), answer: answer.trim(), open };
}
