import { codeToHtml } from 'shiki';

// The path -> language table lives in `lib/languageIds.ts` so the Code panel's
// CodeMirror loader can share it without pulling shiki into its bundle.
export { langForPath } from '@/lib/languageIds';

const cache = new Map<string, string>();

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
