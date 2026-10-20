import { langForPath } from '@/lib/languageIds';
import type { CodeDiagnostic, DiffLine, JsonTreeNode, OutlineEntry } from './types';

/**
 * Pure derivations over a buffer's text: the problems the panel reports, the JSON
 * tools, the diff against the saved copy, the outline and the JSON tree.
 *
 * All of it is text in, data out — no editor, no fetch — which is what makes the
 * panel's most opinionated behaviour (what counts as a problem, what "changed"
 * means) testable without a browser.
 */

/** `… at position 65 (line 5 column 3)` — modern V8. */
const LINE_COLUMN_RE = /line (\d+) column (\d+)/;
/** `… in JSON at position 65` — older V8, and the only hint some messages carry. */
const POSITION_RE = /at position (\d+)/;

/** Where an offset falls in `content`, as 1-based line and column. */
function lineColumnAt(content: string, offset: number): { line: number; column: number } {
  const upto = content.slice(0, Math.max(0, Math.min(offset, content.length)));
  const lastBreak = upto.lastIndexOf('\n');
  const line = upto.split('\n').length;
  return { line, column: upto.length - lastBreak };
}

/** The position at the end of the content, for messages that carry none. */
function endOf(content: string): { line: number; column: number } {
  return lineColumnAt(content, content.length);
}

/** The parser's wording without the position clause, which the panel states itself. */
function cleanMessage(raw: string): string {
  return raw
    .replace(/\s*\(line \d+ column \d+\)/, '')
    .replace(/\s*in JSON at position \d+/, '')
    .replace(/\.$/, '')
    .trim();
}

/**
 * The JSON parse error in `content`, or `null` when it parses.
 *
 * Both shapes of V8's message are handled, because the newer one (line/column) and
 * the older one (a byte offset) are the difference between a problem that can be
 * jumped to and one that can only be described.
 */
export function jsonProblemAt(content: string): CodeDiagnostic | null {
  try {
    JSON.parse(content);
    return null;
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error);
    const lineColumn = LINE_COLUMN_RE.exec(raw);
    let position: { line: number; column: number };
    if (lineColumn) {
      position = { line: Number(lineColumn[1]), column: Number(lineColumn[2]) };
    } else {
      const offset = POSITION_RE.exec(raw);
      position = offset ? lineColumnAt(content, Number(offset[1])) : endOf(content);
    }
    return { ...position, message: cleanMessage(raw) };
  }
}

/**
 * A deterministic repair for the one JSON mistake a regex can fix: a trailing comma.
 *
 * Returns the repaired text only when the repair actually parses *and* differs from
 * the input, so the caller never offers an "Apply fix" that would do nothing. This is
 * what backs the Problems panel's fix button — a real edit the panel can make without
 * a model in the loop, rather than a prompt that might rewrite the file.
 */
export function repairJsonProblem(content: string): string | null {
  const repaired = content.replace(/,(\s*[}\]])/g, '$1');
  if (repaired === content) return null;
  try {
    JSON.parse(repaired);
    return repaired;
  } catch {
    return null;
  }
}

/** Pretty-printed JSON, or `null` when the buffer does not parse. */
export function formatJson(content: string): string | null {
  try {
    return `${JSON.stringify(JSON.parse(content), null, 2)}\n`;
  } catch {
    return null;
  }
}

/** Minified JSON, or `null` when the buffer does not parse. */
export function minifyJson(content: string): string | null {
  try {
    return JSON.stringify(JSON.parse(content));
  } catch {
    return null;
  }
}

/**
 * Lines beyond which the diff is refused.
 *
 * The diff is an LCS table, so cost grows with the product of the two line counts;
 * a 500 KB log would allocate hundreds of millions of cells and freeze the panel.
 * The cap is reported (`null`) rather than silently switching to a coarser diff,
 * because "these are all the changes" would then be a lie.
 */
export const MAX_DIFF_LINES = 1500;

/**
 * A line diff between the saved copy and the current text, or `null` when either
 * side is longer than {@link MAX_DIFF_LINES}.
 */
export function diffLines(before: string, after: string): DiffLine[] | null {
  const a = before.split('\n');
  const b = after.split('\n');
  if (a.length > MAX_DIFF_LINES || b.length > MAX_DIFF_LINES) return null;

  // lcs[i][j] = length of the longest common subsequence of a[i..] and b[j..]
  const lcs: Uint32Array[] = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    const row = lcs[i];
    const next = lcs[i + 1];
    if (!row || !next) continue;
    for (let j = b.length - 1; j >= 0; j -= 1) {
      row[j] = a[i] === b[j] ? (next[j + 1] ?? 0) + 1 : Math.max(next[j] ?? 0, row[j + 1] ?? 0);
    }
  }

  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      lines.push({ kind: 'same', text: a[i] ?? '' });
      i += 1;
      j += 1;
    } else if ((lcs[i + 1]?.[j] ?? 0) >= (lcs[i]?.[j + 1] ?? 0)) {
      lines.push({ kind: 'remove', text: a[i] ?? '' });
      i += 1;
    } else {
      lines.push({ kind: 'add', text: b[j] ?? '' });
      j += 1;
    }
  }
  while (i < a.length) lines.push({ kind: 'remove', text: a[i++] ?? '' });
  while (j < b.length) lines.push({ kind: 'add', text: b[j++] ?? '' });
  return lines;
}

