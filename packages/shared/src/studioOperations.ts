import type { Modality } from './types/modality.js';

/**
 * The operations a `studio` skill can perform.
 *
 * This table is the **single** statement of what a studio skill can do and what it needs, and
 * three readers share it: the server's validator (a `studio` skill naming an operation outside
 * this union is refused at the write), the executor registry (one handler per row, a total
 * `Record` so a new operation cannot be added without one), and the panel (the editor's picker
 * and the "what does this need" caption).
 *
 * Requirements live here rather than on `Skill` because they are a property of the operation,
 * not of the row: `text.complete` needs a text model whatever the user named the skill, and a
 * second per-row copy of that fact is exactly the kind of dual field this codebase keeps
 * removing (`Skill.usedBy`, `TaskSchedule.agentId`, `settings.defaultParams`).
 *
 * `writes` is not decoration. A studio operation that changes something outside the Studio's
 * own log is offered behind a confirmation in the editor and marked 🔒 in the seeded defaults,
 * which is the convention `docs/context/LoFi AI Studio Default Skills & Workflows.md` sets out.
 */
export type StudioOperation =
  /** One prompt in, one completion out. The workhorse for every `text.*` default. */
  | 'text.complete'
  /** Text or a reference image → images, through the shared dispatch surface. */
  | 'image.generate'
  /** An audio file (a `data:` URL or a path) → text. */
  | 'audio.transcribe'
  /** Text → speech, returned as an audio file reference. */
  | 'voice.speak'
  | 'board.create_task'
  | 'board.update_task'
  | 'calendar.create_event'
  | 'calendar.list'
  | 'inbox.recent'
  | 'channel.post_message'
  | 'knowledge.search'
  | 'knowledge.index_folder'
  | 'studio.runtime_status'
  | 'studio.storage_report'
  | 'studio.search_activity'
  | 'studio.run_workflow';

/**
 * Deferred on purpose: `fs.read_file`, `fs.list_dir`, `fs.write_file` and `fs.move`.
 *
 * They are one extraction away. The workspace path resolution *and its traversal guard* live
 * inside `routes/api/code.ts`, and a second copy of the code that decides whether a path escapes
 * the workspace is exactly the duplication this codebase keeps removing (see
 * `refactor/05-duplication.md` §4 on the source table). They land with that extraction, not
 * before it — a studio operation is either wired to a real service or absent from this table.
 */

/**
 * A connection whose *absence* makes an operation unusable.
 *
 * Distinct from a runtime: an operation can need a model (a runtime plus weights) or a
 * connection (a mailbox, a chat channel, an index). They fail differently, and the panel says
 * which one is missing rather than calling both "unavailable".
 */
export type StudioOperationService = 'inbox' | 'channels' | 'vectors';

export interface StudioOperationMeta {
  /** How the editor and the panel name it. */
  label: string;
  /** One line saying what it does, for the picker and the overview tab. */
  summary: string;
  /** True when it changes something outside the Studio's own log. */
  writes: boolean;
  /** A model it cannot run without, when it needs one. */
  requiresModel?: Modality;
  /** A connection it cannot run without, when it needs one. */
  requiresService?: StudioOperationService;
}

/**
 * Every operation. A total `Record`, so adding a member to {@link StudioOperation} is a compile
 * error here until it is described — and then a compile error in the executor registry until it
 * has a handler. That is the `RUNTIME_SERVICES` / `CLOUD_PROVIDERS` rule.
 */
