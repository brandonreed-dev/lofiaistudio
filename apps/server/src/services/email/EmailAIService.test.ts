import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InboxMessage } from '@lofiaistudio/shared';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { emitJobEvent } from '../jobs/jobEvents.js';

/**
 * The job-event seam is mocked so the classification tests can assert what it announces without
 * standing up a dispatcher. `emitJobEvent` is designed to be a no-op before boot, so a real one
 * would silently accept anything and prove nothing.
 */
vi.mock('../jobs/jobEvents.js', () => ({ emitJobEvent: vi.fn(async () => []) }));

/**
 * Tests for the Inbox AI service.
 *
 * It was at 14.8% — 98 uncovered statements. The route tests drive it through the HTTP
 * surface with the whole service stubbed, so nothing pinned what it does on its own: the
 * prompt it builds, the JSON it has to parse back out of a model reply (fences included),
 * the cache it writes onto the message row, the writing-style upsert, and the **graceful
 * fallbacks** every method has for "no adapter" and "the model answered nonsense".
 *
 * The registry is the seam (`setAdapterRegistry`), so no test here touches a runtime.
 */
let EmailAIService: typeof import('./EmailAIService.js').EmailAIService;
let sanitizeTextParams: typeof import('./EmailAIService.js').sanitizeTextParams;
let emailAIOptionsFromBody: typeof import('./EmailAIService.js').emailAIOptionsFromBody;
let repos: typeof import('../repositories/index.js');
let root: string;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'lofi-email-ai-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  ({ EmailAIService, sanitizeTextParams, emailAIOptionsFromBody } = await import('./EmailAIService.js'));
  repos = await import('../repositories/index.js');
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

beforeEach(() => {
  repos.inboxMessageRepository.replace([]);
  repos.emailTagRepository.replace([]);
  repos.usageEventRepository.replace([]);
  vi.mocked(emitJobEvent).mockClear();
});

/** A text adapter whose `complete` answers `reply`. */
function adapter(reply: string | (() => string) = '{}') {
  return {
    type: 'ollama',
    isConnected: () => true,
    complete: vi.fn(async () => (typeof reply === 'function' ? reply() : reply)),
  };
}

/** A registry stub in the shape `AdapterRegistry.findModel` exposes. */
function registry(entry: unknown, model: Record<string, unknown> = {}) {
  return {
    findModel: async () =>
      entry ? { adapter: entry, model: { id: 'm1', modality: 'text', runtime: 'ollama', ...model } } : undefined,
  };
}

function serviceWith(entry: unknown, defaultModelId?: string, model: Record<string, unknown> = {}) {
  const service = new EmailAIService();
  service.setAdapterRegistry(registry(entry, model) as never, defaultModelId);
  return service;
}

/** A stored inbox message. */
function message(overrides: Record<string, unknown> = {}): InboxMessage {
  return {
    id: 'msg-1',
    accountId: 'acc-1',
    folder: 'inbox',
    from: 'someone@test',
    to: 'me@test',
    subject: 'Lunch?',
    body: 'Are you free on Friday?',
    read: false,
    starred: false,
    receivedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  } as unknown as InboxMessage;
}

/** A message row as the repository stores it. */
function seedMessage(overrides: Record<string, unknown> = {}) {
  repos.inboxMessageRepository.add(message(overrides) as never);
}

describe('sanitizeTextParams', () => {
  it('keeps only finite numbers from the sampling keys', () => {
    // These values go straight to an adapter and the body comes from a client, so a string,
    // a NaN or an unknown key must never get through.
    expect(
      sanitizeTextParams({
        temperature: 0.4,
        maxTokens: 512,
        seed: 0,
        topP: 'high',
        topK: Number.NaN,
        nonsense: 7,
        nested: { temperature: 9 },
      }),
    ).toEqual({ temperature: 0.4, maxTokens: 512, seed: 0 });
  });

  it('answers an empty object for anything that is not an object', () => {
    expect(sanitizeTextParams(undefined)).toEqual({});
    expect(sanitizeTextParams(null)).toEqual({});
    expect(sanitizeTextParams('temperature=1')).toEqual({});
  });
});

