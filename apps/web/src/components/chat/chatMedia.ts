export type ChatMediaKind = 'image' | 'video' | 'audio' | 'model3d';

export interface ChatMediaItem {
  kind: ChatMediaKind;
  url: string;
  alt: string;
}

const IMAGE_RE = /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
const LINK_RE = /\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;

/** Only URLs that cannot execute script in an `src`/`href`. */
function safeMediaUrl(url: string): boolean {
  const trimmed = url.trim();
  if (/^[#/.]/.test(trimmed)) return true;
  return /^(https?|blob):/i.test(trimmed);
}

function kindForUrl(url: string): ChatMediaKind | null {
  const path = url.split(/[?#]/)[0]?.toLowerCase() ?? '';
  if (/\.(png|jpe?g|gif|webp|avif|svg)$/.test(path)) return 'image';
  if (/\.(mp4|webm|mov)$/.test(path)) return 'video';
  if (/\.(mp3|wav|ogg|m4a|flac)$/.test(path)) return 'audio';
  if (/\.(glb|gltf)$/.test(path)) return 'model3d';
  return null;
}

/**
 * Pull displayable media out of a reply.
 *
 * Models answer with markdown, so the only trustworthy media URLs are the ones in image syntax
 * or links. Bare text is never treated as a URL: a sentence ending in `.png` should not become a
 * broken image. Only http(s), blob and relative URLs are accepted, matching the renderer's link
 * allow-list.
 */
export function extractChatMedia(content: string): ChatMediaItem[] {
  const items: ChatMediaItem[] = [];
  const seen = new Set<string>();

  const add = (kind: ChatMediaKind, url: string, alt: string) => {
    if (!safeMediaUrl(url) || seen.has(url)) return;
    seen.add(url);
    items.push({ kind, url, alt });
  };

  for (const match of content.matchAll(IMAGE_RE)) {
    const alt = match[1] ?? '';
    const url = match[2] ?? '';
    if (kindForUrl(url) === 'image') add('image', url, alt || 'Referenced image');
  }

  for (const match of content.matchAll(LINK_RE)) {
    const label = match[1] ?? '';
    const url = match[2] ?? '';
    const kind = kindForUrl(url);
    if (kind) add(kind, url, label || kind);
  }

  return items;
}
