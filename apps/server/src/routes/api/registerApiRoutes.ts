import type { ApiRouterContext } from './context.js';
import { emitJobEvent } from '../../services/jobs/jobEvents.js';
import { createRuntimesRouter } from './runtimes.js';
import { createModelsRouter } from './models.js';
import { createProvidersRouter } from './providers.js';
import { createTextRouter } from './text.js';
import { createImageRouter } from './image.js';
import { createVideoRouter } from './video.js';
import { createModel3DRouter } from './model3d.js';
import { createAudioRouter, createAudioLegacyRouter } from './audio.js';
import { createResponsesRouter } from './responses.js';
import { createActivityRouter } from './activity.js';
import { createDashboardRouter } from './dashboard.js';
import { createSystemRouter } from './system.js';
import { createInboxRouter } from './inbox.js';
import { createChannelsRouter } from './channels.js';
import { createSettingsRouter } from './settings.js';
import { createAgentsRouter } from './agents.js';
import { createAgentRunsRouter } from './agentRuns.js';
import { createSkillsRouter } from './skills.js';
import { createSkillRunsRouter } from './skillRuns.js';
import { createSkillVersionsRouter } from './skillVersions.js';
import { createTaskSchedulesRouter } from './taskSchedules.js';
import { createTasksRouter } from './tasks.js';
import { createCalendarRouter } from './calendar.js';
import { createSeedRouter } from './seed.js';
import { createProjectsRouter } from './projects.js';
import { createIntegrationsRouter } from './integrations.js';
import { createCraftRouter } from './craft.js';
import { createWebhooksRouter } from './webhooks.js';
import { createVectorsRouter } from './vectors.js';
import { createSocialRouter } from './social.js';
import { createMcpRouter } from './mcp.js';
import { createLicenseRouter } from './license.js';
import { createWorkflowsRouter, createWorkflowHistoryRouters } from './workflows.js';

/**
 * Composes the API surface from extracted router factories.
 *
 * This function is the composition root for all API routes. Each route group
 * lives in its own module (e.g. `runtimes.ts`, `models.ts`, `text.ts`) with a
 * `createXxxRouter()` factory that returns an Express Router. This function
 * mounts those routers on the shared `router` at the appropriate prefixes.
 *
 * The extracted routers are mounted in registration order. Because each
 * router handles a distinct prefix, there are no shadowing concerns.
 *
 * @param context - Shared context (router, adapterRegistry, helpers, etc.)
 * @param options - Optional overrides (e.g. `loadShared` for tests)
 */
