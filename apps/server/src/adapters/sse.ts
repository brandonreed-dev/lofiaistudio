/**
 * Server-sent-events reading, shared by every streaming adapter.
 *
 * Each adapter had grown its own copy of this loop — fetch the response, take a
 * reader, decode chunks, split on newlines, keep the partial line for the next chunk,
 * strip `data: ` — and they had drifted: some trimmed the payload and some did not,
 * only some handled a `\r\n` split, and the `[DONE]` sentinel was checked in three
 * places with two different outcomes.
 *
 * This yields the **raw payload** of each `data:` line and leaves the envelope to the
 * caller, because the envelopes genuinely differ: OpenAI-compatible providers send
 * `choices[0].delta.content`, Ollama sends `message.content`, and Ollama never sends
 * `[DONE]` at all (it ends with `{"done":true}`).
 */

/** Sentinel OpenAI-compatible streams send as the last `data:` payload. */
export const SSE_DONE = '[DONE]';

/** One `data:` payload from an SSE line, or `undefined` for anything else. */
export function ssePayload(line: string): string | undefined {
  // `\r\n` splits leave a trailing carriage return that JSON.parse tolerates but
  // `=== '[DONE]'` does not, so normalize before comparing.
  const trimmed = line.replace(/\r$/, '');
  if (!trimmed.startsWith('data:')) return undefined;
  return trimmed.slice('data:'.length).trim();
}

/**
 * Yield newline-delimited lines from a streaming response.
 *
 * This is the part every streaming adapter needs and every one had written by hand:
 * decode chunks, split on newlines, and **keep the partial line** for the next chunk.
 * The last step is what the copies kept getting wrong — Ollama's loops split each chunk
 * and dropped anything that straddled a boundary, so a token could vanish mid-reply.
 */
export async function* readLines(response: Response): AsyncGenerator<string> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('No response body');

  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      // The last element is an incomplete line (or empty); keep it for the next chunk.
      buffer = lines.pop() ?? '';

      for (const line of lines) yield line;
    }

    // A stream that ends without a trailing newline still has one line in flight.
    if (buffer) yield buffer;
  } finally {
    reader.releaseLock();
  }
}

/**
 * Read a streaming response as `data:` payloads.
 *
 * Yields payloads in order, including `SSE_DONE` when the stream sends it; a payload
 * that is not JSON is the caller's business, not this helper's.
 */
export async function* readSseData(response: Response): AsyncGenerator<string> {
  for await (const line of readLines(response)) {
    const payload = ssePayload(line);
    if (payload !== undefined && payload !== '') yield payload;
  }
}
