import { describe, it, expect } from 'vitest';
import { applyToolEvent, extractCodeBlocks } from './chatHelpers';

describe('extractCodeBlocks', () => {
  it('returns an empty array when there are no fenced blocks', () => {
    expect(extractCodeBlocks('just some prose, no code')).toEqual([]);
    expect(extractCodeBlocks('')).toEqual([]);
  });

  it('extracts a single un-fenced block', () => {
    const text = '```\nconsole.log("hi")\n```';
    const blocks = extractCodeBlocks(text);
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toEqual({
      lang: '',
      code: 'console.log("hi")',
      start: 0,
      end: text.length,
    });
  });

  it('captures the language identifier', () => {
    const text = '```ts\nconst x: number = 1\n```';
    const blocks = extractCodeBlocks(text);
    expect(blocks[0].lang).toBe('ts');
    expect(blocks[0].code).toBe('const x: number = 1');
  });

  it('captures multiple blocks with correct offsets', () => {
    const text = 'intro\n```\nA\n```\nmid\n```js\nB\n```\nout';
    const blocks = extractCodeBlocks(text);
    expect(blocks).toHaveLength(2);
    expect(blocks[0].code).toBe('A');
    expect(blocks[1].lang).toBe('js');
    expect(blocks[1].code).toBe('B');
    // offsets bracket each fenced region, in order, within the source text
    expect(blocks[0].start).toBeGreaterThanOrEqual(0);
    expect(blocks[0].end).toBeGreaterThan(blocks[0].start);
    expect(blocks[0].start).toBe(text.indexOf('```'));
    expect(blocks[1].start).toBe(text.indexOf('```js'));
    expect(blocks[1].end).toBeLessThanOrEqual(text.length);
    expect(blocks[1].end).toBe(blocks[1].start + '```js\nB\n```'.length);
  });

  it('strips a single trailing newline from block content', () => {
    const text = '```\nline1\nline2\n```';
    expect(extractCodeBlocks(text)[0].code).toBe('line1\nline2');
  });

  it('handles a block with no trailing newline', () => {
    const text = '```\nline1```';
    expect(extractCodeBlocks(text)[0].code).toBe('line1');
  });

  it('does not capture un-fenced inline backticks', () => {
    const text = 'use `inline code` here';
    expect(extractCodeBlocks(text)).toEqual([]);
  });
});

describe('applyToolEvent', () => {
  it('adds a row when a call starts and updates it when the result arrives', () => {
    const started = applyToolEvent([], { callId: 'c1', name: 's_text_summarise', status: 'started' });
    expect(started).toEqual([{ id: 'c1', name: 's_text_summarise', status: 'running' }]);

    const finished = applyToolEvent(started, {
      callId: 'c1',
      name: 's_text_summarise',
      status: 'completed',
      durationMs: 42,
    });
    expect(finished).toEqual([{ id: 'c1', name: 's_text_summarise', status: 'completed', durationMs: 42 }]);
  });

  it('keeps the order the model called them in', () => {
    let calls = applyToolEvent([], { callId: 'a', name: 'first', status: 'started' });
    calls = applyToolEvent(calls, { callId: 'b', name: 'second', status: 'started' });
    calls = applyToolEvent(calls, { callId: 'a', name: 'first', status: 'completed', durationMs: 3 });

    expect(calls.map((call) => call.name)).toEqual(['first', 'second']);
  });

  it('keeps a failure’s reason where the indicator can read it', () => {
    const calls = applyToolEvent(applyToolEvent([], { callId: 'c1', name: 's_bad', status: 'started' }), {
      callId: 'c1',
      name: 's_bad',
      status: 'failed',
      durationMs: 1,
      error: 'mailbox refused',
    });

    expect(calls[0]).toMatchObject({ status: 'failed', result: 'mailbox refused' });
  });
});