export function registerApiRoutes(
  context: ApiRouterContext,
  options?: {
    loadShared?: () => Promise<any>;
  },
): void {
  const { router, adapterRegistry, cloudAdapterRegistry, runWorkflow } = context;
  const loadShared = options?.loadShared ?? (async () => await import('@lofiaistudio/shared'));

  // ── Runtime & model management ──────────────────────────────────────
  router.use('/runtimes', createRuntimesRouter({ adapterRegistry }));
  // Provider directory: one unified list of local runtimes + cloud providers,
  // used by the panels' Provider selectors.
  router.use('/providers', createProvidersRouter({ adapterRegistry, cloudAdapterRegistry }));
  router.use('/models', createModelsRouter({ adapterRegistry }));

  // ── Generation routes (text, image, video, 3D) ──────────────────────
  router.use('/text', createTextRouter({ adapterRegistry, cloudAdapterRegistry, loadShared }));
  router.use('/responses', createResponsesRouter({ adapterRegistry, cloudAdapterRegistry }));
  router.use('/image', createImageRouter({ adapterRegistry, cloudAdapterRegistry, loadShared }));
  router.use('/video', createVideoRouter({ adapterRegistry, cloudAdapterRegistry, loadShared }));
  router.use('/3d', createModel3DRouter({ adapterRegistry, loadShared }));
  router.use('/audio', createAudioRouter({ adapterRegistry, cloudAdapterRegistry }));

  // ── Orchestration (agents, workflows, skills, tasks, etc.) ──────────
  router.use('/agents', createAgentsRouter({ adapterRegistry }));
  // Recorded agent work: read the log, stop an in-flight run. Written by the
  // recorder, never by a client — see services/agents/agentRunRecorder.ts.
  router.use('/agentRuns', createAgentRunsRouter());
  router.use('/workflows', createWorkflowsRouter({ runWorkflow }));
  router.use('/skills', createSkillsRouter({ runWorkflow }));
  // Recorded skill executions: the Skills panel's figures. Written by the recorder, never
  // by a client — see services/skills/skillRunRecorder.ts.
  router.use('/skillRuns', createSkillRunsRouter());
  // Published skill snapshots: the Versions tab and the version badge. Written by the
  // skills route, never by a client.
  router.use('/skillVersions', createSkillVersionsRouter());
  router.use('/taskSchedules', createTaskSchedulesRouter({ adapterRegistry, runWorkflow }));
  // The Kanban board's cards. A different domain from the schedules above.
  router.use('/tasks', createTasksRouter());
  router.use('/calendarEvents', createCalendarRouter());
  // What the shipped default bundle did on the last boot (imported / updated / left alone /
  // skipped). Written by the boot pass, read here — see seed/importer.ts.
  router.use('/seed', createSeedRouter());
  router.use('/projects', createProjectsRouter());
  router.use('/integrations', createIntegrationsRouter());
  // The Craft suite: an MCP client host. Every route answers 503 while `LOFIAISTUDIO_CRAFT` is off,
  // except `GET /craft/apps`, which reports the flag in its body so the panel can say why.
  router.use('/craft', createCraftRouter());
  // Generic stdio MCP servers: CRUD, connect/disconnect and tool listing/calling.
  router.use('/mcp/servers', createMcpRouter());
  router.use('/webhooks', createWebhooksRouter({ runWorkflow, emit: emitJobEvent }));

  // ── Read-only / observability ────────────────────────────────────────
  router.use('/activity', createActivityRouter());
  router.use('/dashboard', createDashboardRouter({ adapterRegistry }));
  router.use('/system', createSystemRouter());
  // The build's own licence, read from the repository root. Reported, never stored — the
  // panel must not carry a hand-copied MIT text (see docs/license.md).
  router.use('/license', createLicenseRouter());
  // The vector index: real collections on one local engine, embedded through the
  // runtime's own embeddings endpoint. See docs/storage.md.
  router.use('/vectors', createVectorsRouter({ adapterRegistry }));
  router.use('/workflow-results', createWorkflowHistoryRouters().resultsRouter);
  router.use('/workflow-runs', createWorkflowHistoryRouters().runsRouter);

  // ── Inbox, socials & settings ───────────────────────────────────────
  router.use('/inbox', createInboxRouter());
  router.use('/channels', createChannelsRouter());
  // Connected social identities and (from the publishing pass) their posts and feed.
  // Separate from `/channels`: a channel is a conversation with an agent, a social
  // account is a broadcast identity — see docs/context/socials.md.
  router.use('/social', createSocialRouter());
  router.use('/settings', createSettingsRouter());

  // ── Legacy top-level STT/TTS (backward-compatible) ──────────────────
  // These must live at the root level (`/api/stt`, `/api/tts`), not under `/audio`.
  router.use('/', createAudioLegacyRouter({ adapterRegistry, cloudAdapterRegistry }));
}

// NOTE: `/users` and `/organizations` routes (with owner/admin auth guards)
// live in their own modules — `api/users.ts` and `api/organizations.ts` — and
// are mounted by `createApiRouter` (v0.2.0 routing refactor).

// NOTE: `/code/*` workspace routes were extracted to `routes/api/code.ts`
// in the v0.2.0 routing refactor and are mounted by `createApiRouter`.
