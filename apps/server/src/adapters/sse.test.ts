import { describe, expect, it } from 'vitest';
import { readLines, readSseData, ssePayload, SSE_DONE } from './sse.js';

/** A Response whose body arrives in the given chunks, as a real stream would. */
function streamOf(chunks: string[]): Response {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
        controller.close();
      },
    }),
  );
}

async function collect(source: AsyncGenerator<string>): Promise<string[]> {
  const out: string[] = [];
  for await (const value of source) out.push(value);
  return out;
}

describe('readLines', () => {
  it('reassembles a line split across chunks', async () => {
    // The bug the shared reader fixes: a payload straddling a chunk boundary used to be
    // dropped entirely by the per-adapter loops that split each chunk on its own.
    const lines = await collect(readLines(streamOf(['{"mess', 'age":{"content":"hi"}}\n'])));
    expect(lines).toEqual(['{"message":{"content":"hi"}}']);
  });

  it('keeps the trailing partial line when the stream ends without a newline', async () => {
    expect(await collect(readLines(streamOf(['a\nb'])))).toEqual(['a', 'b']);
  });

  it('preserves blank lines for the caller to skip', async () => {
    expect(await collect(readLines(streamOf(['a\n\nb\n'])))).toEqual(['a', '', 'b']);
  });

  it('throws when the response has no body', async () => {
    await expect(collect(readLines(new Response(null)))).rejects.toThrow('No response body');
  });
});

describe('ssePayload', () => {
  it('strips the prefix and trims', () => {
    expect(ssePayload('data:  {"a":1} ')).toBe('{"a":1}');
  });

  it('tolerates a CRLF split', () => {
    expect(ssePayload('data: [DONE]\r')).toBe(SSE_DONE);
  });

  it('ignores lines that are not data fields', () => {
    expect(ssePayload('event: ping')).toBeUndefined();
    expect(ssePayload('')).toBeUndefined();
  });
});

describe('readSseData', () => {
  it('yields payloads in order, including the DONE sentinel', async () => {
    const payloads = await collect(
      readSseData(streamOf(['event: ping\n', 'data: {"a":1}\n\n', 'data: [DONE]\n\n'])),
    );
    expect(payloads).toEqual(['{"a":1}', SSE_DONE]);
  });

  it('yields a final payload that arrives without a trailing newline', async () => {
    expect(await collect(readSseData(streamOf(['data: {"a":1}'])))).toEqual(['{"a":1}']);
  });
});