export const STUDIO_OPERATIONS: Record<StudioOperation, StudioOperationMeta> = {
  'text.complete': {
    label: 'Text completion',
    summary: 'Send one prompt to the selected local text model and return its answer.',
    writes: false,
    requiresModel: 'text',
  },
  'image.generate': {
    label: 'Image generation',
    summary: 'Text to image through whichever image runtime is configured.',
    writes: false,
    requiresModel: 'image',
  },
  'audio.transcribe': {
    label: 'Transcription',
    summary: 'Turn an audio file into text with the configured speech-to-text model.',
    writes: false,
    requiresModel: 'audio',
  },
  'voice.speak': {
    label: 'Speech synthesis',
    summary: 'Speak text with the configured text-to-speech model.',
    writes: false,
    requiresModel: 'audio',
  },
  'board.create_task': {
    label: 'Create a board task',
    summary: 'Add a card to the task board, into the column and priority the input names.',
    writes: true,
  },
  'board.update_task': {
    label: 'Update a board task',
    summary: 'Change one existing card: its column, priority, assignee, labels or due date.',
    writes: true,
  },
  'calendar.create_event': {
    label: 'Create a calendar event',
    summary: 'Add an event to the local calendar.',
    writes: true,
  },
  'calendar.list': {
    label: 'List calendar events',
    summary: 'Read the stored events, so an agent can reason about the schedule.',
    writes: false,
  },
  'inbox.recent': {
    label: 'Recent mail',
    summary: 'Read the most recent messages from the local mail cache.',
    writes: false,
    requiresService: 'inbox',
  },
  'channel.post_message': {
    label: 'Post to a channel',
    summary: 'Send a message through a configured chat channel relay.',
    writes: true,
    requiresService: 'channels',
  },
  'knowledge.search': {
    label: 'Search a vector collection',
    summary: 'Semantic search over an indexed folder, with real scores.',
    writes: false,
    requiresService: 'vectors',
  },
  'knowledge.index_folder': {
    label: 'Index a folder',
    summary: 'Embed a folder into its vector collection so it can be searched.',
    writes: true,
    requiresService: 'vectors',
  },
  'studio.runtime_status': {
    label: 'Runtime status',
    summary: 'Report which runtimes answer, their endpoints and their model counts.',
    writes: false,
  },
  'studio.storage_report': {
    label: 'Storage report',
    summary: 'Report the file and byte totals per storage source.',
    writes: false,
  },
  'studio.search_activity': {
    label: 'Search the activity log',
    summary: 'Search what this Studio did, so an agent can explain a failure.',
    writes: false,
  },
  'studio.run_workflow': {
    label: 'Run a workflow',
    summary: 'Start a saved workflow and return its run record.',
    writes: true,
  },
};

/**
 * How a required service is named in a caption.
 *
 * A separate table rather than a sentence per operation, so the editor, the overview tab and the
 * seeded-skill hints word the same requirement the same way.
 */
const SERVICE_LABELS: Record<StudioOperationService, string> = {
  inbox: 'mail account',
  channels: 'chat channel',
  vectors: 'vector collection',
};

/** Every operation, in table order — what the editor's picker renders. */
export const STUDIO_OPERATION_ORDER: readonly StudioOperation[] = Object.keys(STUDIO_OPERATIONS) as StudioOperation[];

/** True when the value names an operation this build can run. */
export function isStudioOperation(value: unknown): value is StudioOperation {
  // `Object.prototype.hasOwnProperty.call` rather than `Object.hasOwn`: the web workspace
  // compiles against a lib target that does not include ES2022's static form.
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(STUDIO_OPERATIONS, value);
}

/**
 * The label for an operation, or the raw string when it is one this build does not know.
 *
 * Falls back to the stored value rather than to `—`, because a row carrying an operation from a
 * newer build should read as that operation rather than as nothing (`scheduleTrigger`'s rule for
 * a value outside the union).
 */
export function studioOperationLabel(operation: string | undefined): string {
  if (!operation) return '—';
  return isStudioOperation(operation) ? STUDIO_OPERATIONS[operation].label : operation;
}

/**
 * What an operation needs, as one phrase — an empty string when it needs nothing.
 *
 * "Needs" uses the operation's own vocabulary: a model is a runtime plus weights, a service is a
 * connection, and the two are fixed in different places.
 */
export function studioOperationRequirement(operation: StudioOperation): string {
  const meta = STUDIO_OPERATIONS[operation];
  const parts: string[] = [];
  if (meta.requiresModel) parts.push(`a ${meta.requiresModel} model`);
  if (meta.requiresService) parts.push(`a connected ${SERVICE_LABELS[meta.requiresService]}`);
  return parts.join(' and ');
}

/** True when the operation changes something outside the Studio's own log. */
export function studioOperationWrites(operation: StudioOperation | undefined): boolean {
  return Boolean(operation && isStudioOperation(operation) && STUDIO_OPERATIONS[operation].writes);
}
