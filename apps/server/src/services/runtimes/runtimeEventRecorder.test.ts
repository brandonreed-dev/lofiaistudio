import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';

/**
 * The runtime event recorder.
 *
 * Two things are written per transition — a `runtimeEvents` row and an Activity row — and
 * the tests pin both, because the panel's Events list reads the first while the app's one
 * observability log and "Open in Servers" read the second. The sibling dedupe is the other
 * property worth testing: `qwen3-asr` and `qwen3-tts` are one process, so one outage arrives
 * twice and must be recorded once.
 */
let recorder: typeof import('./runtimeEventRecorder.js');
let repositories: typeof import('../repositories/index.js');
let root: string;

beforeAll(async () => {
  // The recorder writes through the real repositories, so the store has to be isolated —
  // the same setup `settings.test.ts` uses.
  root = mkdtempSync(join(tmpdir(), 'lofi-runtime-events-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;

  const { initializeDatabase } = await import('../../db/index.js');
  initializeDatabase();
  recorder = await import('./runtimeEventRecorder.js');
  repositories = await import('../repositories/index.js');
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

beforeEach(() => {
  repositories.runtimeEventRepository.replace([]);
  repositories.activityRepository.replace([]);
});

describe('recordRuntimeEvent', () => {
  it('stores the transition and the activity row that goes with it', () => {
    const event = recorder.recordRuntimeEvent({
      service: 'ollama',
      type: 'crashed',
      source: 'supervisor',
      at: '2026-10-23T10:00:00.000Z',
      detail: 'Exited with code 1.',
    });

    expect(event).toMatchObject({
      service: 'ollama',
      type: 'crashed',
      source: 'supervisor',
      at: '2026-10-23T10:00:00.000Z',
      detail: 'Exited with code 1.',
    });
    expect(event.id).toBeTruthy();
    expect(repositories.runtimeEventRepository.list()).toHaveLength(1);

    const activity = repositories.activityRepository.list()[0]!;
    expect(activity).toMatchObject({
      type: 'runtime.crashed',
      title: 'Runtime crashed',
      message: 'Ollama crashed — Exited with code 1.',
      tone: 'red',
      status: 'error',
      // The entity map in `activityCatalog` sends both of these to the Servers panel.
      entityType: 'runtimes',
      entityId: 'ollama',
      runtime: 'ollama',
      createdAt: '2026-10-23T10:00:00.000Z',
    });
  });

  it('stamps its own time when the caller has none', () => {
    const event = recorder.recordRuntimeEvent({ service: 'comfyui', type: 'started', source: 'supervisor' });

    expect(Number.isFinite(Date.parse(event.at))).toBe(true);
    expect(event).not.toHaveProperty('detail');
  });

  it('keeps the event when the activity write fails', () => {
    // The event row is the record the panel reads; a failed log line must not lose it.
    const add = vi.spyOn(repositories.activityRepository, 'add').mockImplementation(() => {
      throw new Error('disk full');
    });

    const event = recorder.recordRuntimeEvent({ service: 'unsloth', type: 'stopped', source: 'supervisor' });
    add.mockRestore();

    expect(event.service).toBe('unsloth');
    expect(repositories.runtimeEventRepository.list().map((row) => row.id)).toEqual([event.id]);
  });
});

describe('recordRuntimeLifecycleEvent', () => {
  it('records what the supervisor emitted, verbatim', () => {
    const event = recorder.recordRuntimeLifecycleEvent({
      service: 'comfyui',
      type: 'restarted',
      at: '2026-10-23T11:00:00.000Z',
      detail: 'answered in 41 ms',
    });

    expect(event).toMatchObject({ type: 'restarted', source: 'supervisor', detail: 'answered in 41 ms' });
    expect(repositories.activityRepository.list()[0]).toMatchObject({
      type: 'runtime.restarted',
      status: 'success',
      tone: 'green',
    });
  });
});

describe('recordRuntimeTransition', () => {
  it('records a connectivity change against the service that owns the adapter', () => {
    const event = recorder.recordRuntimeTransition({
      runtime: 'qwen3-asr',
      connected: true,
      endpoint: 'http://localhost:8001',
      modelCount: 1,
    });

    // Two adapters, one process — so the row names the service, not the adapter.
    expect(event).toMatchObject({
      service: 'qwen3-audio',
      type: 'online',
      source: 'watchdog',
      runtime: 'qwen3-asr',
      detail: 'Answered on http://localhost:8001 with 1 model.',
    });
    expect(repositories.activityRepository.list()[0]).toMatchObject({
      type: 'runtime.online',
      message: 'Qwen3 Audio is answering again — Answered on http://localhost:8001 with 1 model.',
      status: 'success',
    });
  });

  it('drops the duplicate the sibling adapter reports for the same service', () => {
    const first = recorder.recordRuntimeTransition({
      runtime: 'qwen3-asr',
      connected: false,
      endpoint: 'http://localhost:8001',
      modelCount: 0,
    });
    // The same probe change, seen through the second adapter on that port.
    const second = recorder.recordRuntimeTransition({
      runtime: 'qwen3-tts',
      connected: false,
      endpoint: 'http://localhost:8001',
      modelCount: 0,
    });

    expect(first?.type).toBe('offline');
    expect(second).toBeUndefined();
    expect(repositories.runtimeEventRepository.list()).toHaveLength(1);
  });

  it('records a level change even when the previous row is from the other observer', () => {
    // A process row is not a connectivity row: a service starting and *then* failing its
    // probe is two facts, not a duplicate.
    recorder.recordRuntimeEvent({ service: 'ollama', type: 'started', source: 'supervisor' });

    const offline = recorder.recordRuntimeTransition({
      runtime: 'ollama',
      connected: false,
      endpoint: 'http://localhost:11434',
      modelCount: 0,
    });

    expect(offline?.type).toBe('offline');
    expect(repositories.runtimeEventRepository.list()).toHaveLength(2);
  });
});

describe('listRuntimeEvents', () => {
  it('answers newest first, filtered and limited', () => {
    const at = (day: number) => `2026-10-0${day}T00:00:00.000Z`;
    recorder.recordRuntimeEvent({ service: 'ollama', type: 'started', source: 'supervisor', at: at(1) });
    recorder.recordRuntimeEvent({ service: 'comfyui', type: 'started', source: 'supervisor', at: at(2) });
    recorder.recordRuntimeEvent({ service: 'ollama', type: 'stopped', source: 'supervisor', at: at(3) });

    expect(recorder.listRuntimeEvents().map((event) => event.at)).toEqual([at(3), at(2), at(1)]);
    expect(recorder.listRuntimeEvents({ service: 'ollama' }).map((event) => event.type)).toEqual([
      'stopped',
      'started',
    ]);
    expect(recorder.listRuntimeEvents({ limit: 1 })).toHaveLength(1);
    // A nonsense limit falls back to the default rather than returning nothing.
    expect(recorder.listRuntimeEvents({ limit: 0 })).toHaveLength(3);
  });
});
