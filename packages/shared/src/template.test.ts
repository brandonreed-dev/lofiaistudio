import { describe, expect, it } from 'vitest';
import { lookupTemplatePath, resolveTemplate, resolveTemplateDeep } from './template.js';

describe('resolveTemplate', () => {
  it('leaves text with no placeholder exactly as it was', () => {
    expect(resolveTemplate('just a prompt', {})).toBe('just a prompt');
  });

  it('resolves a dotted path through a node output', () => {
    const context = { summary: { text: 'the summary' } };
    expect(resolveTemplate('Translate: {{summary.text}}', context)).toBe('Translate: the summary');
  });

  it('resolves a top-level key, which is how a run input arrives', () => {
    expect(resolveTemplate('Hello {{name}}', { name: 'Ada' })).toBe('Hello Ada');
  });

  it('replaces every placeholder in one string, in any position', () => {
    const context = { a: { text: 'one' }, b: { text: 'two' } };
    expect(resolveTemplate('{{a.text}} then {{b.text}} then {{a.text}}', context)).toBe('one then two then one');
  });

  it('stringifies a number rather than dropping it', () => {
    expect(resolveTemplate('tokens: {{usage.total}}', { usage: { total: 42 } })).toBe('tokens: 42');
  });

  it('keeps the placeholder when the path is unknown', () => {
    // A visible `{{nope}}` is a bug the author can read; an empty string would be a
    // prompt that means something else and says nothing.
    expect(resolveTemplate('a {{nope.field}} b', {})).toBe('a {{nope.field}} b');
  });

  it('keeps the placeholder when the value is null or undefined', () => {
    expect(resolveTemplate('{{node.text}}', { node: { text: null } })).toBe('{{node.text}}');
    expect(resolveTemplate('{{node.text}}', { node: {} })).toBe('{{node.text}}');
  });

  it('keeps the placeholder when the path runs through a non-object', () => {
    expect(resolveTemplate('{{node.text.deeper}}', { node: { text: 'flat' } })).toBe('{{node.text.deeper}}');
  });

  it('ignores an empty placeholder', () => {
    // `{{}}` cannot match the pattern, so it survives untouched rather than becoming a lookup.
    expect(resolveTemplate('{{}}', { '': 'never' })).toBe('{{}}');
  });

  it('does not evaluate anything — a template is a reference, not an expression', () => {
    const context = { a: { text: 'one' } };
    expect(resolveTemplate('{{a.text.toUpperCase()}}', context)).toBe('{{a.text.toUpperCase()}}');
    expect(resolveTemplate('{{a[0]}}', context)).toBe('{{a[0]}}');
  });
});

describe('lookupTemplatePath', () => {
  it('returns the value itself, which is the point of it existing', () => {
    // `resolveTemplate` would give `"a,b"` for this array — lossy, and the reason a loop's
    // `{{items}}` used to iterate once.
    expect(lookupTemplatePath({ items: ['a', 'b'] }, 'items')).toEqual(['a', 'b']);
  });

  it('returns undefined for a path that does not resolve', () => {
    expect(lookupTemplatePath({}, 'items')).toBeUndefined();
    expect(lookupTemplatePath({ a: 'flat' }, 'a.deeper')).toBeUndefined();
  });
});

describe('resolveTemplateDeep', () => {
  const context = { summary: { text: 'the summary' }, run: { id: 'r-1' } };

  it('renders the strings inside an object and leaves the keys alone', () => {
    expect(resolveTemplateDeep({ note: '{{summary.text}}', ref: '{{run.id}}' }, context)).toEqual({
      note: 'the summary',
      ref: 'r-1',
    });
  });

  it('walks nested objects and arrays', () => {
    const input = { a: { b: ['{{run.id}}', 2] }, c: 'plain' };
    expect(resolveTemplateDeep(input, context)).toEqual({ a: { b: ['r-1', 2] }, c: 'plain' });
  });

  it('leaves numbers, booleans and null untouched', () => {
    // A header value or a body field can be a number; stringifying it here would change the JSON
    // the node sends.
    expect(resolveTemplateDeep({ n: 3, flag: false, empty: null }, context)).toEqual({
      n: 3,
      flag: false,
      empty: null,
    });
  });

  it('keeps a placeholder it cannot resolve, like the single-string form', () => {
    expect(resolveTemplateDeep({ note: '{{nope.text}}' }, context)).toEqual({ note: '{{nope.text}}' });
  });

  it('does not mutate the value it was given', () => {
    const input = { note: '{{run.id}}' };
    resolveTemplateDeep(input, context);
    expect(input.note).toBe('{{run.id}}');
  });
});
