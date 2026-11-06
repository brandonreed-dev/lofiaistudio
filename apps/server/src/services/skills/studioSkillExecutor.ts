import { newId } from '@lofiaistudio/shared';
import type {
  AudioParams,
  CalendarEvent,
  ImageGenerationParams,
  Skill,
  StudioOperation,
  Task,
  TextGenerationParams,
  Workflow,
  WorkflowRun,
} from '@lofiaistudio/shared';
import {
  DEFAULT_AUDIO_PARAMS,
  DEFAULT_IMAGE_PARAMS,
  defined,
  isStudioOperation,
  STUDIO_OPERATION_ORDER,
  studioOperationLabel,
} from '@lofiaistudio/shared';
import type { AdapterRegistry } from '../../adapters/index.js';
import {
  resolveImageModel,
  resolveSttModel,
  resolveTextModel,
  resolveTtsModel,
} from '../../routes/api/modelResolver.js';
import { channelService } from '../channels/channelService.js';
import { measureDirectory } from '../directoryWalk.js';
import { createLogger } from '../logger.js';
import {
  activityRepository,
  calendarEventRepository,
  inboxMessageRepository,
  taskRepository,
  workflowRepository,
} from '../repositories/index.js';
import { storageSources } from '../storageSources.js';
import { measureUsage } from '../usage/usageRecorder.js';
import { indexCollection, queryCollection } from '../vectors/vectorIndexer.js';
import { validateEvent } from '../../routes/api/calendar.js';
import { validateTask } from '../../routes/api/tasks.js';

const log = createLogger('studio-skill');

/**
 * The executor for `executionType: 'studio'` skills.
 *
 * A studio skill names one operation from `STUDIO_OPERATIONS`; this module is the one place that
 * turns that name into work. Three surfaces call it — the panel's Test run, an agent tool call and
 * a workflow's `skill` node — and each records its own `SkillRun`, so the executor deliberately
 * does **not** record runs. It measures **usage** instead: a generation driven by a skill is still
 * a generation, and `measureUsage` is what stops the Dashboard undercounting it (`source: 'skill'`).
 *
 * Two rules shape the handlers:
 *
 * 1. **Reuse the service, never re-implement it.** A handler calls the same repository, adapter or
 *    service the HTTP route calls, and the two validators it needs are imported from the routes
 *    that own them (`validateTask`, `validateEvent`) rather than copied — a second copy of a
 *    validation rule is how a body the API refuses gets written anyway.
 * 2. **A refusal is an `Error` with an actionable message.** The callers record it as a failed run,
 *    so "no text model is installed" has to read as that, not as a stack trace.
 *
 * Late-bound like `emitJobEvent`: `installStudioSkillExecutor` is called once from
 * `routes/api.ts` with the live registry and the workflow runner, which avoids threading both
 * through the websocket → agent runner → skill tools call chain for a feature only this module
 * needs. Called before installation (a unit test, a CLI), it refuses rather than guessing.
 */
export interface StudioSkillDeps {
  adapterRegistry: AdapterRegistry;
  /**
   * The one workflow runner.
   *
   * Injected rather than imported so a skill-triggered run goes through the same path the panel,
   * the scheduler and the agent tools use — this module must not grow a second runner.
   */
  runWorkflow: (
    workflow: Workflow,
    trigger: WorkflowRun['trigger'],
    input?: Record<string, unknown>,
  ) => Promise<WorkflowRun>;
}

let installed: StudioSkillDeps | undefined;

/** Wire the executor. Called once, from the API router, beside `installJobEvents`. */
export function installStudioSkillExecutor(deps: StudioSkillDeps): void {
  installed = deps;
}

/** True once the executor has its dependencies; used by a test that asserts the seam. */
export function studioSkillExecutorInstalled(): boolean {
  return Boolean(installed);
}

/** A handler: an operation plus the run input, answering the operation's result. */
type StudioOperationHandler = (deps: StudioSkillDeps, input: Record<string, unknown>) => Promise<unknown>;

