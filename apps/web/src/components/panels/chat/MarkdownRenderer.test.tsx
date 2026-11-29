import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { MarkdownRenderer } from './MarkdownRenderer';
import { axeViolations, describeViolations } from '@/test/axe';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { clearStudioOrigin, setStudioOrigin } from '@/lib/studioOrigin';

function renderHtml(content: string, streaming = false): string {
  const { container } = render(<MarkdownRenderer content={content} streaming={streaming} />);
  return container.innerHTML;
}

describe('MarkdownRenderer', () => {
  it('escapes raw HTML instead of injecting it (XSS)', () => {
    const { container } = render(<MarkdownRenderer content='<img src=x onerror="alert(1)">' />);
    // No element is created from the raw HTML…
    expect(container.querySelector('img')).toBeNull();
    // …and the literal markup surfaces as text instead.
    expect(container.textContent).toContain('<img src=x onerror="alert(1)">');
  });

  it('escapes script tags in model output', () => {
    const html = renderHtml('<script>alert(1)</script>');
    expect(html).not.toContain('<script');
    expect(html).toContain('&lt;script&gt;');
  });

  it('renders fenced code blocks with a language label', () => {
    const html = renderHtml('```ts\nconst x: number = 1\n```');
    expect(html).toContain('<pre');
    expect(html).toContain('<code');
    expect(html).toContain('const x: number = 1');
  });

  it('renders inline code, bold and headings', () => {
    const html = renderHtml('# Title\n\nUse **bold** and `code` here.');
    expect(html).toContain('<h1');
    expect(html).toContain('<strong>bold</strong>');
    expect(html).toContain('<code');
  });

  it('escapes quotes injected through link URLs', () => {
    const html = renderHtml('[click](https://evil.example/x" onmouseover="alert(1))');
    // The href attribute value must not contain a raw double quote, which
    // would break out of the attribute and allow attribute injection.
    expect(html).not.toContain('onmouseover="');
    expect(html).toContain('&quot;');
  });

  it('drops links with a non-http scheme (javascript:/data:/vbscript:)', () => {
    // A scheme that can execute script must not reach the href attribute.
    const html = renderHtml('[click me](javascript:alert(1)) and [x](data:text/html,<script>alert(1)</script>)');
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('data:');
    // The label survives; the link itself is gone.
    expect(html).toContain('click me');
    expect(html).not.toContain('<a ');
  });

  it('keeps http, https, mailto and relative links', () => {
    const html = renderHtml('[a](https://example.com) [b](http://e.com) [c](mailto:x@y.z) [d](/local) [e](#top)');
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain('href="http://e.com"');
    expect(html).toContain('href="mailto:x@y.z"');
    expect(html).toContain('href="/local"');
    expect(html).toContain('href="#top"');
  });

  it('resolves a Studio file link against the configured origin', () => {
    installMemoryStorage();
    setStudioOrigin('http://192.168.1.20:3001');
    try {
      const { container } = render(<MarkdownRenderer content="[Open the clip](/api/files/clip.mp4)" />);

      expect(container.querySelector('a')?.getAttribute('href')).toBe('http://192.168.1.20:3001/api/files/clip.mp4');
    } finally {
      clearStudioOrigin();
    }
  });

  it('renders nothing (null) for empty content when not streaming', () => {
    const { container } = render(<MarkdownRenderer content="" />);
    expect(container.innerHTML).toBe('');
  });

  it('has no accessibility violations', async () => {
    render(
      <MarkdownRenderer
        content={'# Heading\n\nSome **bold** text and a [link](https://example.com).\n\n- one\n- two\n\n`code`'}
      />,
    );

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
