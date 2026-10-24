import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Skill } from '@lofiaistudio/shared';

/**
 * Tests for the HTTP skill executor.
 *
 * `resolveSkillFetchUrl` was the only part covered (19% overall): the merge, the endpoint
 * templating, the method/header rules and the body parsing had no test, and
 * `refactor/01-file-notes.md` recorded that gap. `safeFetch` is the seam — the SSRF guard
 * has its own suite — so nothing here opens a socket.
 */
const mocks = vi.hoisted(() => ({ safeFetch: vi.fn() }));

vi.mock('./services/ssrfGuard.js', () => ({ safeFetch: mocks.safeFetch }));

import { executeHttpSkillRequest, resolveSkillFetchUrl } from './httpSkillExecutor.js';

/** A response double carrying `body` as text. */
function response(body: string, status = 200) {
  return { status, text: async () => body };
}

/** A skill with sensible defaults. */
function skill(overrides: Partial<Skill> = {}): Skill {
  return {
    id: 'skill-1',
    name: 'Top posts',
    category: 'Social',
    description: '',
    enabled: true,
    executionType: 'http',
    endpoint: 'https://api.test/posts',
    ...overrides,
  } as Skill;
}

afterEach(() => {
  mocks.safeFetch.mockReset();
  vi.unstubAllEnvs();
});

describe('resolveSkillFetchUrl', () => {
  it('returns absolute URLs unchanged, and trims first', () => {
    expect(resolveSkillFetchUrl('https://example.com/foo')).toBe('https://example.com/foo');
    expect(resolveSkillFetchUrl('  http://example.com/foo  ')).toBe('http://example.com/foo');
    expect(resolveSkillFetchUrl('HTTPS://Example.com/Foo')).toBe('HTTPS://Example.com/Foo');
  });

  it('prefixes a leading slash with the self origin, honouring the env override', () => {
    process.env.LOFIAI_API_SELF_ORIGIN = 'http://127.0.0.1:4000/';

    expect(resolveSkillFetchUrl('/api/test')).toBe('http://127.0.0.1:4000/api/test');
  });

  it('falls back to the loopback origin for the configured port', () => {
    delete process.env.LOFIAI_API_SELF_ORIGIN;
    process.env.PORT = '5000';

    expect(resolveSkillFetchUrl('/api/x')).toBe('http://127.0.0.1:5000/api/x');
  });

  it('leaves anything else alone, since fetch will report it', () => {
    delete process.env.LOFIAI_API_SELF_ORIGIN;

    expect(resolveSkillFetchUrl('relative/path')).toBe('relative/path');
    expect(resolveSkillFetchUrl('ftp://example.com/x')).toBe('ftp://example.com/x');
  });
});

describe('executeHttpSkillRequest', () => {
  it('merges the defaults, the panel input and the workflow input into the body', async () => {
    // Later sources win: a workflow's input overrides the skill's own default.
    mocks.safeFetch.mockResolvedValue(response('{}'));

    await executeHttpSkillRequest(
      skill({ runInputDefaults: { limit: 5, subreddit: 'default' } }),
      { limit: 10 },
      { subreddit: 'programming' },
    );

    const [url, init] = mocks.safeFetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.test/posts');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ limit: 10, subreddit: 'programming' });
  });

  it('refuses a skill with no endpoint', async () => {
    await expect(executeHttpSkillRequest(skill({ endpoint: undefined }), {}, {})).rejects.toThrow(
      'Skill has no endpoint',
    );
    await expect(executeHttpSkillRequest(skill({ endpoint: '   ' }), {}, {})).rejects.toThrow('Skill has no endpoint');
    expect(mocks.safeFetch).not.toHaveBeenCalled();
  });

  it('expands a templated endpoint from the merged inputs', async () => {
    mocks.safeFetch.mockResolvedValue(response('{}'));

    await executeHttpSkillRequest(skill({ endpoint: 'https://api.test/r/{subreddit}/top' }), { subreddit: 'rust' }, {});

    expect(mocks.safeFetch.mock.calls[0]?.[0]).toBe('https://api.test/r/rust/top');
  });

  it('refuses a template it cannot fill rather than fetching a half-built URL', async () => {
    await expect(
      executeHttpSkillRequest(skill({ endpoint: 'https://api.test/r/{subreddit}/top' }), {}, {}),
    ).rejects.toThrow(/subreddit/);
    expect(mocks.safeFetch).not.toHaveBeenCalled();
  });

  it('resolves a relative endpoint against the self origin', async () => {
    vi.stubEnv('LOFIAI_API_SELF_ORIGIN', 'http://self.test');
    mocks.safeFetch.mockResolvedValue(response('{}'));

    await executeHttpSkillRequest(skill({ endpoint: '/api/workflows/wf-1/run' }), {}, {});

    expect(mocks.safeFetch.mock.calls[0]?.[0]).toBe('http://self.test/api/workflows/wf-1/run');
  });

  it('sends no body and no content type for a GET', async () => {
    mocks.safeFetch.mockResolvedValue(response('{}'));

    await executeHttpSkillRequest(skill({ method: 'GET' }), { q: 'x' }, {});

    const init = mocks.safeFetch.mock.calls[0]?.[1] as RequestInit;
    expect(init.method).toBe('GET');
    expect(init.body).toBeUndefined();
    expect(init.headers).not.toHaveProperty('Content-Type');
  });

  it('sends a reddit request with a real User-Agent', async () => {
    // Reddit refuses the default Node agent, which is why the special case exists.
    mocks.safeFetch.mockResolvedValue(response('{}'));

    await executeHttpSkillRequest(skill({ endpoint: 'https://www.reddit.com/r/x.json' }), {}, {});

    const init = mocks.safeFetch.mock.calls[0]?.[1] as RequestInit;
    expect((init.headers as Record<string, string>)['User-Agent']).toContain('LoFiAIStudio');
  });

  it('parses a JSON body and passes other bodies through as text', async () => {
    mocks.safeFetch.mockResolvedValueOnce(response('{"ok":true}', 201));
    expect(await executeHttpSkillRequest(skill(), {}, {})).toEqual({ status: 201, result: { ok: true } });

    mocks.safeFetch.mockResolvedValueOnce(response('<html>not json</html>', 502));
    expect(await executeHttpSkillRequest(skill(), {}, {})).toEqual({
      status: 502,
      result: '<html>not json</html>',
    });
  });
});
