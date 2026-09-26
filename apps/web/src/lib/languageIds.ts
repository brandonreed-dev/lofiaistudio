/**
 * Workspace file extension -> language id.
 *
 * Kept dependency-free (no `shiki`, no CodeMirror) so the read-only Shiki
 * renderer (`lib/syntax.ts`) and the Code panel's CodeMirror loader
 * (`lib/editor/languages.ts`) share one table without dragging either
 * highlighter into the other's bundle.
 */

const LANG_BY_EXT: Record<string, string> = {
  ts: 'typescript',
  tsx: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  json: 'json',
  css: 'css',
  html: 'html',
  py: 'python',
  rs: 'rust',
  go: 'go',
  md: 'markdown',
  yml: 'yaml',
  yaml: 'yaml',
  toml: 'toml',
  bash: 'bash',
  sh: 'bash',
};

/** Map a workspace file path to a language id. */
export function langForPath(path: string): string | undefined {
  const dot = path.lastIndexOf('.');
  if (dot < 0) return undefined;
  const ext = path.slice(dot + 1).toLowerCase();
  if (ext === '') return undefined;
  return LANG_BY_EXT[ext];
}
