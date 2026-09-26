import type { Extension } from '@codemirror/state';
import { langForPath } from '@/lib/languageIds';

/**
 * CodeMirror language wiring for the Code panel.
 *
 * `langForPath` (lib/syntax.ts) is the single source of truth for
 * path -> language id and is shared with the read-only Shiki renderer, so
 * this module only maps those ids onto lazily-loaded CodeMirror extensions.
 * Dynamic `import()` keeps each grammar in its own chunk — a workspace that
 * only ever opens .ts files never downloads the YAML grammar.
 */

/** shiki lang id -> lazy CodeMirror language loader. */
const LOADERS: Record<string, () => Promise<Extension>> = {
  typescript: () =>
    import('@codemirror/lang-javascript').then((m) => m.javascript({ typescript: true, jsx: true })),
  javascript: () => import('@codemirror/lang-javascript').then((m) => m.javascript({ jsx: true })),
  json: () => import('@codemirror/lang-json').then((m) => m.json()),
  css: () => import('@codemirror/lang-css').then((m) => m.css()),
  html: () => import('@codemirror/lang-html').then((m) => m.html()),
  python: () => import('@codemirror/lang-python').then((m) => m.python()),
  markdown: () => import('@codemirror/lang-markdown').then((m) => m.markdown()),
  yaml: () => import('@codemirror/lang-yaml').then((m) => m.yaml()),
};

/**
 * Language id for a workspace path, or `null` when the path is unknown *or* the
 * grammar isn't bundled here (e.g. `.rs` / `.go` resolve in `langForPath` for
 * the read-only Shiki renderer but have no CodeMirror loader yet).
 */
export function languageIdForPath(path: string): string | null {
  const id = langForPath(path) ?? null;
  return id && LOADERS[id] ? id : null;
}

/** Human-readable language label for the status bar. */
export function languageLabelForPath(path: string): string {
  return languageIdForPath(path) ?? 'plain text';
}

const pending = new Map<string, Promise<Extension | null>>();

/** Resolve (and memoize) the CodeMirror language extension for a path. */
export function loadLanguage(path: string): Promise<Extension | null> {
  const id = languageIdForPath(path);
  const loader = id ? LOADERS[id] : undefined;
  if (!id || !loader) return Promise.resolve(null);

  const cached = pending.get(id);
  if (cached) return cached;

  const next = loader().catch(() => null);
  pending.set(id, next);
  return next;
}
