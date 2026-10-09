const ALLOWED_TAGS = new Set([
  'a',
  'b',
  'blockquote',
  'br',
  'code',
  'div',
  'em',
  'i',
  'li',
  'ol',
  'p',
  'pre',
  'span',
  'strong',
  'table',
  'tbody',
  'td',
  'th',
  'thead',
  'tr',
  'u',
  'ul',
]);

const ALLOWED_ATTRS = new Set(['href', 'title']);

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function plainTextToHtml(value: string): string {
  return escapeHtml(value).replace(/\n/g, '<br>');
}

export function sanitizeHtml(value: string): string {
  if (typeof window === 'undefined') return escapeHtml(value);

  const doc = new DOMParser().parseFromString(value, 'text/html');

  // Allow only common email-reading markup; upgrade to a full sanitizer if inline
  // media/CSS ever needs to survive.
  for (const element of Array.from(doc.body.querySelectorAll('*'))) {
    const tagName = element.tagName.toLowerCase();
    if (!ALLOWED_TAGS.has(tagName)) {
      element.replaceWith(...Array.from(element.childNodes));
      continue;
    }

    for (const attr of Array.from(element.attributes)) {
      const name = attr.name.toLowerCase();
      if (!ALLOWED_ATTRS.has(name)) {
        element.removeAttribute(attr.name);
        continue;
      }

      if (name === 'href') {
        try {
          const url = new URL(attr.value, window.location.href);
          if (!['http:', 'https:', 'mailto:'].includes(url.protocol)) {
            element.removeAttribute(attr.name);
          }
        } catch {
          element.removeAttribute(attr.name);
        }
      }
    }

    if (tagName === 'a' && element.hasAttribute('href')) {
      element.setAttribute('target', '_blank');
      element.setAttribute('rel', 'noreferrer');
    }
  }

  return doc.body.innerHTML;
}