describe('emailAIOptionsFromBody', () => {
  it('takes a non-empty model id and the sanitized params', () => {
    expect(emailAIOptionsFromBody({ modelId: 'qwen3:4b', params: { temperature: 0.5, junk: 1 } })).toEqual({
      modelId: 'qwen3:4b',
      params: { temperature: 0.5 },
    });
  });

  it('leaves the model id out entirely when it is missing or empty', () => {
    // `defined()` rather than `{ modelId: undefined }`: an absent key is what keeps the
    // service on its own default.
    expect('modelId' in emailAIOptionsFromBody({ modelId: '' })).toBe(false);
    expect('modelId' in emailAIOptionsFromBody({})).toBe(false);
    expect('modelId' in emailAIOptionsFromBody(undefined)).toBe(false);
  });
});

describe('model resolution', () => {
  it('uses the caller’s model, then the service default, and reports no adapter without one', async () => {
    const complete = adapter('{"bullets":[]}');
    const service = serviceWith(complete, 'default-model');
    seedMessage();

    await service.summarizeMessage(message(), { modelId: 'chosen-model' });
    expect(complete.complete.mock.calls[0]?.[0]).toBe('m1');

    const withoutRegistry = new EmailAIService();
    // No registry at all: every feature answers its fallback rather than throwing.
    expect(await withoutRegistry.summarizeMessage(message())).toMatchObject({ bullets: [] });
  });

  it('refuses a model that is not a text model', async () => {
    const service = serviceWith(adapter(), undefined, { modality: 'image' });

    expect(await service.classifyMessage(message())).toEqual({ spam: false, spamScore: 0, urgency: 'low', tags: [] });
  });

  it('refuses a disconnected adapter', async () => {
    const offline = { type: 'ollama', isConnected: () => false, complete: vi.fn() };
    const service = serviceWith(offline);

    expect(await service.translateMessage(message(), 'French')).toBe('Are you free on Friday?');
    expect(offline.complete).not.toHaveBeenCalled();
  });

  it('survives a registry that throws', async () => {
    const service = new EmailAIService();
    service.setAdapterRegistry({
      findModel: async () => {
        throw new Error('registry exploded');
      },
    } as never);

    expect(await service.generateSmartReplies(message())).toEqual([]);
  });
});

describe('summarizeMessage', () => {
  it('asks for the header fields and parses the JSON reply', async () => {
    const complete = adapter('```json\n{"bullets":["a","b"],"actionItems":["reply"],"deadlines":["Friday"]}\n```');
    seedMessage();

    const summary = await serviceWith(complete).summarizeMessage(message());

    expect(summary).toMatchObject({
      messageId: 'msg-1',
      bullets: ['a', 'b'],
      actionItems: ['reply'],
      deadlines: ['Friday'],
    });
    // The fences are stripped before parsing, which is what makes a chatty model usable.
    const prompt = String(complete.complete.mock.calls[0]?.[1]);
    expect(prompt).toContain('From: someone@test');
    expect(prompt).toContain('To: me@test');
    expect(prompt).toContain('Subject: Lunch?');
    expect(prompt).toContain('Body: Are you free on Friday?');
  });

  it('prefers the HTML body and caches the result on the message row', async () => {
    const complete = adapter('{"bullets":["x"],"actionItems":[],"deadlines":[]}');
    seedMessage({ bodyHtml: '<p>Rich</p>' });

    await serviceWith(complete).summarizeMessage(message({ bodyHtml: '<p>Rich</p>' }));

    expect(String(complete.complete.mock.calls[0]?.[1])).toContain('Body: <p>Rich</p>');
    expect(repos.inboxMessageRepository.list()[0]?.aiSummary).toContain('"bullets":["x"]');
  });

  it('answers an empty summary when the reply is not JSON', async () => {
    // A model that ignores the format must not take the request down.
    seedMessage();

    const summary = await serviceWith(adapter('I cannot help with that.')).summarizeMessage(message());

    expect(summary).toMatchObject({ bullets: [], actionItems: [], deadlines: [] });
    expect(repos.inboxMessageRepository.list()[0]?.aiSummary).toBeUndefined();
  });

  it('reports the tokens the runtime reported', async () => {
    // Every Inbox AI feature is measured with its own operation name, so it lands in the
    // Dashboard's usage metrics.
    const complete = adapter();
    complete.complete.mockImplementation(async (...args: unknown[]) => {
      (args[4] as ((usage: unknown) => void) | undefined)?.({ prompt: 12, completion: 4, total: 16 });
      return '{"bullets":[]}';
    });
    seedMessage();

    await serviceWith(complete).summarizeMessage(message());

    expect(repos.usageEventRepository.list().at(-1)).toMatchObject({
      modality: 'text',
      operation: 'summarize',
      source: 'inbox',
      modelId: 'm1',
      tokens: { prompt: 12, completion: 4, total: 16 },
    });
  });
});

