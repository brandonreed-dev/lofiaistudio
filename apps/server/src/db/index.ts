import { dirname } from 'path';
import { existsSync, readFileSync, renameSync } from 'fs';
import { DatabaseSync } from 'node:sqlite';
import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-sqlite';
import { createLoFiAIStudioProject, LOFIAISTUDIO_PROJECT_ID } from '../seed/lofiaistudio-project.js';
import {
  AI_CLIPS_PROJECT_ID,
  INTERNAL_PROJECT_ID,
  INTERNAL_PROJECT_NAME,
  JAYNE_AGENT_ID,
  JAYNE_AGENT_MODEL,
  JAYNE_AGENT_NAME,
  JAYNE_AGENT_PROMPT,
} from '@lofiaistudio/shared';
import { dbPath, ensureDir, isLocationOverridden, legacyStorePath, outputsDir } from '../services/paths.js';
import { migrateLegacyStore } from '../services/storeMigration.js';
import { collections, runtimeConnections, settings } from './schema.js';
import { applyMigrations } from './migrations.js';
import { createLogger } from '../services/logger.js';

const log = createLogger('db');

/**
 * The Studio store: SQLite via `drizzle-orm/node-sqlite` on Node's built-in
 * `node:sqlite`, replacing the single JSON file. Two problems motivated it:
 *
 *  - **Write amplification.** Every mutation rewrote the entire file — the live
 *    install here had grown to ~30 MB, so each chat message cost a 30 MB write.
 *    A mutation is now one row upsert.
 *  - **Silent data loss.** A corrupt file was caught, logged, and replaced with
 *    an empty database; the next write then overwrote the unreadable file. A
 *    store that cannot be opened is now a hard error and the file is untouched.
 *
 * `dbOperations` keeps the exact shape it had over the JSON store, so no caller
 * changed: it hands back whole collections and callers filter in memory (see
 * `db/schema.ts` for why rows are JSON blobs).
 */

/**
 * Never let the test runner open the real store.
 *
 * Vitest's setup file (`src/test-utils/isolateStore.ts`) pins a temp directory before a test module
 * is imported, which is the normal path. This guard is the backstop: if a future config drops the
 * setup file, or a suite clears the variables, the store fails loudly instead of recording fixture
 * agent runs, activity and usage in the developer's real data.
 */
function isTestRun(): boolean {
  return process.env['VITEST'] === 'true' || process.env['NODE_ENV'] === 'test';
}

if (isTestRun() && !isLocationOverridden()) {
  throw new Error(
    'Refusing to open the default Studio store under the test runner. Set LOFIAISTUDIO_CONFIG_DIR ' +
      '(or LOFIAISTUDIO_DB_DIR) to a temporary directory before importing the store — see ' +
      'src/test-utils/isolateStore.ts.',
  );
}

// The store lives in the per-platform env-paths data dir by default (outside
// `~/.lofiaistudio`); see `services/paths.ts`. The one-time relocation must run
// before anything reads the store, and is a no-op once it has happened, when the
// location was explicitly configured, or on a fresh install.
migrateLegacyStore();

const DB_PATH = dbPath();
ensureDir(dirname(DB_PATH));

function now(): string {
  return new Date().toISOString();
}

/**
 * Open the store.
 *
 * A file that is not a valid SQLite database is a **hard error**. The JSON store
 * caught parse failures and silently started empty, which turned a recoverable
 * problem into data loss. Nothing is written here, so the file is left exactly
 * as it was for the user to inspect or move aside.
 */
function openStore(): DatabaseSync {
  let database: DatabaseSync | undefined;
  try {
    database = new DatabaseSync(DB_PATH);
    // WAL keeps reads non-blocking while writing; NORMAL is the usual
    // durability/performance balance for a single-process local app.
    database.exec('PRAGMA journal_mode = WAL');
    database.exec('PRAGMA synchronous = NORMAL');
    return database;
  } catch (error) {
    // Release the handle: on Windows an open handle keeps the file locked, and a
    // caller that wants to move the bad file aside must be able to.
    try {
      database?.close();
    } catch {
      /* The handle is unusable anyway. */
    }
    throw new Error(
      `Could not open the Studio store at ${DB_PATH} as a SQLite database (${
        error instanceof Error ? error.message : String(error)
      }). The file has been left untouched — move it aside to start with an empty store.`,
    );
  }
}

