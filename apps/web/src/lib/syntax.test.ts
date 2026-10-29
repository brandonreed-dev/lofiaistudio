import { beforeEach, describe, expect, it, vi } from 'vitest';
import { highlight } from './syntax';

/**
 * Shiki highlighting, cached.
 *
 * The Code panel re-renders on every keystroke-free interaction (a tab switch, a selection change)
 * and each render asks for the same block; the cache is what keeps that from re-highlighting a
 * 2 000-line file. The key has to include the language, or the same text in two languages would
 * come back highlighted as the first one.
 */
const codeToHtml = vi.hoisted(() => vi.fn());
vi.mock('shiki', () => ({ codeToHtml }));

beforeEach(() => {
  codeToHtml.mockReset();
  codeToHtml.mockResolvedValue('<pre class="shiki"><code>hi</code></pre>');
});

describe('highlight', () => {
  it('highlights through shiki with the dark theme', async () => {
    const html = await highlight('const a = 1;', 'typescript');

    expect(html).toBe('<pre class="shiki"><code>hi</code></pre>');
    expect(codeToHtml).toHaveBeenCalledWith('const a = 1;', { lang: 'typescript', theme: 'github-dark' });
  });

  it('serves a repeat request from the cache', async () => {
    // A fresh string per test: the cache lives for the module's lifetime, by design.
    await highlight('const cached = 1;', 'typescript');
    await highlight('const cached = 1;', 'typescript');

    expect(codeToHtml).toHaveBeenCalledTimes(1);
  });

  it('keys the cache on the language as well as the text', async () => {
    await highlight('a', 'typescript');
    await highlight('a', 'python');

    expect(codeToHtml).toHaveBeenCalledTimes(2);
  });

  it('does not cache a failure', async () => {
    codeToHtml.mockRejectedValueOnce(new Error('unknown language'));
    await expect(highlight('x', 'not-a-language')).rejects.toThrow('unknown language');

    codeToHtml.mockResolvedValue('<pre>ok</pre>');
    await expect(highlight('x', 'not-a-language')).resolves.toBe('<pre>ok</pre>');
    expect(codeToHtml).toHaveBeenCalledTimes(2);
  });
});
