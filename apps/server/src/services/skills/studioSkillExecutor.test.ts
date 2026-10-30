import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdapterRegistry } from '../../adapters/index.js';

/**
 * The Studio skill executor.
 *
 * The handlers are thin on purpose, so what is worth pinning is the **wiring**: that an
 * operation reaches the service it names with the input it was given, that a missing model is a
 * refusal with a reason, and that a row naming nothing runnable fails instead of silently
 * succeeding. The services themselves have their own suites — each is mocked here rather than
 * exercised, which is what keeps this file about the executor.
 */

const tasks: Record<string, unknown>[] = [];
const events: Record<string, unknown>[] = [];
const activity: Record<string, unknown>[] = [];
const inbox: Record<string, unknown>[] = [];

vi.mock('../repositories/index.js', () => ({
  taskRepository: {
    list: () => tasks,
    add: (task: Record<string, unknown>) => {
      tasks.push(task);
      return task;
    },
    update: (id: string, patch: Record<string, unknown>) => {
      const row = tasks.find((entry) => entry.id === id);
      if (!row) return undefined;
      Object.assign(row, patch);
      return row;
    },
  },
  calendarEventRepository: {
    list: () => events,
    add: (event: Record<string, unknown>) => {
      events.push(event);
      return event;
    },
  },
  activityRepository: { list: () => activity },
  inboxMessageRepository: { list: () => inbox },
  workflowRepository: { list: () => [{ id: 'w1', name: 'Runtime Health Check' }] },
}));

/** The vector store and the storage walk each have their own suites; here they are seams. */
const vectorMocks = vi.hoisted(() => ({
  queryCollection: vi.fn(async () => ({ results: [{ text: 'chunk', score: 0.9 }], scanned: 1, tookMs: 2 })),
  indexCollection: vi.fn(async () => undefined),
}));

vi.mock('../vectors/vectorIndexer.js', () => vectorMocks);

vi.mock('../storageSources.js', () => ({
  storageSources: () => [
    { id: 'lofiaistudio', label: 'Studio', path: '/tmp/studio', exists: false },
    { id: 'comfyui', label: 'ComfyUI', path: '/tmp/comfy', exists: true },
  ],
}));

vi.mock('../directoryWalk.js', () => ({
  measureDirectory: () => ({ files: 3, directories: 1, bytes: 1024, truncated: false }),
}));

/** Usage is recorded by its own module and its own suite; here it is a pass-through. */
vi.mock('../usage/usageRecorder.js', () => ({
  measureUsage: (_meta: unknown, run: () => Promise<unknown>) => run(),
}));

const models = { text: true, image: true, audio: true, connected: true };

/** The text adapter's `complete`, so a test can see exactly what reached the model. */
const textMocks = vi.hoisted(() => ({
  complete: vi.fn(async (_model: string, _prompt: string) => 'a summary'),
}));

vi.mock('../../routes/api/modelResolver.js', () => ({
  resolveTextModel: async () =>
    models.text
      ? {
          adapter: { isConnected: () => models.connected, complete: textMocks.complete },
          model: { id: 'gemma' },
        }
      : undefined,
  resolveImageModel: async () =>
    models.image
      ? {
          adapter: {
            isConnected: () => models.connected,
            textToImage: async () => ({ images: ['a.png'], seeds: [7] }),
          },
          model: { id: 'sdxl' },
        }
      : undefined,
  resolveSttModel: async () =>
    models.audio
      ? {
          adapter: {
            isConnected: () => models.connected,
            transcribe: async () => ({ text: 'hello', duration: 1.5 }),
          },
          model: { id: 'whisper' },
        }
      : undefined,
  resolveTtsModel: async () =>
    models.audio
      ? {
          adapter: {
            isConnected: () => models.connected,
            synthesize: async () => ({ audioFile: 'data:audio/wav;base64,AA', duration: 1 }),
          },
          model: { id: 'kokoro' },
        }
      : undefined,
}));

const channelMocks = vi.hoisted(() => ({
  /** The channel's transcript, so a test can make `messages().at(-1)` come back empty. */
  messages: [{ timestamp: '2026-10-29T10:00:00.000Z' }] as Array<{ timestamp?: string }>,
}));

vi.mock('../channels/channelService.js', () => ({
  channelService: {
    get: (id: string) => (id === 'ch1' ? { id: 'ch1', platform: 'telegram' } : undefined),
    send: async () => undefined,
    messages: () => channelMocks.messages,
  },
}));