const sqlite = openStore();
applyMigrations(sqlite, (message) => log.info(message));

const db = drizzle({ client: sqlite });

/** Close the store. Used by tests and by graceful shutdown. */
export function closeDatabase(): void {
  sqlite.close();
}

/**
 * The raw store handle, for a repository that owns its own tables.
 *
 * `dbOperations` is the generic collection API — every entity as one JSON blob, read
 * whole and filtered in memory. The vector index is the first thing that needs the
 * opposite shape (`db/schema.ts` documents why), so it binds prepared statements
 * against its own two tables. This is the only export of the handle, and its one
 * consumer is `services/vectors/vectorRepository.ts`.
 */
export function storeHandle(): DatabaseSync {
  return sqlite;
}

/**
 * Internal store names: the CRUD collections plus the two legacy
 * pseudo-collections (`jobs`, `usageLog`) that predate the generic collection API.
 */
type StoreName = CollectionName | 'jobs' | 'usageLog';

export type CollectionName =
  | 'agents'
  | 'workflows'
  | 'workflowRuns'
  | 'workflowResults'
  | 'workflowVersions'
  | 'skills'
  /**
   * Recorded skill executions (`SkillRun`) — the Skills panel's figures. Append-only,
   * pruned by `services/skills/skillRunRetention`.
   */
  | 'skillRuns'
  /**
   * Published skill snapshots (`SkillVersion`) — the panel's Versions tab and the
   * version badge in its list. Written only by the skills route, and never pruned: a
   * version row exists only because somebody published one.
   */
  | 'skillVersions'
  /**
   * The Kanban board's work items (`Task`). Unrelated to `taskSchedules` — a card has a
   * status, a priority and subtasks, while a schedule has a cron expression.
   */
  | 'tasks'
  /** Cron schedules (`TaskSchedule`) — the Jobs panel. Renamed from `tasks` by migration 0001. */
  | 'taskSchedules'
  | 'calendarEvents'
  | 'calendarSync'
  | 'activity'
  /**
   * Structured generation measurements for the Dashboard (`UsageEvent`). Separate
   * from `activity`, which is the human-facing feed.
   */
  | 'usageEvents'
  /**
   * Recorded agent work (`AgentRun`) — the Agents panel's and the Dashboard's
   * agent-task source. Append-only, pruned by `services/agents/agentRunRetention`.
   *
   * Keep this block free of semicolons — `layering.test.ts` extracts the union with
   * a lazy match and a stray one would cut the list short.
   */
  | 'agentRuns'
  /**
   * Recorded runtime lifecycle transitions (`RuntimeEvent`) — the Servers panel's Events
   * list, its incidents figure and its uptime strip. Append-only, pruned by
   * `services/runtimes/runtimeEventRetention`.
   */
  | 'runtimeEvents'
  | 'projects'
  | 'integrations'
  | 'webhooks'
  | 'chatSessions'
  | 'chatMessages'
  | 'chatFolders'
  | 'cloudProviders'
  | 'downloads'
  | 'inboxAccounts'
  | 'inboxMessages'
  | 'scheduledEmails'
  | 'emailTags'
  | 'channels'
  | 'channelMessages'
  | 'channelApprovals'
  /**
   * A connected social identity (`SocialAccount`) — the Socials panel. Distinct from
   * `channels`: a channel is a conversation with an agent, an account is a broadcast
   * identity with real secrets of its own. See `docs/context/socials.md`.
   */
  | 'socialAccounts'
  /** Posts the Socials panel publishes or queues (`SocialPost`). */
  | 'socialPosts'
  /**
   * Inbound comments, replies, mentions and DMs (`SocialInboundItem`). Append-only and
   * deduped on `(accountId, platformMessageId)`, pruned by
   * `services/social/socialInboxRetention`.
   */
  | 'socialInbox'
  /**
   * Audience snapshots (`SocialMetricsSnapshot`), one per account per capture — the
   * real points the growth chart plots. Pruned by `services/social/socialMetricsRetention`.
   */
  | 'socialMetrics'
  | 'organizations'
  | 'organizationMembers'
  | 'roles'
  | 'users'
  | 'sessions'
  /**
   * Personal API tokens (`ApiToken`) — the Users panel's Tokens list. Hashed at rest, like
   * `sessions`, and revoked rather than deleted so the list can explain what happened.
   */
  | 'apiTokens'
  /**
   * Single-use password-reset tokens (`PasswordResetToken`). Written only by
   * `services/auth/passwordReset`, hashed at rest, and pruned once used or expired.
   */
  | 'passwordResets'
  /**
   * One row per Craft app (`CraftAppConfig`) — the Integrations panel's eighth source. Keyed by
   * the app id rather than generated, because the catalogue is the identity. No migration: a new
   * collection is a new name in this union (the `apiTokens` reasoning), and these rows are as few
   * and as small as sessions.
   */
  | 'craftApps'
  /** Configured stdio MCP servers (`McpServerConfig`) — the generic MCP host. */
  | 'mcpServers';

