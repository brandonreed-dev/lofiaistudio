import { describe, expect, it } from 'vitest';
import {
  MAX_DIFF_LINES,
  MAX_TREE_NODES,
  commentPrefixFor,
  diffLines,
  formatJson,
  headerComment,
  jsonProblemAt,
  jsonTree,
  minifyJson,
  outlineFor,
  repairJsonProblem,
} from './codeEditorHelpers';

/**
 * The panel's most opinionated derivations, tested without a DOM.
 *
 * `jsonProblemAt` is the one worth reading closely: it has to turn two different V8
 * message shapes (a byte offset, and a line/column pair) into one answer, and a
 * third — `Unexpected token …` — carries no position at all. All three are real
 * output of this repo's Node.
 */

describe('jsonProblemAt', () => {
  it('reports nothing for a file that parses', () => {
    expect(jsonProblemAt('{\n  "a": 1\n}\n')).toBeNull();
  });

  it('turns V8 line/column into a jumpable problem', () => {
    const problem = jsonProblemAt('{\n  "a": 1,\n  "b": 2,\n}');

    expect(problem).toMatchObject({ line: 4, column: 1 });
    expect(problem?.message).toContain('Expected double-quoted property name');
    // The position clause is the panel's own job to state, so it is stripped.
    expect(problem?.message).not.toContain('at position');
  });

  it('points at the right place for a single-line mistake', () => {
    expect(jsonProblemAt('{"a":1,}')).toMatchObject({ line: 1, column: 8 });
  });

  it('still reports a problem when the message carries no position at all', () => {
    // Node 25: `Unexpected token ']', "[1,2,]" is not valid JSON`.
    const problem = jsonProblemAt('[1,2,]');

    expect(problem).not.toBeNull();
    expect(problem?.line).toBeGreaterThanOrEqual(1);
    expect(problem?.message.length).toBeGreaterThan(0);
  });
});

describe('repairJsonProblem', () => {
  it('removes a trailing comma and returns text that parses', () => {
    const fixed = repairJsonProblem('{\n  "a": 1,\n}');

    expect(fixed).not.toBeNull();
    expect(() => JSON.parse(fixed ?? '')).not.toThrow();
  });

  it('returns null when there is nothing to repair', () => {
    expect(repairJsonProblem('{"a": 1}')).toBeNull();
  });

  it('returns null when the repair would not make it parse', () => {
    // A missing value is not a trailing comma; offering "Apply fix" would be a lie.
    expect(repairJsonProblem('{"a": }')).toBeNull();
    expect(repairJsonProblem('{"a": 1')).toBeNull();
  });
});

describe('formatJson / minifyJson', () => {
  it('pretty-prints, and minifies back', () => {
    expect(formatJson('{"a":1}')).toBe('{\n  "a": 1\n}\n');
    expect(minifyJson('{\n  "a": 1\n}')).toBe('{"a":1}');
  });

  it('refuses a buffer that does not parse', () => {
    expect(formatJson('{oops')).toBeNull();
    expect(minifyJson('{oops')).toBeNull();
  });
});

describe('diffLines', () => {
  it('marks an unchanged file as all-same', () => {
    const lines = diffLines('a\nb\n', 'a\nb\n');

    expect(lines?.every((line) => line.kind === 'same')).toBe(true);
    expect(lines).toHaveLength(3);
  });

  it('reports an added and a removed line around the change', () => {
    const lines = diffLines('a\nb\nc\n', 'a\nB\nc\n');

    expect(lines).toEqual([
      { kind: 'same', text: 'a' },
      { kind: 'remove', text: 'b' },
      { kind: 'add', text: 'B' },
      { kind: 'same', text: 'c' },
      { kind: 'same', text: '' },
    ]);
  });

  it('refuses a file too large to diff, instead of lying about it', () => {
    const huge = Array.from({ length: MAX_DIFF_LINES + 1 }, () => 'x').join('\n');

    expect(diffLines(huge, 'x')).toBeNull();
  });
});