describe('generateSmartReplies', () => {
  it('parses the array, ids each option and defaults a missing tone', async () => {
    const complete = adapter('[{"text":"Yes","tone":"casual"},{"text":"No"},{"text":"Maybe","tone":"friendly"}]');

    const replies = await serviceWith(complete).generateSmartReplies(message());

    expect(replies).toHaveLength(3);
    expect(replies[0]).toMatchObject({ text: 'Yes', tone: 'casual' });
    expect(replies[1]).toMatchObject({ text: 'No', tone: 'professional' });
    expect(new Set(replies.map((reply) => reply.id)).size).toBe(3);
  });

  it('uses the writing style it was handed, and a neutral tone without one', async () => {
    const complete = adapter('[]');

    await serviceWith(complete).generateSmartReplies(message(), {
      accountId: 'acc-1',
      vocabulary: [],
      tone: 'casual',
      commonPhrases: ['hey', 'cheers', 'ta', 'yo', 'hi', 'sixth'],
      avgSentenceLength: 12,
      extractedAt: '2026-01-01T00:00:00.000Z',
    });
    const withStyle = String(complete.complete.mock.calls[0]?.[1]);
    // Only the first five phrases are offered, and the prompt says how the user writes.
    expect(withStyle).toContain('writes in a casual tone');
    expect(withStyle).toContain('hey, cheers, ta, yo, hi.');
    expect(withStyle).not.toContain('sixth');

    await serviceWith(complete).generateSmartReplies(message());
    expect(String(complete.complete.mock.calls[1]?.[1])).toContain('Use a professional but concise tone.');
  });

  it('answers no suggestions when the reply is not an array', async () => {
    expect(await serviceWith(adapter('sure, here you go')).generateSmartReplies(message())).toEqual([]);
  });
});

describe('classifyMessage', () => {
  it('caches the classification onto the message row', async () => {
    const complete = adapter('{"spam":false,"spamScore":3,"urgency":"high","tags":["action","deadline"]}');
    seedMessage();

    const result = await serviceWith(complete).classifyMessage(message());

    expect(result).toMatchObject({ spam: false, spamScore: 3, urgency: 'high', tags: ['action', 'deadline'] });
    expect(repos.inboxMessageRepository.list()[0]).toMatchObject({
      aiTags: ['action', 'deadline'],
      aiUrgency: 'high',
      spamScore: 3,
    });
  });

  it('answers the low-urgency default when the reply is unusable', async () => {
    seedMessage();

    expect(await serviceWith(adapter('nope')).classifyMessage(message())).toEqual({
      spam: false,
      spamScore: 0,
      urgency: 'low',
      tags: [],
    });
  });

  it('announces a message that wants an answer', async () => {
    seedMessage();
    const complete = adapter('{"spam":false,"spamScore":2,"urgency":"high","tags":["action"]}');

    await serviceWith(complete).classifyMessage(message());

    // The event carries what a downstream job needs to act on: which message, which mailbox, and
    // the classification that made it worth announcing.
    expect(emitJobEvent).toHaveBeenCalledWith({
      type: 'email.needs_reply',
      payload: {
        messageId: 'msg-1',
        accountId: 'acc-1',
        subject: 'Lunch?',
        from: 'someone@test',
        urgency: 'high',
        tags: ['action'],
      },
    });
  });

  it('announces a high-urgency reply that named no tags, with an empty list', async () => {
    seedMessage();

    // Urgency alone is enough, and the payload must not carry `undefined` for a field the job reads.
    await serviceWith(adapter('{"spam":false,"spamScore":1,"urgency":"high"}')).classifyMessage(message());

    expect(emitJobEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'email.needs_reply',
        payload: expect.objectContaining({ urgency: 'high', tags: [] }),
      }),
    );
  });

  it('survives a reply with no tags, and announces nothing', async () => {
    seedMessage();

    // A model reply is untrusted JSON: `tags` missing must mean "no tags", not a crash on the way
    // to deciding whether to announce the message.
    expect(
      await serviceWith(adapter('{"spam":false,"spamScore":0,"urgency":"low"}')).classifyMessage(message()),
    ).toMatchObject({ urgency: 'low' });
    expect(emitJobEvent).not.toHaveBeenCalled();
  });

  it('stays quiet for a bill, and for an unremarkable message', async () => {
    seedMessage();

    // A receipt is "handle me", not "answer me" — the same precedence the Priority tab uses.
    await serviceWith(adapter('{"spam":false,"spamScore":2,"urgency":"low","tags":["receipt"]}')).classifyMessage(
      message(),
    );
    expect(emitJobEvent).not.toHaveBeenCalled();

    await serviceWith(adapter('{"spam":false,"spamScore":0,"urgency":"low","tags":[]}')).classifyMessage(message());
    expect(emitJobEvent).not.toHaveBeenCalled();
  });
});