/** Insert or replace one entity row. */
function upsertRow(name: StoreName, id: string, entity: unknown): void {
  const data = JSON.stringify(entity);
  const updatedAt = now();
  db.insert(collections)
    .values({ name, id, data, updatedAt })
    .onConflictDoUpdate({
      target: [collections.name, collections.id],
      set: { data, updatedAt },
    })
    .run();
}

function upsertSetting(key: string, value: unknown): void {
  const encoded = JSON.stringify(value);
  db.insert(settings)
    .values({ key, value: encoded })
    .onConflictDoUpdate({ target: settings.key, set: { value: encoded } })
    .run();
}

function upsertRuntimeConnection(type: string, value: unknown): void {
  const encoded = JSON.stringify(value);
  db.insert(runtimeConnections)
    .values({ type, value: encoded })
    .onConflictDoUpdate({ target: runtimeConnections.type, set: { value: encoded } })
    .run();
}

/**
 * Collection names the legacy JSON store used that have since been renamed.
 *
 * The import runs **after** migrations (`applyMigrations` is called at module
 * load, the import at the bottom of this file), so a rename migration can never
 * reach a JSON store's rows — they arrive under their old keys. Mapping here is
 * what stops an old `tasks` array (cron schedules) from landing in the
 * collection the Kanban board now owns.
 */
const LEGACY_COLLECTION_ALIASES: Record<string, StoreName> = {
  tasks: 'taskSchedules',
};

function resolveLegacyCollection(name: string): StoreName {
  return LEGACY_COLLECTION_ALIASES[name] ?? (name as StoreName);
}

/**
 * One-time import of the pre-SQLite JSON store.
 *
 * Only runs when the database has no rows yet, so it can never overwrite live
 * data. The JSON file is **renamed, never deleted** (to
 * `<name>.imported-<timestamp>`) so the user keeps a copy and a later start
 * cannot re-import it.
 */