describe('outlineFor', () => {
  it('lists JSON keys with their shape, and one level of nesting', () => {
    const outline = outlineFor('run.json', '{\n  "runId": "x",\n  "output": {\n    "node": 1\n  }\n}');

    expect(outline).toEqual([
      { label: 'runId', detail: '"x"', line: 2, depth: 0 },
      { label: 'output', detail: '{1}', line: 3, depth: 0 },
      { label: 'node', detail: '1', line: 4, depth: 1 },
    ]);
  });

  it('returns nothing for JSON it cannot parse, rather than guessing', () => {
    expect(outlineFor('run.json', '{"a": ')).toEqual([]);
  });

  it('lists markdown headings with their level as depth', () => {
    const outline = outlineFor('notes.md', '# Title\n\ntext\n\n## Part\n');

    expect(outline).toEqual([
      { label: 'Title', detail: 'H1', line: 1, depth: 0 },
      { label: 'Part', detail: 'H2', line: 5, depth: 1 },
    ]);
  });

  it('lists python definitions and classes', () => {
    const outline = outlineFor('helpers.py', 'def clamp(x):\n    return x\n\nclass Seed:\n    pass\n');

    expect(outline.map((entry) => `${entry.detail} ${entry.label}@${entry.line}`)).toEqual([
      'def clamp@1',
      'class Seed@4',
    ]);
  });

  it('lists typescript declarations, exported or not', () => {
    const outline = outlineFor(
      'a.ts',
      'export function run() {}\nconst value = 1;\ninterface Thing {}\ntype Alias = string;\n',
    );

    expect(outline.map((entry) => entry.label)).toEqual(['run', 'value', 'Thing', 'Alias']);
  });

  it('lists css selectors, and says nothing for a language it has no rule for', () => {
    expect(outlineFor('a.css', '.card {\n  color: red;\n}\n').map((entry) => entry.label)).toEqual(['.card']);
    expect(outlineFor('a.unknown', 'whatever\n')).toEqual([]);
  });
});

describe('jsonTree', () => {
  it('describes containers with a size hint and leaves scalars as values', () => {
    const tree = jsonTree('{"a":[1,2],"b":{"c":true}}');

    expect(tree?.kind).toBe('object');
    expect(tree?.preview).toBe('{2}');
    expect(tree?.children[0]).toMatchObject({ key: 'a', kind: 'array', preview: '[2]' });
    expect(tree?.children[0]?.children[1]).toMatchObject({ key: '1', kind: 'value', preview: '2' });
    expect(tree?.children[1]?.children[0]).toMatchObject({ key: 'c', kind: 'value', preview: 'true' });
  });

  it('returns null for a buffer that does not parse, so the panel can say why', () => {
    expect(jsonTree('{oops')).toBeNull();
  });

  it('stops expanding a container that hits the node budget, rather than lying about it', () => {
    const wide = JSON.stringify({ items: Array.from({ length: MAX_TREE_NODES + 10 }, (_, index) => index) });
    const tree = jsonTree(wide);

    const items = tree?.children[0];
    expect(items?.preview).toBe(`[${MAX_TREE_NODES + 10}]`);
    expect(items?.children.length).toBeLessThan(MAX_TREE_NODES + 10);
  });
});

describe('commentPrefixFor / headerComment', () => {
  it('picks the language marker', () => {
    expect(commentPrefixFor('a.py')).toBe('#');
    expect(commentPrefixFor('a.ts')).toBe('//');
    expect(commentPrefixFor('a.md')).toBe('<!--');
    expect(commentPrefixFor('a.json')).toBeNull();
  });

  it('builds a header, one line per comment line', () => {
    expect(headerComment('a.py', 'Helpers\nClamp and friends')).toBe('# Helpers\n# Clamp and friends\n\n');
    expect(headerComment('a.md', 'Notes')).toBe('<!-- Notes -->\n\n');
  });

  it('refuses a language with no comment syntax instead of corrupting it', () => {
    expect(headerComment('a.json', 'anything')).toBeNull();
  });
});