import { executeStudioSkill, installStudioSkillExecutor, studioSkillExecutorInstalled } from './studioSkillExecutor.js';

function registry(): AdapterRegistry {
  return {
    getStatuses: async () => [{ type: 'ollama', connected: true, endpoint: 'http://x', models: [{}, {}] }],
  } as unknown as AdapterRegistry;
}

const runWorkflow = vi.fn(async () => ({ id: 'run-1', status: 'completed' }));

beforeEach(() => {
  tasks.length = 0;
  events.length = 0;
  activity.length = 0;
  inbox.length = 0;
  models.text = true;
  models.image = true;
  models.audio = true;
  models.connected = true;
  channelMocks.messages.length = 0;
  channelMocks.messages.push({ timestamp: '2026-10-29T10:00:00.000Z' });
  runWorkflow.mockClear();
  installStudioSkillExecutor({ adapterRegistry: registry(), runWorkflow: runWorkflow as never });
});

describe('before installation', () => {
  it('refuses with the reason rather than guessing', async () => {
    // A fresh module instance: the installed state is module-level, like `emitJobEvent`'s.
    vi.resetModules();
    const fresh = await import('./studioSkillExecutor.js');
    expect(fresh.studioSkillExecutorInstalled()).toBe(false);
    await expect(fresh.executeStudioSkill({ operation: 'calendar.list' })).rejects.toThrow(/not available/);
  });
});