/** A required string input, trimmed, or a refusal naming the field. */
function requiredText(input: Record<string, unknown>, key: string): string {
  const value = input[key];
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) throw new Error(`This operation needs \`${key}\`.`);
  return text;
}

/** An optional string input, trimmed, or `undefined` when absent. */
function optionalText(input: Record<string, unknown>, key: string): string | undefined {
  const value = input[key];
  const text = typeof value === 'string' ? value.trim() : '';
  return text || undefined;
}

/** A number input, or the fallback when it is absent or not a finite number. */
function numberOr(input: Record<string, unknown>, key: string, fallback: number): number {
  const value = input[key];
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/** The model id the caller named, or `undefined` for "first capable, local-first". */
function requestedModel(input: Record<string, unknown>): string | undefined {
  return optionalText(input, 'modelId');
}

// ── Generation ───────────────────────────────────────────────────────────────

/*
 * The registry's keys are the shared operation ids (`text.complete`), which are dotted by design —
 * the same reason the config exempts `objectLiteralProperty` from `naming-convention`. A handler
 * whose value is a function is classified as an object-literal *method*, so the exemption does not
 * reach it; the disable is scoped to the three groups below and nothing else.
 */
/* eslint-disable @typescript-eslint/naming-convention */
const generationHandlers = {
  /** One prompt, one completion. Model resolution is the same local-first rule the routes use. */
  'text.complete': async ({ adapterRegistry }, input) => {
    const prompt = requiredText(input, 'prompt');
    /**
     * An instruction, prepended to the prompt.
     *
     * This build's adapters have no separate system channel (`TextGenerationParams` has no `system`
     * field, and every adapter's `complete` takes one string), so a skill that wants to say *how* to
     * answer keeps that instruction out of the user's input by putting it here. It is prepended rather
     * than merged, and a blank `system` is ignored, so a skill without one behaves exactly as before.
     *
     * Before this existed, the instruction lived in `runInputDefaults.prompt` and the user was expected
     * to append their text — a convention that worked until somebody edited the default.
     */
    const instruction = optionalText(input, 'system');
    const match = await resolveTextModel(adapterRegistry, requestedModel(input));
    if (!match || !match.adapter.isConnected()) {
      throw new Error('No text model is available. Install one in Models, or start a text runtime.');
    }

    const params: TextGenerationParams = {
      temperature: numberOr(input, 'temperature', 0.7),
      maxTokens: numberOr(input, 'maxTokens', 1024),
    };
    const text = await measureUsage(
      {
        modality: 'text',
        operation: 'completion',
        source: 'skill',
        modelId: match.model.id,
        runtime: match.model.runtime,
      },
      () => match.adapter.complete(match.model.id, instruction ? `${instruction}\n\n${prompt}` : prompt, params),
    );
    return { text, modelId: match.model.id, runtime: match.model.runtime };
  },

  'image.generate': async ({ adapterRegistry }, input) => {
    const prompt = requiredText(input, 'prompt');
    const match = await resolveImageModel(adapterRegistry, requestedModel(input));
    if (!match || !match.adapter.isConnected()) {
      throw new Error('No image model is available. Start ComfyUI (or another image runtime) first.');
    }

    const params: ImageGenerationParams = { ...DEFAULT_IMAGE_PARAMS };
    const result = await measureUsage(
      {
        modality: 'image',
        operation: 'text-to-image',
        source: 'skill',
        modelId: match.model.id,
        runtime: match.model.runtime,
        units: 1,
      },
      () => match.adapter.textToImage(match.model.id, prompt, optionalText(input, 'negativePrompt') ?? null, params),
    );
    return { images: result.images, seeds: result.seeds, modelId: match.model.id, runtime: match.model.runtime };
  },

  'audio.transcribe': async ({ adapterRegistry }, input) => {
    // `audioData` is a `data:` URL or a path, which is what the transcriber already accepts —
    // so an upstream text-to-speech result can be fed straight back in.
    const audioData = requiredText(input, 'audioData');
    const match = await resolveSttModel(adapterRegistry, requestedModel(input));
    if (!match || !match.adapter.isConnected()) {
      throw new Error('No speech-to-text model is available. Install one in Models first.');
    }

    const language = optionalText(input, 'language');
    const params: AudioParams = { ...DEFAULT_AUDIO_PARAMS, ...(language ? { language } : {}) };
    const result = await measureUsage(
      {
        modality: 'audio',
        operation: 'transcribe',
        source: 'skill',
        modelId: match.model.id,
        runtime: match.model.runtime,
        units: 1,
      },
      () => match.adapter.transcribe(match.model.id, audioData, params),
    );
    return { text: result.text, durationSeconds: result.duration, modelId: match.model.id };
  },

  'voice.speak': async ({ adapterRegistry }, input) => {
    const text = requiredText(input, 'text');
    const match = await resolveTtsModel(adapterRegistry, requestedModel(input));
    if (!match || !match.adapter.isConnected()) {
      throw new Error('No text-to-speech model is available. Install one in Models first.');
    }

    const params: AudioParams = { ...DEFAULT_AUDIO_PARAMS, outputFormat: 'wav', speed: numberOr(input, 'speed', 1) };
    const result = await measureUsage(
      {
        modality: 'audio',
        operation: 'synthesize',
        source: 'skill',
        modelId: match.model.id,
        runtime: match.model.runtime,
        units: 1,
      },
      () => match.adapter.synthesize(match.model.id, text, params),
    );
    return { audioFile: result.audioFile, durationSeconds: result.duration, modelId: match.model.id };
  },
} satisfies Partial<Record<StudioOperation, StudioOperationHandler>>;

// ── Board, calendar, mail and channels ───────────────────────────────────────

const resourceHandlers = {
  'board.create_task': async (_deps, input) => {
    const name = requiredText(input, 'name');
    const status = (optionalText(input, 'status') ?? 'todo') as Task['status'];
    const priority = (optionalText(input, 'priority') ?? 'medium') as Task['priority'];
    // Append to the column: `order` is a position inside one column, so a new card goes after
    // the last one rather than at a guessed midpoint (`planDrop`'s rule for a drag).
    const siblings = taskRepository.list().filter((task) => task.status === status);
    const order = siblings.reduce((max, task) => Math.max(max, Number(task.order) || 0), 0) + 1;
    const stamp = new Date().toISOString();

    const task: Task = {
      id: newId(),
      name,
      status,
      priority,
      labels: Array.isArray(input.labels) ? input.labels.filter((label) => typeof label === 'string') : [],
      subtasks: [],
      comments: [],
      order,
      createdAt: stamp,
      updatedAt: stamp,
      ...defined('description', optionalText(input, 'description')),
      ...defined('assigneeId', optionalText(input, 'assigneeId')),
      ...defined('dueDate', optionalText(input, 'dueDate')),
      ...defined('projectId', optionalText(input, 'projectId')),
    };

    // The route's own rule, not a second copy of it: a card the API would refuse is refused here.
    const problem = validateTask(task as unknown as Record<string, unknown>);
    if (problem) throw new Error(problem);

    taskRepository.add(task);
    return { task: { id: task.id, name: task.name, status: task.status, priority: task.priority, order: task.order } };
  },

  'board.update_task': async (_deps, input) => {
    const id = requiredText(input, 'id');
    const existing = taskRepository.list().find((task) => task.id === id);
    if (!existing) throw new Error(`No board task with id ${id}.`);

    const patch: Record<string, unknown> = {};
    for (const key of ['name', 'description', 'status', 'priority', 'assigneeId', 'dueDate', 'projectId'] as const) {
      const value = optionalText(input, key);
      if (value) patch[key] = value;
    }
    if (Array.isArray(input.labels)) {
      patch.labels = input.labels.filter((label) => typeof label === 'string');
    }
    if (Object.keys(patch).length === 0) throw new Error('Nothing to change: name a field to update.');

    const problem = validateTask(patch, existing);
    if (problem) throw new Error(problem);

    const updated = taskRepository.update(id, { ...patch, updatedAt: new Date().toISOString() } as never);
    return { task: { id, status: updated?.status ?? existing.status, name: updated?.name ?? existing.name } };
  },

  'calendar.create_event': async (_deps, input) => {
    const body: Record<string, unknown> = {
      name: requiredText(input, 'name'),
      date: requiredText(input, 'date'),
      startMinutes: numberOr(input, 'startMinutes', 9 * 60),
      endMinutes: numberOr(input, 'endMinutes', 10 * 60),
      // The local calendar is the only writable one in this build, so it is the honest default.
      calendarId: optionalText(input, 'calendarId') ?? 'local',
      ...defined('notes', optionalText(input, 'notes')),
    };

    const problem = validateEvent(body);
    if (problem) throw new Error(problem);

    const stamp = new Date().toISOString();
    const event = calendarEventRepository.add({
      id: newId(),
      ...body,
      createdAt: stamp,
      updatedAt: stamp,
    } as unknown as CalendarEvent);
    return { event: { id: event.id, name: event.name, date: event.date, calendarId: event.calendarId } };
  },

  'calendar.list': async (_deps, input) => {
    const limit = numberOr(input, 'limit', 50);
    const events = calendarEventRepository
      .list()
      .slice()
      .sort((a, b) => `${a.date} ${a.startMinutes}`.localeCompare(`${b.date} ${b.startMinutes}`))
      .slice(0, Math.max(1, limit))
      .map((event) => ({
        id: event.id,
        name: event.name,
        date: event.date,
        startMinutes: event.startMinutes,
        endMinutes: event.endMinutes,
        calendarId: event.calendarId,
      }));
    return { events, count: events.length };
  },

  'inbox.recent': async (_deps, input) => {
    const limit = Math.max(1, numberOr(input, 'limit', 10));
    const messages = inboxMessageRepository
      .list()
      .slice()
      .sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')))
      .slice(0, limit)
      .map((message) => ({
        id: message.id,
        from: message.from,
        subject: message.subject,
        receivedAt: message.createdAt,
        unread: message.read !== true,
        folder: message.folder,
      }));
    // An empty mailbox is a real zero, not a failure — the agent decides what to say about it.
    return { messages, count: messages.length };
  },

  'channel.post_message': async (_deps, input) => {
    const channelId = requiredText(input, 'channelId');
    const text = requiredText(input, 'text');
    const channel = channelService.get(channelId);
    if (!channel) throw new Error(`No chat channel with id ${channelId}.`);

    await channelService.send(channel, text);
    const sent = channelService.messages(channel.id).at(-1);
    log.info(`studio skill posted to channel ${channel.id}`);
    return { channelId: channel.id, platform: channel.platform, sent: true, recordedAt: sent?.timestamp };
  },
} satisfies Partial<Record<StudioOperation, StudioOperationHandler>>;

// ── Knowledge and Studio self-management ─────────────────────────────────────

const studioHandlers = {
  'knowledge.search': async ({ adapterRegistry }, input) => {
    const collectionId = requiredText(input, 'collectionId');
    const query = requiredText(input, 'query');
    const k = numberOr(input, 'k', 5);
    // The collection's own model and metric are used, because both are properties of the
    // collection — asking with another model would compare two different vector spaces.
    return queryCollection({ adapterRegistry }, collectionId, query, k);
  },

  'knowledge.index_folder': async ({ adapterRegistry }, input) => {
    const collectionId = requiredText(input, 'collectionId');
    // Not awaited: a folder of documents is a batch of model calls, and the collection row is
    // where the run reports itself (`indexing` → `idle` | `error`). Awaiting here would hold an
    // agent turn — or a workflow node — open for minutes.
    void indexCollection({ adapterRegistry }, collectionId).catch((error) => {
      log.warn(`indexing ${collectionId} failed: ${error instanceof Error ? error.message : String(error)}`);
    });
    return {
      collectionId,
      started: true,
      note: 'Indexing runs in the background; the collection reports its status.',
    };
  },

  'studio.runtime_status': async ({ adapterRegistry }) => {
    const statuses = await adapterRegistry.getStatuses();
    return {
      statuses: statuses.map((status) => ({
        runtime: status.type,
        connected: status.connected,
        endpoint: status.endpoint,
        modelCount: status.models?.length ?? 0,
        version: status.version,
      })),
    };
  },

  'studio.storage_report': async () => {
    // Measured, not estimated: the same bounded walk the Storage panel's totals use.
    const sources = storageSources().map((source) => {
      const totals = source.exists ? measureDirectory(source.path) : undefined;
      return {
        id: source.id,
        label: source.label,
        exists: source.exists,
        ...(totals ? { files: totals.files, bytes: totals.bytes, truncated: totals.truncated } : {}),
      };
    });
    return { sources };
  },

  'studio.search_activity': async (_deps, input) => {
    const query = (optionalText(input, 'query') ?? '').toLowerCase();
    const limit = Math.max(1, numberOr(input, 'limit', 25));
    const rows = activityRepository
      .list()
      .filter((event) => {
        if (!query) return true;
        return [event.title, event.message, event.type, event.entityType]
          .filter(Boolean)
          .some((field) => String(field).toLowerCase().includes(query));
      })
      // Newest first: a reader asking "what failed?" wants the tail of the log.
      .sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')))
      .slice(0, limit)
      .map((event) => ({
        id: event.id,
        type: event.type,
        title: event.title,
        message: event.message,
        status: event.status,
        createdAt: event.createdAt,
      }));
    return { events: rows, count: rows.length };
  },

  'studio.run_workflow': async ({ runWorkflow }, input) => {
    const workflowId = requiredText(input, 'workflowId');
    const workflow = workflowRepository.list().find((entry) => entry.id === workflowId);
    if (!workflow) throw new Error(`No workflow with id ${workflowId}.`);

    // The one runner, so the run writes its row, its activity and its usage like any other.
    const run = await runWorkflow(workflow, 'manual', input);
    return { runId: run.id, workflowId: workflow.id, status: run.status };
  },
} satisfies Partial<Record<StudioOperation, StudioOperationHandler>>;
/* eslint-enable @typescript-eslint/naming-convention */

/**
 * Every operation, assembled once.
 *
 * The annotation is the check: `Record<StudioOperation, …>` means an operation added to the
 * shared table fails this file's typecheck until it has a handler, which is what keeps a
 * "selectable but inert" operation out of the panel.
 */
const HANDLERS: Record<StudioOperation, StudioOperationHandler> = {
  ...generationHandlers,
  ...resourceHandlers,
  ...studioHandlers,
};

/**
 * Run one studio skill.
 *
 * Answers the operation and its result; throws when the skill names nothing this build can run,
 * or when the handler refuses. The **caller** records the run — this module never does, because
 * it cannot know which surface asked (panel, agent tool, workflow node).
 */
export async function executeStudioSkill(
  skill: Pick<Skill, 'operation'>,
  input: Record<string, unknown> = {},
): Promise<{ operation: StudioOperation; label: string; result: unknown }> {
  if (!installed) {
    throw new Error('The Studio skill executor is not available: the API router has not been created.');
  }

  const operation = skill.operation;
  if (!operation || !isStudioOperation(operation)) {
    throw new Error(
      `This skill names no Studio operation, so there is nothing to run. Pick one of: ${STUDIO_OPERATION_ORDER.join(', ')}.`,
    );
  }

  const result = await HANDLERS[operation](installed, input);
  return { operation, label: studioOperationLabel(operation), result };
}