function importLegacyStore(): void {
  const legacyPath = legacyStorePath();
  if (!existsSync(legacyPath)) return;

  const alreadyPopulated = db.select({ id: collections.id }).from(collections).limit(1).all().length > 0;
  if (alreadyPopulated) return;

  const raw = readFileSync(legacyPath, 'utf-8');
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(raw) as Record<string, unknown>;
  } catch (error) {
    throw new Error(
      `The legacy JSON store at ${legacyPath} is not valid JSON (${
        error instanceof Error ? error.message : String(error)
      }). Nothing was imported; repair or move the file and restart.`,
    );
  }

  let rows = 0;
  sqlite.exec('BEGIN');
  try {
    for (const [name, value] of Object.entries(parsed)) {
      if (Array.isArray(value)) {
        for (const entry of value) {
          if (!entry || typeof entry !== 'object') continue;
          const entity = entry as Record<string, unknown>;
          const id = typeof entity.id === 'string' && entity.id ? entity.id : `imported-${rows + 1}`;
          upsertRow(resolveLegacyCollection(name), id, entity);
          rows += 1;
        }
        continue;
      }

      if (value && typeof value === 'object') {
        // `settings` and `runtimeConnections` were plain objects, not arrays.
        for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
          if (name === 'settings') upsertSetting(key, entry);
          else if (name === 'runtimeConnections') upsertRuntimeConnection(key, entry);
          else upsertRow(resolveLegacyCollection(name), key, entry);
          rows += 1;
        }
      }
    }
    sqlite.exec('COMMIT');
  } catch (error) {
    sqlite.exec('ROLLBACK');
    throw new Error(
      `Importing the legacy JSON store failed and was rolled back: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }

  const archivePath = `${legacyPath}.imported-${now().replace(/[:.]/g, '-')}`;
  renameSync(legacyPath, archivePath);
  log.info(`Imported ${rows} rows from ${legacyPath}; the original is kept as ${archivePath}.`);
}

importLegacyStore();

/**
 * Read a whole collection in insertion order.
 *
 * Order is part of the contract — chat messages, activity and the seeded agents
 * are rendered in creation order. Rows carry a monotonic `seq`, and an upsert
 * leaves it alone, so order survives updates.
 */
function readCollection<T>(name: StoreName): T[] {
  return db
    .select({ data: collections.data })
    .from(collections)
    .where(eq(collections.name, name))
    .orderBy(collections.seq)
    .all()
    .map((row) => JSON.parse(row.data) as T);
}

function createJayneAgent(createdAt: string, overrides: Record<string, unknown> = {}) {
  return {
    id: JAYNE_AGENT_ID,
    name: JAYNE_AGENT_NAME,
    role: 'LoFiAI Studio spokesperson',
    model: JAYNE_AGENT_MODEL,
    systemPrompt: JAYNE_AGENT_PROMPT,
    status: 'active',
    project: 'Internal',
    // The id beside the legacy name: the scope filter reads `projectId` first, and a seeded row
    // that says both is what makes the name→id resolver a fallback rather than the only path.
    projectId: INTERNAL_PROJECT_ID,
    avatar: 'J',
    colorA: '#00d4ff',
    colorB: '#7c5cff',
    skillIds: [],
    workflowIds: [],
    runCount: 0,
    capabilities: {
      skillRead: false,
      skillCreate: false,
      skillUpdate: false,
      skillDelete: false,
    },
    createdAt,
    updatedAt: createdAt,
    ...overrides,
  };
}

function createDefaults() {
  const createdAt = now();
  const agents = [createJayneAgent(createdAt)];

  /** Default skills for empty DB only; portability: HTTP skills use reddit.com URL templates (no LoFi AI-specific proxy). */
  const skills = [
    {
      id: 'skill-reddit-subreddit-top',
      name: 'reddit.subreddit_top',
      category: 'Web',
      description:
        'Top posts in a subreddit. Set Reddit window `t`: day (≈1d), week (≈7d), month (≈30d). URL uses `{subreddit}`, `{t}`, `{limit}` — export/import works on any Studio with network access to reddit.com.',
      cost: 'Free',
      enabled: true,
      executionType: 'http' as const,
      method: 'GET' as const,
      endpoint: 'https://www.reddit.com/r/{subreddit}/top.json?limit={limit}&t={t}&raw_json=1',
      runInputDefaults: { subreddit: 'gamedev', t: 'week', limit: 25 },
      /** Seeded by the Studio, which is what the panel's "Custom" tab filters against. */
      source: 'seed' as const,
      configSchema: {
        type: 'object',
        properties: {
          subreddit: { type: 'string' },
          t: { type: 'string', description: 'hour | day | week | month | year | all' },
          limit: { type: 'number' },
        },
      },
      createdAt,
      updatedAt: createdAt,
    },
    {
      id: 'skill-reddit-topic-comments',
      name: 'reddit.topic_comments',
      category: 'Web',
      description:
        'Search Reddit comments by topic (query). Uses `{topic}` and `{limit}` in the public search API — portable across Studio installs.',
      cost: 'Free',
      enabled: true,
      executionType: 'http' as const,
      method: 'GET' as const,
      endpoint: 'https://www.reddit.com/search.json?q={topic}&type=comments&limit={limit}&raw_json=1',
      runInputDefaults: { topic: 'game development', limit: 25 },
      /** Seeded by the Studio, which is what the panel's "Custom" tab filters against. */
      source: 'seed' as const,
      configSchema: {
        type: 'object',
        properties: {
          topic: { type: 'string' },
          limit: { type: 'number' },
        },
      },
      createdAt,
      updatedAt: createdAt,
    },
  ];

  const workflows = [
    {
      id: 'workflow-daily-shorts',
      name: 'Daily Shorts Pipeline',
      description: 'Drafts a short concept, generates thumbnail art, and prepares voiceover copy.',
      project: 'AI Clips',
      projectId: AI_CLIPS_PROJECT_ID,
      category: 'Image',
      enabled: true,
      nodes: [
        {
          id: 'node-trigger',
          type: 'trigger.schedule',
          label: 'Schedule trigger',
          x: 50,
          y: 60,
          config: { cron: '0 6 * * *' },
        },
        {
          id: 'node-text',
          type: 'model.text',
          label: 'LLM concept',
          x: 350,
          y: 140,
          config: { prompt: 'Write a concise AI tools short concept.', temperature: 0.7 },
        },
        {
          id: 'node-image',
          type: 'model.image',
          label: 'Thumbnail image',
          x: 650,
          y: 60,
          config: { prompt: 'A crisp YouTube thumbnail for a local AI tools channel' },
        },
        {
          id: 'node-tts',
          type: 'model.audio.tts',
          label: 'Voiceover draft',
          x: 650,
          y: 240,
          config: { text: 'Local AI Studio generated this voiceover draft.' },
        },
      ],
      edges: [
        { id: 'edge-1', from: 'node-trigger', to: 'node-text' },
        { id: 'edge-2', from: 'node-text', to: 'node-image' },
        { id: 'edge-3', from: 'node-text', to: 'node-tts' },
      ],
      createdAt,
      updatedAt: createdAt,
    },
    {
      id: 'workflow-runtime-check',
      name: 'Runtime Health Check',
      description: 'Records a lightweight local runtime readiness check.',
      project: 'Internal',
      projectId: INTERNAL_PROJECT_ID,
      category: 'General',
      enabled: true,
      nodes: [
        { id: 'node-manual', type: 'trigger.manual', label: 'Manual trigger', x: 80, y: 120, config: {} },
        {
          id: 'node-note',
          type: 'output.note',
          label: 'Health note',
          x: 380,
          y: 120,
          config: { note: 'Runtime hub checked.' },
        },
      ],
      edges: [{ id: 'edge-health', from: 'node-manual', to: 'node-note' }],
      createdAt,
      updatedAt: createdAt,
    },
  ];

  const taskSchedules = [
    {
      id: 'task-daily-shorts',
      name: 'Daily Shorts Pipeline',
      workflowId: 'workflow-daily-shorts',
      agentId: JAYNE_AGENT_ID,
      cron: '0 6 * * *',
      // A fresh install has no models yet, so an enabled pipeline here would call runtimes
      // that do not exist and write failures into the Dashboard/Activity figures. The row is
      // kept as an example and can be switched on once the user has models.
      enabled: false,
      nextRunAt: new Date(Date.now() + 14 * 60 * 1000).toISOString(),
      createdAt,
      updatedAt: createdAt,
    },
    {
      id: 'task-runtime-check',
      name: 'Runtime check',
      workflowId: 'workflow-runtime-check',
      cron: '*/30 * * * *',
      // Same rule: nothing runs on a schedule until the user turns it on. The old seed also
      // stamped `lastStatus: 'completed'`, which made the Jobs panel claim a run that never
      // happened.
      enabled: false,
      nextRunAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
      createdAt,
      updatedAt: createdAt,
    },
  ];

  const projects = [
    {
      id: AI_CLIPS_PROJECT_ID,
      name: 'AI Clips',
      description: 'Short-form content powered by local models.',
      status: 'active',
      createdAt,
      updatedAt: createdAt,
    },
    {
      id: INTERNAL_PROJECT_ID,
      name: INTERNAL_PROJECT_NAME,
      description: 'Workspace automation and runtime checks.',
      status: 'active',
      // The two ids the shared scope rules and the storage/code source tables name are the Studio's
      // built-ins; `ensureBuiltInProjects` guarantees them on an install that predates this seed.
      builtIn: true,
      createdAt,
      updatedAt: createdAt,
    },
    createLoFiAIStudioProject(createdAt),
  ];

  const integrations = [
    {
      id: 'integration-comfyui',
      name: 'ComfyUI',
      category: 'Runtime',
      status: 'connected',
      createdAt,
      updatedAt: createdAt,
    },
    {
      id: 'integration-ollama',
      name: 'Ollama',
      category: 'Runtime',
      status: 'connected',
      createdAt,
      updatedAt: createdAt,
    },
    {
      id: 'integration-qwen3',
      name: 'Qwen3 Audio Wrapper',
      category: 'Runtime',
      status: 'connected',
      createdAt,
      updatedAt: createdAt,
    },
  ];

  /**
   * No activity rows are seeded.
   *
   * The two rows that used to live here ("MVP workspace initialized" and "Runtime hub ready")
   * were not events — nothing happened — and they inflated the Activity log and Dashboard on a
   * fresh install. The first real event is the first thing the user does.
   */
  const activity: unknown[] = [];

  return { agents, skills, workflows, taskSchedules, projects, integrations, activity };
}

const DEFAULT_CAPABILITIES = {
  skillRead: false,
  skillCreate: false,
  skillUpdate: false,
  skillDelete: false,
  projectRead: false,
  projectWrite: false,
};

// Initialize database with default settings
export function initializeDatabase(): void {
  const defaultSettings = {
    runtimes: {
      ollama: 'http://localhost:11434',
      comfyui: 'http://localhost:8188',
      unsloth: 'http://localhost:8888',
      unslothApiKey: '',
      qwen3Audio: 'http://localhost:8001',
    },
    outputDir: outputsDir(),
    // Dark is the Studio's default (the shell hydrates this value on boot).
    theme: 'dark',
    cloudProviders: [],
  };

  // Initialize settings if not present
  if (!dbOperations.getSetting('app')) {
    dbOperations.setSetting('app', defaultSettings);
  }

  const defaults = createDefaults();
  for (const [name, seedRows] of Object.entries(defaults) as [CollectionName, Record<string, unknown>[]][]) {
    if (readCollection(name).length === 0) {
      dbOperations.setCollection(name, seedRows);
    }
  }

  const agents = dbOperations.getCollection<Record<string, unknown>>('agents');
  const existingJayne = agents.find((agent) => agent.id === JAYNE_AGENT_ID);
  if (!existingJayne) {
    dbOperations.setCollection('agents', [createJayneAgent(now()), ...agents]);
  } else if (!('systemPrompt' in existingJayne) || !Array.isArray(existingJayne.skillIds)) {
    dbOperations.setCollection(
      'agents',
      agents.map((agent) => (agent.id === JAYNE_AGENT_ID ? createJayneAgent(now(), agent) : agent)),
    );
  }

  // Migration: ensure all agents have capabilities field with all keys
  const currentAgents = dbOperations.getCollection<Record<string, unknown>>('agents');
  const agentsNeedCapabilities = currentAgents.some(
    (agent) => !agent.capabilities || typeof agent.capabilities !== 'object',
  );
  if (agentsNeedCapabilities) {
    dbOperations.setCollection(
      'agents',
      currentAgents.map((agent) => ({
        ...agent,
        capabilities:
          agent.capabilities && typeof agent.capabilities === 'object'
            ? agent.capabilities
            : { ...DEFAULT_CAPABILITIES },
      })),
    );
  } else {
    // Migration: backfill projectRead/projectWrite on agents with older capabilities
    const agentsNeedProjectCaps = currentAgents.some(
      (agent) =>
        agent.capabilities &&
        typeof agent.capabilities === 'object' &&
        ((agent.capabilities as Record<string, unknown>).projectRead === undefined ||
          (agent.capabilities as Record<string, unknown>).projectWrite === undefined),
    );
    if (agentsNeedProjectCaps) {
      dbOperations.setCollection(
        'agents',
        currentAgents.map((agent) => {
          if (!agent.capabilities || typeof agent.capabilities !== 'object') return agent;
          const caps = agent.capabilities as Record<string, unknown>;
          return {
            ...agent,
            capabilities: {
              skillRead: caps.skillRead ?? false,
              skillCreate: caps.skillCreate ?? false,
              skillUpdate: caps.skillUpdate ?? false,
              skillDelete: caps.skillDelete ?? false,
              projectRead: caps.projectRead ?? false,
              projectWrite: caps.projectWrite ?? false,
            },
          };
        }),
      );
    }
  }

  const workflows = dbOperations.getCollection<Record<string, unknown>>('workflows');
  const missingWorkflowCategories = workflows.some((workflow) => !workflow.category);
  if (missingWorkflowCategories) {
    dbOperations.setCollection(
      'workflows',
      workflows.map((workflow) => ({
        ...workflow,
        category: typeof workflow.category === 'string' && workflow.category.trim() ? workflow.category : 'General',
      })),
    );
  }

  // Migration: ensure the LoFi AI Studio self-referential project exists
  const projects = dbOperations.getCollection<Record<string, unknown>>('projects');
  const existingLsProject = projects.find((p) => p.id === LOFIAISTUDIO_PROJECT_ID);
  if (!existingLsProject) {
    dbOperations.setCollection('projects', [
      ...projects,
      createLoFiAIStudioProject(now()) as unknown as Record<string, unknown>,
    ]);
    log.info('Seeded Lofi AI Studio self-referential project.');
  } else if (
    !existingLsProject.nodes ||
    !Array.isArray(existingLsProject.nodes) ||
    existingLsProject.nodes.length === 0
  ) {
    // Migration: backfill nodes/edges for upgraded databases that had the old empty project
    const fresh = createLoFiAIStudioProject(now()) as unknown as Record<string, unknown>;
    dbOperations.setCollection(
      'projects',
      projects.map((project) =>
        project.id === LOFIAISTUDIO_PROJECT_ID
          ? { ...existingLsProject, nodes: fresh.nodes, edges: fresh.edges }
          : project,
      ),
    );
  }

  // Ensure output directory exists
  const outputDir = defaultSettings.outputDir;
  ensureDir(outputDir);

  log.info(`Database initialized at: ${DB_PATH}`);
}

/** Delete every row of a collection. */
function deleteCollection(name: StoreName): void {
  db.delete(collections).where(eq(collections.name, name)).run();
}

/** Replace a collection's rows with `items`, atomically. */
function replaceCollection(name: StoreName, items: Record<string, unknown>[]): void {
  sqlite.exec('BEGIN');
  try {
    deleteCollection(name);
    for (const [index, item] of items.entries()) {
      const id = typeof item?.id === 'string' && item.id ? item.id : `${name}-${index}`;
      upsertRow(name, id, item);
    }
    sqlite.exec('COMMIT');
  } catch (error) {
    sqlite.exec('ROLLBACK');
    throw error;
  }
}

function readSetting<T>(key: string): T | undefined {
  const row = db.select({ value: settings.value }).from(settings).where(eq(settings.key, key)).get();
  return row ? (JSON.parse(row.value) as T) : undefined;
}

function readRuntimeConnection(type: string): unknown {
  const row = db
    .select({ value: runtimeConnections.value })
    .from(runtimeConnections)
    .where(eq(runtimeConnections.type, type))
    .get();
  return row ? JSON.parse(row.value) : undefined;
}

/**
 * Store operations.
 *
 * The shape is deliberately identical to the JSON-store version so no caller had
 * to change. One behavioural difference matters: a returned collection is a
 * **copy** parsed from rows, not the live array. Code that mutated the returned
 * array in place and relied on a later write to persist it must now call
 * `setCollection` / `updateInCollection` explicitly (the email services did this
 * and were updated in the same change).
 */
export const dbOperations = {
  // Settings
  getSetting: readSetting,

  setSetting: (key: string, value: unknown): void => {
    upsertSetting(key, value);
  },

  // Jobs (legacy pseudo-collection)
  getJobs: () => readCollection<Record<string, unknown>>('jobs'),

  addJob: (job: Record<string, unknown>) => {
    upsertRow('jobs', String(job.id), job);
  },

  updateJob: (id: string, updates: Record<string, unknown>) => {
    const existing = readCollection<Record<string, unknown>>('jobs').find((job) => job.id === id);
    if (existing) upsertRow('jobs', id, { ...existing, ...updates });
  },

  // Chat sessions
  getChatSessions: () => readCollection<Record<string, unknown>>('chatSessions'),

  addChatSession: (session: Record<string, unknown>) => {
    upsertRow('chatSessions', String(session.id), session);
  },

  // Chat messages
  getChatMessages: (sessionId: string) =>
    readCollection<Record<string, unknown>>('chatMessages').filter((m) => m.sessionId === sessionId),

  addChatMessage: (message: Record<string, unknown>) => {
    upsertRow('chatMessages', String(message.id), message);
  },

  // Runtime connections
  getRuntimeConnection: (type: string) => readRuntimeConnection(type),

  setRuntimeConnection: (type: string, connection: unknown) => {
    upsertRuntimeConnection(type, connection);
  },

  // Usage log (legacy pseudo-collection)
  addUsageLog: (entry: unknown) => {
    const record = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
    const id =
      typeof record.id === 'string' && record.id
        ? record.id
        : `usage-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    upsertRow('usageLog', id, entry);
  },

  getUsageLog: () => readCollection<Record<string, unknown>>('usageLog'),

  // Generic collections
  getCollection: <T = Record<string, unknown>>(name: CollectionName): T[] => readCollection<T>(name),

  setCollection: (name: CollectionName, items: Record<string, unknown>[]): void => {
    replaceCollection(name, items);
  },

  addToCollection: <T extends { id: string }>(name: CollectionName, item: T): T => {
    upsertRow(name, item.id, item);
    return item;
  },

  updateInCollection: <T extends { id: string }>(
    name: CollectionName,
    id: string,
    updates: Partial<T>,
  ): T | undefined => {
    const existing = readCollection<Record<string, unknown>>(name).find((item) => item.id === id);
    if (!existing) return undefined;
    const updated = { ...existing, ...(updates as Record<string, unknown>), id } as unknown as T;
    upsertRow(name, id, updated);
    return updated;
  },

  deleteFromCollection: (name: CollectionName, id: string): boolean => {
    const result = db
      .delete(collections)
      .where(and(eq(collections.name, name), eq(collections.id, id)))
      .run();
    return Number(result.changes ?? 0) > 0;
  },
};
