import { JSDOM } from 'jsdom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { plainTextToHtml, sanitizeHtml } from './htmlSanitizer';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('htmlSanitizer', () => {
  it('strips executable email HTML while keeping safe links', () => {
    const dom = new JSDOM('', { url: 'https://localai.test/' });
    vi.stubGlobal('window', dom.window);
    vi.stubGlobal('DOMParser', dom.window.DOMParser);

    const html = sanitizeHtml(
      '<p onclick="bad()">Hi <script>alert(1)</script><a href="javascript:bad()">x</a><a href="https://example.com">ok</a></p>',
    );

    expect(html).toContain('<a>x</a>');
    expect(html).toContain('<a href="https://example.com" target="_blank" rel="noreferrer">ok</a>');
    expect(html).not.toContain('onclick');
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('<script');
  });

  it('escapes plain text before adding line breaks', () => {
    expect(plainTextToHtml('<hello>\nthere')).toBe('&lt;hello&gt;<br>there');
  });
});
