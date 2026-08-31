import { codeToHtml } from 'shiki';

const cache = new Map<string, string>();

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

/** Map a workspace file path to a Shiki language id. */
export function langForPath(path: string): string | undefined {
  const dot = path.lastIndexOf('.');
  if (dot < 0) return undefined;
  const ext = path.slice(dot + 1).toLowerCase();
  if (ext === '') return undefined;
  return LANG_BY_EXT[ext];
}

/** Highlight `code` with shiki (cached by lang+content). Returns the raw HTML string. */
export async function highlight(code: string, lang: string): Promise<string> {
  const key = `${lang}\0${code}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const html = await codeToHtml(code, { lang, theme: 'github-dark' });
  const result = typeof html === 'string' ? html : String(html);
  cache.set(key, result);
  return result;
}
