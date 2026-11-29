import { useMemo } from 'react';
import { getStudioOrigin } from '@/lib/studioOrigin';
import { studioMediaUrl } from '@/lib/studioUrl';

interface MarkdownRendererProps {
  content: string;
  streaming?: boolean;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Escape a value used inside a double-quoted HTML attribute (link hrefs). */
function escapeAttr(value: string): string {
  return value.replace(/"/g, '&quot;');
}

/**
 * Allow only link schemes that cannot execute script in an `href`.
 *
 * The markdown link handler emits an `<a href>` into `dangerouslySetInnerHTML`, so the
 * scheme must be allowlisted: `javascript:`, `data:` and friends would otherwise run in
 * the page's origin. Relative URLs and in-page anchors are safe, as are http/https/mailto.
 */
function safeLinkUrl(url: string): string | null {
  const trimmed = url.trim();
  if (/^[#/.]/.test(trimmed)) return trimmed;
  if (/^(https?|mailto):/i.test(trimmed)) return trimmed;
  return null;
}

/** Matches one markdown list line, capturing its bullet/number marker and text. */
const LIST_LINE_RE = /^([-*]|\d+\.) (.+)$/;

/**
 * Wraps a run of consecutive markdown list lines in a real `<ul>`/`<ol>`.
 *
 * Emitting `<li>` elements on their own is invalid HTML, and a screen reader does
 * not announce them as a list or report how many items there are — so the items
 * have to be grouped rather than replaced one line at a time. The block's trailing
 * newline is preserved so whatever follows still gets its line break.
 */
function wrapList(block: string, tag: 'ul' | 'ol'): string {
  const items = block
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => `<li style="margin-left:16px;">${line.replace(LIST_LINE_RE, '$2')}</li>`)
    .join('');
  const style = `margin:8px 0;padding-left:16px;list-style:${tag === 'ul' ? 'disc' : 'decimal'};`;
  return block.endsWith('\n')
    ? `<${tag} style="${style}">${items}</${tag}>\n`
    : `<${tag} style="${style}">${items}</${tag}>`;
}

export function MarkdownRenderer({ content, streaming = false }: MarkdownRendererProps) {
  const html = useMemo(() => {
    if (!content && !streaming) return '';
    const origin = getStudioOrigin();
    const text = escapeHtml(content);
    let html = text;
    html = html.replace(/```(\w+)?\n?([\s\S]*?)```/g, (_, lang, code) => {
      const langLabel = lang ? `<div style="font-size:10px;color:var(--text-3);margin-bottom:4px;">${lang}</div>` : '';
      return `${langLabel}<pre style="background:var(--bg-2);border:1px solid var(--border-c);border-radius:6px;padding:10px;overflow-x:auto;font-family:monospace;font-size:12px;line-height:1.5;margin:8px 0;"><code>${code.replace(/\n$/, '')}</code></pre>`;
    });
    html = html.replace(
      /`([^`]+)`/g,
      '<code style="background:var(--bg-2);border:1px solid var(--border-c);border-radius:4px;padding:1px 4px;font-family:monospace;font-size:0.9em;">$1</code>',
    );
    html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    html = html.replace(/~~([^~]+)~~/g, '<del>$1</del>');
    html = html.replace(/^### (.+)$/gm, '<h3 style="font-size:14px;font-weight:700;margin:12px 0 6px;">$1</h3>');
    html = html.replace(/^## (.+)$/gm, '<h2 style="font-size:16px;font-weight:700;margin:14px 0 6px;">$1</h2>');
    html = html.replace(/^# (.+)$/gm, '<h1 style="font-size:18px;font-weight:700;margin:16px 0 6px;">$1</h1>');
    // Consecutive items are grouped into one list: a bare <li> is invalid HTML and
    // is not announced as a list. See `wrapList`.
    html = html.replace(/(?:^[-*] .+$(?:\n|$))+/gm, (block) => wrapList(block, 'ul'));
    html = html.replace(/(?:^\d+\. .+$(?:\n|$))+/gm, (block) => wrapList(block, 'ol'));
    html = html.replace(
      /^> (.+)$/gm,
      '<blockquote style="border-left:3px solid var(--accent);padding-left:10px;color:var(--text-2);margin:8px 0;">$1</blockquote>',
    );
    // Images are rendered by `ChatMediaGallery` as real elements, so the raw `![]()` syntax must
    // not survive as a stray `!` followed by a link.
    html = html.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (match, _alt: string, url: string) =>
      safeLinkUrl(url) ? '' : match,
    );
    html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_match, label: string, url: string) => {
      const safe = safeLinkUrl(url);
      if (!safe) return label;
      const href = studioMediaUrl(origin, safe);
      return `<a href="${escapeAttr(href)}" target="_blank" rel="noreferrer" style="color:var(--accent);text-decoration:underline;">${label}</a>`;
    });
    html = html.replace(/\n/g, '<br/>');
    return html;
  }, [content, streaming]);
  if (!html) return null;
  return (
    <div
      className="whitespace-pre-wrap break-words text-[13.5px] leading-[1.6]"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
