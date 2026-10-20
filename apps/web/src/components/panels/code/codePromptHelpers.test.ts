import { describe, expect, it } from 'vitest';
import {
  CODE_QUICK_ACTIONS,
  MAX_CONTEXT_CHARS,
  buildFilePrompt,
  isEmptyReply,
  normalizeReply,
  quickActionById,
  windowContext,
} from './codePromptHelpers';

/**
 * What the assistant asks the model, pinned as data.
 *
 * The two claims worth testing are both about honesty: a file too big for the context
 * says *in the prompt* how much was left out, and an action that produces something
 * applicable asks for the new text and nothing else.
 */

describe('windowContext', () => {
  it('sends a short file whole', () => {
    const window = windowContext('const a = 1;\n');

    expect(window).toEqual({ text: 'const a = 1;\n', truncated: false, omittedLines: 0 });
  });

  it('cuts a long file at a line boundary and states what it left out', () => {
    const content = Array.from({ length: 200 }, (_, index) => `line ${index}`).join('\n');
    const window = windowContext(content, 100);

    expect(window.truncated).toBe(true);
    expect(window.text).toContain('not shown');
    // The file text stays inside the cap; only the "not shown" note is extra.
    const kept = window.text.split('\n').slice(0, -1).join('\n');
    expect(kept.length).toBeLessThanOrEqual(100);
    // The count is real: the lines after the cut.
    expect(window.omittedLines).toBe(200 - kept.split('\n').length);
  });

  it('uses the documented cap by default', () => {
    const window = windowContext('x'.repeat(MAX_CONTEXT_CHARS + 10));

    expect(window.truncated).toBe(true);
  });
});

describe('buildFilePrompt', () => {
  it('names the file, carries the text and states the task', () => {
    const prompt = buildFilePrompt({ instruction: 'Explain this file', path: 'a.ts', content: 'const a = 1;\n' });

    expect(prompt).toContain('File: a.ts');
    expect(prompt).toContain('const a = 1;');
    expect(prompt).toContain('Task: Explain this file');
    expect(prompt).toContain('Answer in plain prose.');
  });

  it('asks for only the new text when the answer will be applied', () => {
    const prompt = buildFilePrompt({
      instruction: 'Convert this file to YAML',
      path: 'data.json',
      content: '{}',
      apply: 'replace',
    });

    expect(prompt).toContain('complete new contents of data.json');
    expect(prompt).toContain('no code fences');
  });

  it('sends the selection instead of the whole file when there is one', () => {
    const prompt = buildFilePrompt({
      instruction: 'What does this do?',
      path: 'a.ts',
      content: 'const a = 1;\nconst b = 2;\n',
      selection: 'const b = 2;',
    });

    expect(prompt).toContain('Selected text from a.ts');
    expect(prompt).not.toContain('const a = 1;');
  });
});

describe('normalizeReply', () => {
  it('strips a code fence, with or without a language tag', () => {
    expect(normalizeReply('```json\n{"a":1}\n```')).toBe('{"a":1}');
    expect(normalizeReply('```\nplain\n```')).toBe('plain');
  });

  it('leaves an unfenced answer alone, and trims it', () => {
    expect(normalizeReply('\n  It does a thing.\n\n')).toBe('It does a thing.');
  });

  it('treats a fenced empty answer as empty', () => {
    expect(isEmptyReply('```\n\n```')).toBe(true);
    expect(isEmptyReply('  ')).toBe(true);
    expect(isEmptyReply('real answer')).toBe(false);
  });
});

describe('quick actions', () => {
  it('marks the two actions whose answers are written into the buffer', () => {
    expect(CODE_QUICK_ACTIONS.filter((action) => action.apply).map((action) => action.id)).toEqual(['yaml', 'header']);
  });

  it('resolves by id, and returns undefined for an unknown one', () => {
    expect(quickActionById('fix')?.apply).toBeUndefined();
    expect(quickActionById('nope')).toBeUndefined();
  });
});
