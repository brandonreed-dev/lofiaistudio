import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AppSettings, ChatMessage, ChatSession } from '@lofiaistudio/shared';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';

/**
 * The repository barrel's own behaviour.
 *
 * Most of `index.ts` is one line per collection (`collectionRepository<T>('name')`), and
 * `collection.ts` — the shared implementation behind every one of them — has its own suite.
 * What was uncovered here was the **hand-written** half: the small objects that are not a plain
 * collection. They sat at 25% functions, because a route exercises only the wrappers it happens
 * to need, and several (`jobRepository`, `usageLogRepository`, `runtimeConnectionRepository`)
 * belong to surfaces nothing else drives directly.
 *
 * They are thin, but not trivial: `chatRepository.listMessagesForSession` is the filter the Chat
 * panel depends on, `settingsRepository` is where `auth.enabled` lives, and the two legacy
 * pseudo-collections still hold rows written before the generic collection API existed.
 */

let repos: typeof import('./index.js');
let root: string;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'lofi-repositories-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  repos = await import('./index.js');
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

/** A chat session row. */
function session(id: string): ChatSession {
  return {
    id,
    title: `Session ${id}`,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  } as ChatSession;
}

/** A stored chat message, which carries the session it belongs to. */
function message(id: string, sessionId: string): ChatMessage & { sessionId: string } {
  return {
    id,
    sessionId,
    role: 'user',
    content: `message ${id}`,
    timestamp: new Date('2026-01-01T00:00:00.000Z'),
  } as ChatMessage & { sessionId: string };
}

describe('chatRepository', () => {
  it('adds and lists sessions in insertion order', () => {
    repos.chatRepository.addSession(session('s1'));
    repos.chatRepository.addSession(session('s2'));

    expect(repos.chatRepository.listSessions().map((entry) => entry.id)).toEqual(['s1', 's2']);
  });

  it('answers only the messages of the session asked for, in order', () => {
    // The filter is the whole point of the wrapper: a caller never filters a collection by hand.
    repos.chatRepository.addMessage(message('m1', 's1'));
    repos.chatRepository.addMessage(message('m2', 's2'));
    repos.chatRepository.addMessage(message('m3', 's1'));

    expect(repos.chatRepository.listMessagesForSession('s1').map((entry) => entry.id)).toEqual(['m1', 'm3']);
    expect(repos.chatRepository.listMessagesForSession('s2').map((entry) => entry.id)).toEqual(['m2']);
    expect(repos.chatRepository.listMessagesForSession('nobody')).toEqual([]);
  });
});

describe('appSettingsRepository', () => {
  it('saves and reads the app settings record', () => {
    const settings = { theme: 'midnight', defaultTextModel: 'gemma3:4b' } as unknown as AppSettings;
    repos.appSettingsRepository.save(settings);

    expect(repos.appSettingsRepository.get()).toMatchObject({ theme: 'midnight' });
  });

  it('replaces the record rather than merging into it', () => {
    repos.appSettingsRepository.save({ theme: 'midnight' } as unknown as AppSettings);
    repos.appSettingsRepository.save({ theme: 'daylight' } as unknown as AppSettings);

    const stored = repos.appSettingsRepository.get() as Record<string, unknown>;
    expect(stored.theme).toBe('daylight');
  });
});

describe('settingsRepository', () => {
  it('keeps each key on its own, whatever the value', () => {
    // `auth.enabled` is a boolean and a token is a string: the store has to carry both without
    // turning one into the other.
    repos.settingsRepository.set('auth.enabled', true);
    repos.settingsRepository.set('test.nested', { a: 1, b: ['x'] });

    expect(repos.settingsRepository.get<boolean>('auth.enabled')).toBe(true);
    expect(repos.settingsRepository.get<{ a: number }>('test.nested')).toEqual({ a: 1, b: ['x'] });
    expect(repos.settingsRepository.get('never.written')).toBeUndefined();
  });

  it('overwrites a key rather than appending to it', () => {
    repos.settingsRepository.set('test.overwrite', 'first');
    repos.settingsRepository.set('test.overwrite', 'second');

    expect(repos.settingsRepository.get('test.overwrite')).toBe('second');
  });
});

describe('runtimeConnectionRepository', () => {
  it('keeps one connection record per runtime type', () => {
    repos.runtimeConnectionRepository.set('ollama', { connected: true, endpoint: 'http://localhost:11434' });
    repos.runtimeConnectionRepository.set('llama-cpp', { connected: false });

    expect(repos.runtimeConnectionRepository.get('ollama')).toMatchObject({ connected: true });
    expect(repos.runtimeConnectionRepository.get('llama-cpp')).toMatchObject({ connected: false });
    expect(repos.runtimeConnectionRepository.get('comfyui')).toBeUndefined();
  });
});

describe('the legacy pseudo-collections', () => {
  it('adds, lists and patches a job row', () => {
    repos.jobRepository.add({ id: 'job-1', name: 'First', status: 'queued' });
    repos.jobRepository.add({ id: 'job-2', name: 'Second', status: 'queued' });

    expect(repos.jobRepository.list().map((job) => job.id)).toEqual(['job-1', 'job-2']);

    // A patch merges: the fields it does not name stay as they were.
    repos.jobRepository.update('job-1', { status: 'done' });
    expect(repos.jobRepository.list().find((job) => job.id === 'job-1')).toMatchObject({
      name: 'First',
      status: 'done',
    });
  });

  it('does nothing when the job being patched is not there', () => {
    const before = repos.jobRepository.list().length;

    expect(() => repos.jobRepository.update('no-such-job', { status: 'done' })).not.toThrow();
    expect(repos.jobRepository.list()).toHaveLength(before);
  });

  it('appends to the usage log, keyed by the entry id or a generated one', () => {
    repos.usageLogRepository.add({ id: 'usage-1', model: 'gemma3' });
    repos.usageLogRepository.add({ model: 'no-id-here' });

    const log = repos.usageLogRepository.list();
    expect(log.find((entry) => entry.id === 'usage-1')).toMatchObject({ model: 'gemma3' });
    // A row with no id still lands — the legacy log predates ids being required.
    expect(log.some((entry) => entry.model === 'no-id-here')).toBe(true);
    expect(log).toHaveLength(2);
  });
});