describe('extractWritingStyle', () => {
  const sent = [message({ id: 's1', body: 'Cheers, talk soon.' }), message({ id: 's2', body: 'Hi there.' })];

  it('parses the style and stores it against the account', async () => {
    const complete = adapter(
      '{"vocabulary":["cheers"],"tone":"casual","commonPhrases":["talk soon"],"avgSentenceLength":9}',
    );

    const style = await serviceWith(complete).extractWritingStyle('acc-1', sent);

    expect(style).toMatchObject({ accountId: 'acc-1', tone: 'casual', avgSentenceLength: 9 });
    expect(repos.emailTagRepository.list()[0]).toMatchObject({ accountId: 'acc-1', type: 'writingStyle' });
  });

  it('replaces the stored style rather than adding a second row', async () => {
    repos.emailTagRepository.replace([{ accountId: 'acc-1', type: 'writingStyle', tone: 'formal' }] as never);
    const complete = adapter('{"vocabulary":[],"tone":"neutral","commonPhrases":[],"avgSentenceLength":15}');

    await serviceWith(complete).extractWritingStyle('acc-1', sent);

    const rows = repos.emailTagRepository.list();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.tone).toBe('neutral');
  });

  it('fills in the defaults for a partial reply, and for no messages at all', async () => {
    const complete = adapter('{"tone":"formal"}');

    expect(await serviceWith(complete).extractWritingStyle('acc-1', sent)).toMatchObject({
      tone: 'formal',
      vocabulary: [],
      commonPhrases: [],
      avgSentenceLength: 15,
    });
    // Nothing to read: the default style, and no model call.
    const calls = complete.complete.mock.calls.length;
    expect(await serviceWith(complete).extractWritingStyle('acc-1', [])).toMatchObject({ tone: 'neutral' });
    expect(complete.complete.mock.calls).toHaveLength(calls);
  });

  it('answers the default style when the reply is unusable', async () => {
    expect(await serviceWith(adapter('not json')).extractWritingStyle('acc-1', sent)).toMatchObject({
      accountId: 'acc-1',
      tone: 'neutral',
      vocabulary: [],
    });
  });
});

describe('translateMessage', () => {
  it('returns the translation', async () => {
    const complete = adapter('Bonjour, êtes-vous libre vendredi ?');

    expect(await serviceWith(complete).translateMessage(message(), 'French')).toBe(
      'Bonjour, êtes-vous libre vendredi ?',
    );
    expect(String(complete.complete.mock.calls[0]?.[1])).toContain('Translate the following email content to French');
  });

  it('falls back to the original body when the model fails', async () => {
    const complete = adapter();
    complete.complete.mockRejectedValue(new Error('runtime offline'));

    expect(await serviceWith(complete).translateMessage(message(), 'French')).toBe('Are you free on Friday?');
  });

  it('falls back to an empty string for a message with no body at all', async () => {
    const complete = adapter();
    complete.complete.mockRejectedValue(new Error('runtime offline'));

    expect(await serviceWith(complete).translateMessage(message({ body: '', bodyHtml: undefined }), 'French')).toBe('');
  });
});