describe('executeStudioSkill', () => {
  it('is installed by the API router', () => {
    expect(studioSkillExecutorInstalled()).toBe(true);
  });

  it('refuses a skill that names no operation, and says what it could pick', async () => {
    await expect(executeStudioSkill({})).rejects.toThrow(/Pick one of: text\.complete/);
  });

  it('refuses an operation this build does not have', async () => {
    await expect(executeStudioSkill({ operation: 'image.upscale' as never })).rejects.toThrow(/nothing to run/);
  });

  it('runs a text completion and reports the operation back', async () => {
    const outcome = await executeStudioSkill({ operation: 'text.complete' }, { prompt: 'Summarize this.' });

    expect(outcome.operation).toBe('text.complete');
    expect(outcome.label).toBe('Text completion');
    expect(outcome.result).toMatchObject({ text: 'a summary', modelId: 'gemma' });
  });

  it('prepends a `system` instruction to the prompt, and leaves the prompt alone without one', async () => {
    // Adapters have no separate system channel, so a skill's instruction is prepended. Two shipped
    // skills (redact_pii, outline) rely on it: their user input is just the text to act on.
    await executeStudioSkill({ operation: 'text.complete' }, { prompt: 'the text' });
    await executeStudioSkill({ operation: 'text.complete' }, { system: 'Answer briefly.', prompt: 'the text' });

    expect(textMocks.complete.mock.calls.at(-2)?.[1]).toBe('the text');
    expect(textMocks.complete.mock.calls.at(-1)?.[1]).toBe('Answer briefly.\n\nthe text');
  });

  it('refuses when the model the operation needs is missing', async () => {
    models.text = false;
    await expect(executeStudioSkill({ operation: 'text.complete' }, { prompt: 'x' })).rejects.toThrow(
      /No text model is available/,
    );
  });

  it('refuses an image, transcription or speech operation with no model installed', async () => {
    // One test for the three, because the message is the only thing that differs and the branch
    // they share is the refusal itself.
    models.image = false;
    models.audio = false;

    await expect(executeStudioSkill({ operation: 'image.generate' }, { prompt: 'x' })).rejects.toThrow(
      /No image model is available/,
    );
    await expect(
      executeStudioSkill({ operation: 'audio.transcribe' }, { audioData: 'data:audio/wav;base64,AA' }),
    ).rejects.toThrow(/No speech-to-text model/);
    await expect(executeStudioSkill({ operation: 'voice.speak' }, { text: 'x' })).rejects.toThrow(
      /No text-to-speech model/,
    );
  });

  it('refuses an operation whose required input is absent', async () => {
    await expect(executeStudioSkill({ operation: 'text.complete' }, {})).rejects.toThrow(/needs `prompt`/);
  });

  it('appends a board card after its column', async () => {
    tasks.push({ id: 't1', status: 'todo', order: 4, name: 'Existing' });

    const outcome = await executeStudioSkill({ operation: 'board.create_task' }, { name: 'Draft the recap' });

    expect(tasks).toHaveLength(2);
    expect(tasks[1]).toMatchObject({ name: 'Draft the recap', status: 'todo', priority: 'medium', order: 5 });
    expect(outcome.result).toMatchObject({ task: { order: 5 } });
  });

  it('refuses a board card the route would refuse', async () => {
    // `validateTask` is the route's own rule, so a bogus column cannot be written here either.
    await expect(
      executeStudioSkill({ operation: 'board.create_task' }, { name: 'x', status: 'blocked' }),
    ).rejects.toThrow(/status must be one of/);
    expect(tasks).toHaveLength(0);
  });

  it('refuses an update that changes nothing', async () => {
    tasks.push({ id: 't1', status: 'todo', order: 1, name: 'Existing' });
    await expect(executeStudioSkill({ operation: 'board.update_task' }, { id: 't1' })).rejects.toThrow(
      /Nothing to change/,
    );
  });

  it('lists calendar events in date order', async () => {
    events.push({
      id: 'e2',
      name: 'Later',
      date: '2026-11-02',
      startMinutes: 600,
      endMinutes: 660,
      calendarId: 'local',
    });
    events.push({
      id: 'e1',
      name: 'Sooner',
      date: '2026-11-01',
      startMinutes: 540,
      endMinutes: 600,
      calendarId: 'local',
    });

    const outcome = (await executeStudioSkill({ operation: 'calendar.list' })) as { result: { events: unknown[] } };

    expect(outcome.result.events).toEqual([
      { id: 'e1', name: 'Sooner', date: '2026-11-01', startMinutes: 540, endMinutes: 600, calendarId: 'local' },
      { id: 'e2', name: 'Later', date: '2026-11-02', startMinutes: 600, endMinutes: 660, calendarId: 'local' },
    ]);
  });

  it('refuses a channel it cannot find', async () => {
    await expect(
      executeStudioSkill({ operation: 'channel.post_message' }, { channelId: 'nope', text: 'hi' }),
    ).rejects.toThrow(/No chat channel with id nope/);
  });

  it('posts to a channel it can find', async () => {
    const outcome = (await executeStudioSkill(
      { operation: 'channel.post_message' },
      { channelId: 'ch1', text: 'Build finished.' },
    )) as { result: { sent: boolean; platform: string } };

    expect(outcome.result).toMatchObject({ sent: true, platform: 'telegram' });
  });

  it('maps runtime status without inventing a model count', async () => {
    const outcome = (await executeStudioSkill({ operation: 'studio.runtime_status' })) as {
      result: { statuses: { runtime: string; modelCount: number }[] };
    };

    expect(outcome.result.statuses[0]).toMatchObject({ runtime: 'ollama', modelCount: 2 });
  });

  it('searches the activity log for a phrase', async () => {
    activity.push(
      { id: 'a1', type: 'workflow.run.failed', title: 'Workflow failed', message: 'booom', createdAt: '2026-10-29' },
      { id: 'a2', type: 'auth.login.succeeded', title: 'Signed in', message: 'ok', createdAt: '2026-10-28' },
    );

    const outcome = (await executeStudioSkill({ operation: 'studio.search_activity' }, { query: 'failed' })) as {
      result: { count: number; events: { id: string }[] };
    };

    expect(outcome.result.count).toBe(1);
    expect(outcome.result.events[0]?.id).toBe('a1');
  });

  it('refuses a generation when the runtime it resolved is not connected', async () => {
    // A model can be present and its service offline; the four generation handlers share the check
    // and each says which model kind is missing rather than failing deep inside an adapter.
    models.connected = false;

    await expect(executeStudioSkill({ operation: 'text.complete' }, { prompt: 'x' })).rejects.toThrow(/No text model/);
    await expect(executeStudioSkill({ operation: 'image.generate' }, { prompt: 'x' })).rejects.toThrow(
      /No image model/,
    );
    await expect(
      executeStudioSkill({ operation: 'audio.transcribe' }, { audioData: 'data:audio/wav;base64,AA' }),
    ).rejects.toThrow(/No speech-to-text model/);
    await expect(executeStudioSkill({ operation: 'voice.speak' }, { text: 'x' })).rejects.toThrow(
      /No text-to-speech model/,
    );
  });

  it('coerces loose input instead of refusing it', async () => {
    // An agent supplies what the model emitted, which is often a numeric string.
    events.push({ id: 'e1', name: 'One', date: '2026-11-01', startMinutes: 540, endMinutes: 600, calendarId: 'local' });

    const listed = (await executeStudioSkill({ operation: 'calendar.list' }, { limit: '1' })) as {
      result: { count: number };
    };
    expect(listed.result.count).toBe(1);

    // A label list with a non-string keeps only the strings, and a padded name is trimmed.
    await executeStudioSkill({ operation: 'board.create_task' }, { name: '  Loose  ', labels: ['a', 7] });
    expect(tasks.at(-1)).toMatchObject({ name: 'Loose', labels: ['a'] });
  });

  it('refuses a required input that is not a string', async () => {
    await expect(executeStudioSkill({ operation: 'text.complete' }, { prompt: 42 })).rejects.toThrow(/needs `prompt`/);
  });

  it('lists the newest activity when no phrase is given', async () => {
    activity.push(
      { id: 'a1', type: 'x', title: 'Older', message: '', createdAt: '2026-10-01' },
      { id: 'a2', type: 'y', title: 'Newer', message: '', createdAt: '2026-10-02' },
    );

    const outcome = (await executeStudioSkill({ operation: 'studio.search_activity' })) as {
      result: { count: number; events: { id: string }[] };
    };

    // An absent phrase is not an empty result: it is "the tail of the log".
    expect(outcome.result.count).toBe(2);
    expect(outcome.result.events[0]?.id).toBe('a2');
  });

  it('carries every optional field a board card can hold', async () => {
    // The four optional fields are separate branches, and an agent that fills them all is the
    // case a workflow wants — so it is worth one test rather than four.
    await executeStudioSkill(
      { operation: 'board.create_task' },
      {
        name: 'Full card',
        description: 'What it is',
        assigneeId: 'agent-jayne',
        dueDate: '2026-11-05',
        projectId: 'project-ai-clips',
        status: 'review',
        priority: 'high',
      },
    );
    expect(tasks.at(-1)).toMatchObject({
      name: 'Full card',
      description: 'What it is',
      assigneeId: 'agent-jayne',
      dueDate: '2026-11-05',
      projectId: 'project-ai-clips',
      status: 'review',
      priority: 'high',
    });

    const updated = (await executeStudioSkill(
      { operation: 'board.update_task' },
      { id: (tasks.at(-1) as { id: string }).id, name: 'Renamed', labels: ['ai'], priority: 'low' },
    )) as { result: { task: { name: string } } };
    expect(updated.result.task.name).toBe('Renamed');
  });

  it('keeps a named calendar and the notes on an event', async () => {
    await executeStudioSkill(
      { operation: 'calendar.create_event' },
      {
        name: 'Review',
        date: '2026-11-03',
        startMinutes: 900,
        endMinutes: 960,
        calendarId: 'agents',
        notes: 'Read the diff',
      },
    );

    expect(events.at(-1)).toMatchObject({ calendarId: 'agents', notes: 'Read the diff' });
  });

  it('reports a sent channel message even when the transcript has not caught up', async () => {
    channelMocks.messages.length = 0;

    const outcome = (await executeStudioSkill(
      { operation: 'channel.post_message' },
      { channelId: 'ch1', text: 'Done.' },
    )) as { result: { sent: boolean; recordedAt?: string } };

    expect(outcome.result.sent).toBe(true);
    expect(outcome.result.recordedAt).toBeUndefined();
  });

  it('reads a message whose clock is missing, rather than dropping it', async () => {
    inbox.push({ id: 'm9', from: 'c@test', subject: 'No clock', read: false, folder: 'inbox' });

    const outcome = (await executeStudioSkill({ operation: 'inbox.recent' }, { limit: '1' })) as {
      result: { messages: { id: string }[] };
    };

    expect(outcome.result.messages).toHaveLength(1);
  });

  it('runs a workflow through the one runner', async () => {
    const outcome = await executeStudioSkill({ operation: 'studio.run_workflow' }, { workflowId: 'w1' });

    expect(runWorkflow).toHaveBeenCalledTimes(1);
    expect(outcome.result).toMatchObject({ runId: 'run-1', status: 'completed' });
  });

  it('refuses a workflow that does not exist', async () => {
    await expect(executeStudioSkill({ operation: 'studio.run_workflow' }, { workflowId: 'gone' })).rejects.toThrow(
      /No workflow with id gone/,
    );
    expect(runWorkflow).not.toHaveBeenCalled();
  });

  it('renders an image and reports the seeds the runtime chose', async () => {
    const outcome = (await executeStudioSkill({ operation: 'image.generate' }, { prompt: 'a lighthouse' })) as {
      result: { images: string[]; seeds: number[] };
    };

    expect(outcome.result).toMatchObject({ images: ['a.png'], seeds: [7] });
  });

  it('transcribes a clip and synthesizes speech', async () => {
    const heard = (await executeStudioSkill(
      { operation: 'audio.transcribe' },
      { audioData: 'data:audio/wav;base64,AA' },
    )) as {
      result: { text: string; durationSeconds: number };
    };
    expect(heard.result).toMatchObject({ text: 'hello', durationSeconds: 1.5 });

    const spoken = (await executeStudioSkill({ operation: 'voice.speak' }, { text: 'Hi' })) as {
      result: { audioFile: string };
    };
    expect(spoken.result.audioFile).toContain('data:audio/wav');
  });

  it('updates a board card, and refuses an unknown one', async () => {
    tasks.push({ id: 't1', status: 'todo', order: 1, name: 'Existing' });

    const outcome = (await executeStudioSkill({ operation: 'board.update_task' }, { id: 't1', status: 'done' })) as {
      result: { task: { status: string } };
    };
    expect(outcome.result.task.status).toBe('done');
    expect(tasks[0]).toMatchObject({ status: 'done' });

    await expect(executeStudioSkill({ operation: 'board.update_task' }, { id: 'nope', name: 'x' })).rejects.toThrow(
      /No board task with id nope/,
    );
  });

  it('creates a calendar event on the local calendar by default', async () => {
    const outcome = (await executeStudioSkill(
      { operation: 'calendar.create_event' },
      { name: 'Standup', date: '2026-11-02', startMinutes: 540, endMinutes: 555 },
    )) as { result: { event: { calendarId: string } } };

    expect(outcome.result.event.calendarId).toBe('local');
    expect(events[0]).toMatchObject({ name: 'Standup', date: '2026-11-02' });
  });

  it('refuses a calendar event the route would refuse', async () => {
    // An end before the start is what `validateEvent` rejects, and it is the route's own rule.
    await expect(
      executeStudioSkill(
        { operation: 'calendar.create_event' },
        { name: 'Backwards', date: '2026-11-02', startMinutes: 600, endMinutes: 540 },
      ),
    ).rejects.toThrow(/end/i);
    expect(events).toHaveLength(0);
  });

  it('reads recent mail newest first', async () => {
    inbox.push(
      { id: 'm1', from: 'a@test', subject: 'Older', createdAt: '2026-10-01', read: true, folder: 'inbox' },
      { id: 'm2', from: 'b@test', subject: 'Newer', createdAt: '2026-10-02', read: false, folder: 'inbox' },
    );

    const outcome = (await executeStudioSkill({ operation: 'inbox.recent' })) as {
      result: { messages: { id: string; unread: boolean }[]; count: number };
    };

    expect(outcome.result.count).toBe(2);
    expect(outcome.result.messages[0]).toMatchObject({ id: 'm2', unread: true });
  });

  it('searches a collection and starts an index run without waiting for it', async () => {
    const found = (await executeStudioSkill(
      { operation: 'knowledge.search' },
      { collectionId: 'c1', query: 'lighthouses' },
    )) as { result: { scanned: number } };
    expect(vectorMocks.queryCollection).toHaveBeenCalledTimes(1);
    expect(found.result.scanned).toBe(1);

    const started = (await executeStudioSkill({ operation: 'knowledge.index_folder' }, { collectionId: 'c1' })) as {
      result: { started: boolean };
    };
    expect(started.result.started).toBe(true);
    expect(vectorMocks.indexCollection).toHaveBeenCalledTimes(1);
  });

  it('measures storage per source and leaves an absent directory unmeasured', async () => {
    const outcome = (await executeStudioSkill({ operation: 'studio.storage_report' })) as {
      result: { sources: { id: string; files?: number }[] };
    };

    // The walk only runs for a source that exists — a missing directory reports `exists: false`
    // rather than a measured zero.
    expect(outcome.result.sources[0]).toEqual({ id: 'lofiaistudio', label: 'Studio', exists: false });
    expect(outcome.result.sources[1]).toMatchObject({ id: 'comfyui', exists: true, files: 3 });
  });
});