/** The comment marker for a path's language, or `null` when it has none. */
export function commentPrefixFor(path: string): string | null {
  const language = langForPath(path);
  if (language === 'python' || language === 'yaml' || language === 'bash' || language === 'toml') return '#';
  if (language === 'json') return null;
  if (language === 'html' || language === 'markdown') return '<!--';
  return '//';
}

/**
 * `comment` as a header for `path`, ready to prepend, or `null` when the language
 * has no comment syntax (JSON) — the panel says so instead of corrupting the file.
 */
export function headerComment(path: string, comment: string): string | null {
  const prefix = commentPrefixFor(path);
  if (!prefix) return null;
  const body = comment
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => (prefix === '<!--' ? `<!-- ${line} -->` : `${prefix} ${line}`))
    .join('\n');
  return body ? `${body}\n\n` : null;
}

/** `{3}` / `[2]` for containers, the JSON of a scalar, `''` for nothing. */
function shapeOf(value: unknown): string {
  if (Array.isArray(value)) return `[${value.length}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).length}}`;
  if (value === undefined) return '';
  return JSON.stringify(value) ?? '';
}

/**
 * The outline of a buffer: what the file *declares*, in order.
 *
 * Derived per language from the text rather than from a parser, so it works on an
 * unsaved buffer with a syntax error in it — which is exactly when an outline is
 * most useful. A language with no rule here returns an empty list, and the panel
 * says there is nothing to outline rather than inventing entries.
 */
export function outlineFor(path: string, content: string): OutlineEntry[] {
  const language = langForPath(path);
  const lines = content.split('\n');
  const out: OutlineEntry[] = [];

  if (language === 'json') {
    let parsed: unknown;
    try {
      parsed = JSON.parse(content);
    } catch {
      return [];
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return [];
    const findLine = (key: string) => lines.findIndex((line) => line.trim().startsWith(`"${key}"`)) + 1;
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      const line = findLine(key);
      out.push({ label: key, detail: shapeOf(value), line: line || 1, depth: 0 });
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        for (const [childKey, child] of Object.entries(value as Record<string, unknown>)) {
          out.push({ label: childKey, detail: shapeOf(child), line: findLine(childKey) || line || 1, depth: 1 });
        }
      }
    }
    return out;
  }

  lines.forEach((line, index) => {
    const at = index + 1;
    if (language === 'markdown') {
      const heading = /^(#{1,6})\s+(.*)$/.exec(line);
      if (heading) {
        const level = heading[1]?.length ?? 1;
        out.push({ label: (heading[2] ?? '').trim(), detail: `H${level}`, line: at, depth: level - 1 });
      }
      return;
    }
    if (language === 'python') {
      const def = /^\s*(?:async\s+)?(def|class)\s+(\w+)/.exec(line);
      if (def) out.push({ label: def[2] ?? '', detail: def[1] ?? '', line: at, depth: 0 });
      return;
    }
    if (language === 'typescript' || language === 'javascript') {
      const decl =
        /^\s*(?:export\s+)?(?:async\s+)?(function|class|interface|type|const|let|var)\s+([A-Za-z_$][\w$]*)/.exec(line);
      if (decl) out.push({ label: decl[2] ?? '', detail: decl[1] ?? '', line: at, depth: 0 });
      return;
    }
    if (language === 'css') {
      const selector = /^([.#a-zA-Z][^{]*)\{\s*$/.exec(line);
      if (selector) out.push({ label: (selector[1] ?? '').trim(), detail: '', line: at, depth: 0 });
    }
  });

  return out;
}

/**
 * A parsed JSON value as a renderable tree, or `null` when the buffer does not parse.
 *
 * Node count is capped: a deeply nested run record would otherwise render thousands
 * of collapsed `<details>` elements, and the Tree tab is for reading the top of a
 * file. A container that hits the cap renders its hint with no children rather than
 * pretending it is empty.
 */
export const MAX_TREE_NODES = 500;

export function jsonTree(content: string): JsonTreeNode | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return null;
  }

  let budget = MAX_TREE_NODES;
  const build = (key: string, value: unknown): JsonTreeNode => {
    budget -= 1;
    const takeChildren = (entries: [string, unknown][]) => {
      const children: JsonTreeNode[] = [];
      for (const [childKey, child] of entries) {
        // Checked per child, so the budget actually bounds the *number of nodes*: a
        // single 100k-element array must not build 100k leaves just because its
        // container was reached first.
        if (budget <= 0) break;
        children.push(build(childKey, child));
      }
      return children;
    };

    if (Array.isArray(value)) {
      return {
        key,
        kind: 'array',
        preview: `[${value.length}]`,
        children: takeChildren(value.map((item, index) => [String(index), item])),
      };
    }
    if (value && typeof value === 'object') {
      const entries = Object.entries(value as Record<string, unknown>);
      return { key, kind: 'object', preview: `{${entries.length}}`, children: takeChildren(entries) };
    }
    return {
      key,
      kind: 'value',
      preview: value === undefined ? 'undefined' : (JSON.stringify(value) ?? ''),
      children: [],
    };
  };

  return build('root', parsed);
}