describe('the fallbacks a partial row or reply hits', () => {
  it('reads a message with neither body and writes its prompt from what is there', async () => {
    // A synced row can arrive with no body at all (an attachment-only mail), and the prompt
    // must still be built rather than reading "Body: undefined".
    const complete = adapter('{"bullets":[],"actionItems":[],"deadlines":[]}');
    seedMessage({ body: '', bodyHtml: undefined });

    await serviceWith(complete).summarizeMessage(message({ body: '', bodyHtml: undefined }));

    const prompt = String(complete.complete.mock.calls[0]?.[1]);
    expect(prompt).toContain('Body: ');
    expect(prompt).not.toContain('undefined');
  });

  it('takes the caller’s sampling params over each method’s defaults', async () => {
    const complete = adapter('{"bullets":[]}');
    seedMessage();

    await serviceWith(complete).summarizeMessage(message(), { params: { temperature: 0.9, maxTokens: 64 } });

    // `maxTokens` is the method's own default overridden; the rest of the defaults stay.
    expect(complete.complete.mock.calls[0]?.[2]).toMatchObject({ temperature: 0.9, maxTokens: 64 });
  });

  it('leaves the runtime off the usage row when the model does not name one', async () => {
    const complete = adapter('{"bullets":[]}');
    const service = new EmailAIService();
    service.setAdapterRegistry({
      findModel: async () => ({ adapter: complete, model: { id: 'm1', modality: 'text' } }),
    } as never);
    seedMessage();

    await service.summarizeMessage(message());

    const row = repos.usageEventRepository.list().at(-1) as Record<string, unknown>;
    expect('runtime' in row).toBe(false);
  });

  it('fills in every list a partial reply left out', async () => {
    const complete = adapter('{}');
    seedMessage();

    expect(await serviceWith(complete).summarizeMessage(message())).toMatchObject({
      bullets: [],
      actionItems: [],
      deadlines: [],
    });
  });

  it('builds every prompt from a row that has almost nothing in it', async () => {
    // An imported or attachment-only message can be missing the recipient, the subject and
    // the body; every prompt must still read cleanly rather than saying "To: undefined".
    const complete = adapter('{}');
    const bare = message({ to: '', subject: '', body: '', bodyHtml: undefined });
    seedMessage({ to: '', subject: '', body: '' });

    await serviceWith(complete).summarizeMessage(bare);
    await serviceWith(complete).generateSmartReplies(bare);
    await serviceWith(complete).classifyMessage(bare);
    await serviceWith(complete).translateMessage(bare, 'French');
    await serviceWith(complete).extractWritingStyle('acc-1', [bare]);

    expect(complete.complete.mock.calls.length).toBeGreaterThan(0);
    for (const call of complete.complete.mock.calls) {
      expect(String(call[1])).not.toContain('undefined');
    }
  });

  it('defaults a writing style the model left half-filled', async () => {
    // A reply with only a vocabulary list still has to produce a usable style.
    const complete = adapter('{"vocabulary":["cheers"]}');

    expect(await serviceWith(complete).extractWritingStyle('acc-1', [message()])).toMatchObject({
      vocabulary: ['cheers'],
      tone: 'neutral',
      commonPhrases: [],
      avgSentenceLength: 15,
    });
  });
});

describe('cached summaries and threads', () => {
  it('reads a cached summary back, and reports nothing for the three miss cases', () => {
    const service = serviceWith(adapter());
    seedMessage({ id: 'cached', aiSummary: '{"bullets":["x"],"actionItems":[],"deadlines":[]}' });
    seedMessage({ id: 'uncached' });
    seedMessage({ id: 'broken', aiSummary: 'not json' });

    expect(service.getCachedSummary('cached')).toMatchObject({ bullets: ['x'] });
    expect(service.getCachedSummary('uncached')).toBeNull();
    expect(service.getCachedSummary('broken')).toBeNull();
    expect(service.getCachedSummary('absent')).toBeNull();
  });

  it('parses a thread from either body, choosing the HTML parser when there is one', () => {
    const service = serviceWith(adapter());

    const plain = service.parseThread(message({ body: 'On Monday, Sam wrote:\n> earlier\nmy reply' }));
    expect(plain.length).toBeGreaterThan(0);

    const html = service.parseThread(message({ bodyHtml: '<p>my reply</p><blockquote>earlier</blockquote>' }));
    expect(html.length).toBeGreaterThan(0);
  });
});
