import type { Extension } from '@codemirror/state';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { EditorView } from '@codemirror/view';
import { tags as t } from '@lezer/highlight';

/**
 * CodeMirror theme for the Code panel.
 *
 * Chrome colours are expressed with the Studio's design tokens (`--bg-*`,
 * `--text-*`, `--accent`, ...) so the editor automatically follows the
 * `:root` / `:root.dark` variables that `Layout.tsx` toggles — no duplicated
 * palette. Only the syntax highlight colours are hard-coded, because token
 * variables can't express a full grammar palette; the two palettes below are
 * tuned for the light (`#ffffff`) and dark (`#0f1117`) editor backgrounds.
 */

const chrome = EditorView.theme({
  '&': {
    height: '100%',
    backgroundColor: 'var(--bg-1)',
    color: 'var(--text-1)',
    fontSize: '13px',
  },
  '.cm-scroller': {
    fontFamily: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
    lineHeight: '1.5',
  },
  '.cm-content': { caretColor: 'var(--accent)' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--accent)' },
  '.cm-gutters': {
    backgroundColor: 'var(--bg-3)',
    color: 'var(--text-3)',
    borderRight: '1px solid var(--border-c)',
  },
  '.cm-activeLine': { backgroundColor: 'var(--accent-glow)' },
  '.cm-activeLineGutter': {
    backgroundColor: 'var(--accent-glow)',
    color: 'var(--text-2)',
  },
  '.cm-selectionBackground, .cm-content ::selection': {
    backgroundColor: 'var(--accent-glow)',
  },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground': {
    backgroundColor: 'var(--accent-glow)',
  },
  '.cm-selectionMatch': { backgroundColor: 'var(--bg-4)' },
  '.cm-panels': { backgroundColor: 'var(--bg-2)', color: 'var(--text-1)' },
  '.cm-panels.cm-panels-top': { borderBottom: '1px solid var(--border-c)' },
  '.cm-panels.cm-panels-bottom': { borderTop: '1px solid var(--border-c)' },
  '.cm-searchMatch': { backgroundColor: 'var(--amber)', color: 'var(--bg-0)' },
  '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: 'var(--accent)' },
  '.cm-tooltip': {
    backgroundColor: 'var(--bg-2)',
    border: '1px solid var(--border-c)',
    color: 'var(--text-1)',
  },
  '.cm-foldPlaceholder': {
    backgroundColor: 'var(--bg-4)',
    border: 'none',
    color: 'var(--text-2)',
  },
  '.cm-matchingBracket, &.cm-focused .cm-matchingBracket': {
    backgroundColor: 'var(--accent-glow)',
    outline: '1px solid var(--border-strong)',
  },
  '&.cm-focused': { outline: 'none' },
});

const darkChrome = EditorView.theme(
  {
    '&': { backgroundColor: 'var(--bg-1)', color: 'var(--text-1)' },
  },
  { dark: true },
);

/** Palette tuned for the dark editor background. */
const darkHighlight = HighlightStyle.define([
  { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: '#5c6370', fontStyle: 'italic' },
  { tag: [t.keyword, t.operatorKeyword, t.controlKeyword, t.definitionKeyword, t.moduleKeyword], color: '#c678dd' },
  { tag: [t.self, t.null, t.atom, t.modifier, t.unit], color: '#d19a66' },
  { tag: [t.string, t.docString, t.character, t.attributeValue, t.special(t.string)], color: '#98c379' },
  { tag: [t.number, t.integer, t.float, t.bool, t.attributeName, t.constant(t.variableName)], color: '#d19a66' },
  { tag: [t.regexp, t.escape, t.url, t.operator, t.derefOperator, t.separator], color: '#56b6c2' },
  { tag: [t.definition(t.variableName), t.function(t.variableName), t.function(t.propertyName)], color: '#61afef' },
  { tag: [t.typeName, t.className, t.namespace, t.macroName], color: '#e5c07b' },
  { tag: [t.propertyName, t.tagName, t.labelName], color: '#e06c75' },
  { tag: [t.variableName, t.name], color: '#c8cdd9' },
  { tag: [t.punctuation, t.bracket, t.brace, t.squareBracket, t.paren], color: '#8b91a3' },
  { tag: [t.meta, t.processingInstruction, t.documentMeta], color: '#5c6370' },
  { tag: [t.heading, t.strong], color: '#e5c07b', fontWeight: 'bold' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strikethrough, textDecoration: 'line-through' },
  { tag: [t.link, t.list, t.quote, t.contentSeparator], color: '#61afef' },
  { tag: [t.inserted, t.changed], color: '#98c379' },
  { tag: t.deleted, color: '#e06c75' },
  { tag: t.invalid, color: '#ef4444' },
]);

/** Palette tuned for the light editor background. */
const lightHighlight = HighlightStyle.define([
  { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: '#a0a1a7', fontStyle: 'italic' },
  { tag: [t.keyword, t.operatorKeyword, t.controlKeyword, t.definitionKeyword, t.moduleKeyword], color: '#a626a4' },
  { tag: [t.self, t.null, t.atom, t.modifier, t.unit], color: '#986801' },
  { tag: [t.string, t.docString, t.character, t.attributeValue, t.special(t.string)], color: '#50a14f' },
  { tag: [t.number, t.integer, t.float, t.bool, t.attributeName, t.constant(t.variableName)], color: '#986801' },
  { tag: [t.regexp, t.escape, t.url, t.operator, t.derefOperator, t.separator], color: '#0184bc' },
  { tag: [t.definition(t.variableName), t.function(t.variableName), t.function(t.propertyName)], color: '#4078f2' },
  { tag: [t.typeName, t.className, t.namespace, t.macroName], color: '#c18401' },
  { tag: [t.propertyName, t.tagName, t.labelName], color: '#e45649' },
  { tag: [t.variableName, t.name], color: '#383a42' },
  { tag: [t.punctuation, t.bracket, t.brace, t.squareBracket, t.paren], color: '#696c77' },
  { tag: [t.meta, t.processingInstruction, t.documentMeta], color: '#a0a1a7' },
  { tag: [t.heading, t.strong], color: '#c18401', fontWeight: 'bold' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strikethrough, textDecoration: 'line-through' },
  { tag: [t.link, t.list, t.quote, t.contentSeparator], color: '#4078f2' },
  { tag: [t.inserted, t.changed], color: '#50a14f' },
  { tag: t.deleted, color: '#e45649' },
  { tag: t.invalid, color: '#ca1243' },
]);

/** Full editor theme (chrome + syntax colours) for the given mode. */
export function editorTheme(isDark: boolean, options: { fontSize?: number } = {}): Extension {
  const fontSize = options.fontSize ?? 13;
  return [
    // The chrome theme carries the base font size, so a caller that changes it has to
    // go through the theme rather than a second, competing `EditorView.theme`.
    chrome,
    EditorView.theme({ '&': { fontSize: `${fontSize}px` } }),
    isDark ? darkChrome : [],
    syntaxHighlighting(isDark ? darkHighlight : lightHighlight),
  ];
}
