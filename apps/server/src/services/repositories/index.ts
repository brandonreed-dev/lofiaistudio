import type {
  ActivityEvent,
  Agent,
  AgentRun,
  AppSettings,
  CalendarEvent,
  CalendarSyncState,
  ChatFolder,
  ChatMessage,
  ChatSession,
  Channel,
  ChannelApproval,
  ChannelMessage,
  CloudProviderConfig,
  CraftAppConfig,
  McpServerConfig,
  EmailAccountConfig,
  Integration,
  InboxMessage,
  ModelDownloadJob,
  Organization,
  OrganizationMember,
  Project,
  RoleDefinition,
  RuntimeEvent,
  ScheduledEmail,
  SocialAccount,
  SocialInboundItem,
  SocialMetricsSnapshot,
  SocialPost,
  Skill,
  SkillRun,
  SkillVersion,
  Task,
  TaskSchedule,
  UsageEvent,
  User,
  UserSession,
  ApiToken,
  PasswordResetToken,
  Webhook,
  Workflow,
  WorkflowResult,
  WorkflowRun,
  WorkflowVersion,
} from '@lofiaistudio/shared';
import { dbOperations } from '../../db/index.js';
import { collectionRepository } from './collection.js';

export { collectionRepository } from './collection.js';
export type { CollectionRepository } from './collection.js';

/**
 * Every repository the server uses, mapped once from domain name to store
 * collection. This is the **only** module that should know a collection name;
 * routes, services, agent tools, the WebSocket layer and the scheduler import
 * from here (enforced by `repositories/layering.test.ts`).
 */

// ── Orchestration ──

export const agentRepository = collectionRepository<Agent>('agents');
export const workflowRepository = collectionRepository<Workflow>('workflows');
export const workflowRunRepository = collectionRepository<WorkflowRun>('workflowRuns');
export const workflowResultRepository = collectionRepository<WorkflowResult>('workflowResults');
export const workflowVersionRepository = collectionRepository<WorkflowVersion>('workflowVersions');
export const skillRepository = collectionRepository<Skill>('skills');
/**
 * Recorded skill executions (`SkillRun`) — the Skills panel's figures. Written only by
 * `services/skills/skillRunRecorder`, never by a client, and pruned by
 * `services/skills/skillRunRetention`.
 */
export const skillRunRepository = collectionRepository<SkillRun>('skillRuns');
/**
 * Published skill snapshots (`SkillVersion`) — the panel's Versions tab. Written only
 * by the skills route's version endpoints.
 */
export const skillVersionRepository = collectionRepository<SkillVersion>('skillVersions');
/**
 * Cron schedules — the Jobs panel. Renamed from `tasks` by migration 0001, so the
 * `tasks` collection could become the Kanban board (`taskRepository` below).
 */
export const taskScheduleRepository = collectionRepository<TaskSchedule>('taskSchedules');
/** Kanban board cards (`Task`) — the Tasks panel. Unrelated to the schedules above. */
export const taskRepository = collectionRepository<Task>('tasks');
export const calendarEventRepository = collectionRepository<CalendarEvent>('calendarEvents');
/** Per-account calendar-sync state (one row per account). */
export const calendarSyncRepository = collectionRepository<CalendarSyncState>('calendarSync');
export const projectRepository = collectionRepository<Project>('projects');
export const integrationRepository = collectionRepository<Integration>('integrations');
export const webhookRepository = collectionRepository<Webhook>('webhooks');
export const activityRepository = collectionRepository<ActivityEvent>('activity');
/** Structured generation measurements — the Dashboard's analytics source. */
export const usageEventRepository = collectionRepository<UsageEvent>('usageEvents');
/**
 * Recorded agent work (`AgentRun`) — the Agents panel's figures and the
 * Dashboard's agent-task card. Written only by `services/agents/agentRunRecorder`,
 * never by a client.
 */
export const agentRunRepository = collectionRepository<AgentRun>('agentRuns');
/**
 * Recorded runtime lifecycle transitions (`RuntimeEvent`) — the Servers panel's Events
 * list, its incidents figure and its uptime strip. Written by
 * `services/runtimes/runtimeEventRecorder`, never by a client; pruned by
 * `services/runtimes/runtimeEventRetention`.
 */
export const runtimeEventRepository = collectionRepository<RuntimeEvent>('runtimeEvents');

// ── Chat ──

/** A stored message carries the session it belongs to; the shared type does not. */
export type StoredChatMessage = ChatMessage & { sessionId: string };

export const chatSessionRepository = collectionRepository<ChatSession>('chatSessions');
export const chatMessageRepository = collectionRepository<StoredChatMessage>('chatMessages');
export const chatFolderRepository = collectionRepository<ChatFolder>('chatFolders');

/** Session/message helpers, so callers never filter a collection by hand. */
export const chatRepository = {
  listSessions: () => chatSessionRepository.list(),
  addSession: (session: ChatSession) => chatSessionRepository.add(session),
  listMessagesForSession: (sessionId: string) =>
    chatMessageRepository.list().filter((message) => message.sessionId === sessionId),
  addMessage: (message: StoredChatMessage) => chatMessageRepository.add(message),
};

// ── Models & runtimes ──

export const downloadRepository = collectionRepository<ModelDownloadJob>('downloads');
export const cloudProviderRepository = collectionRepository<CloudProviderConfig>('cloudProviders');

// ── Inbox ──

export const inboxAccountRepository = collectionRepository<EmailAccountConfig>('inboxAccounts');
export const inboxMessageRepository = collectionRepository<InboxMessage>('inboxMessages');
export const scheduledEmailRepository = collectionRepository<ScheduledEmail>('scheduledEmails');
/** Writing-style rows: loose objects, no id (see `EmailAIService`). */
export const emailTagRepository = collectionRepository<Record<string, unknown>>('emailTags');

// ── Channels ──

/** Configured chat channels (one bot connection each). */
export const channelRepository = collectionRepository<Channel>('channels');
/** Channel transcripts; also the agent's rolling memory per channel. */
export const channelMessageRepository = collectionRepository<ChannelMessage>('channelMessages');
/** Drafted replies held for approval (`behavior: 'approval'`). */
export const channelApprovalRepository = collectionRepository<ChannelApproval>('channelApprovals');

// ── Socials ──

/**
 * Connected social identities. The Socials panel's accounts — **not** chat channels.
 *
 * Secrets on these rows are AES-256-GCM at rest, and `socialAccountService` masks them
 * on every read: a route must never hand a row straight to the wire.
 */
export const socialAccountRepository = collectionRepository<SocialAccount>('socialAccounts');
/** Posts the Socials panel publishes or queues. */
export const socialPostRepository = collectionRepository<SocialPost>('socialPosts');
/** Inbound audience items — the unified feed. */
export const socialInboundRepository = collectionRepository<SocialInboundItem>('socialInbox');
/** Audience snapshots, one per account per capture. */
export const socialMetricsRepository = collectionRepository<SocialMetricsSnapshot>('socialMetrics');

// ── Craft suite (MCP client host) ──

/**
 * One row per Craft app, keyed by the app id (`craftApps`).
 *
 * The catalogue is the identity — `CRAFT_APPS` in `packages/shared/src/craftApps.ts` — so there is
 * no `newId()` here: a second PhotoCraft row would be a second session for one app.
 */
export const craftAppRepository = collectionRepository<CraftAppConfig>('craftApps');
export const mcpServerRepository = collectionRepository<McpServerConfig>('mcpServers');

// ── Accounts ──

/** A stored user record: the wire shape plus local-auth credentials. */
export type StoredUser = User & {
  passwordHash?: string;
  /** Consecutive failed sign-ins; reset on success and when a lock is set. */
  failedLoginAttempts?: number;
};

export const userRepository = collectionRepository<StoredUser>('users');
export const sessionRepository = collectionRepository<UserSession>('sessions');
/**
 * Personal API tokens (`lofi_…`).
 *
 * A collection, not a columnar table: tokens are as few and as small as sessions, and there is no
 * query by column — `getApiTokenByToken` hashes the presented value and filters in memory, exactly
 * as `getSessionByToken` does. The vector index needed real tables (large rows, queried by
 * collection); this does not.
 */
export const apiTokenRepository = collectionRepository<ApiToken>('apiTokens');
/** Single-use password-reset tokens, hashed at rest. */
export const passwordResetRepository = collectionRepository<PasswordResetToken>('passwordResets');
export const organizationRepository = collectionRepository<Organization>('organizations');
export const organizationMemberRepository = collectionRepository<OrganizationMember>('organizationMembers');
/**
 * Role definitions — the permission matrix the Users panel's Roles tab edits.
 * Seeded with the four built-ins by `routes/api/roles.ts` on first read.
 */
export const roleRepository = collectionRepository<RoleDefinition>('roles');

// ── Settings & runtime state ──

/** The `app` settings record (the one the Settings panel edits). */
export const appSettingsRepository = {
  get: () => dbOperations.getSetting<AppSettings>('app'),
  save: (settings: AppSettings) => dbOperations.setSetting('app', settings),
};

/** Arbitrary keyed settings (`auth.enabled`, `huggingface.token`, …). */
export const settingsRepository = {
  get: <T>(key: string): T | undefined => dbOperations.getSetting<T>(key),
  set: (key: string, value: unknown): void => dbOperations.setSetting(key, value),
};

export const runtimeConnectionRepository = {
  get: (type: string) => dbOperations.getRuntimeConnection(type),
  set: (type: string, connection: unknown): void => dbOperations.setRuntimeConnection(type, connection),
};

// ── Legacy pseudo-collections ──

export const jobRepository = {
  list: () => dbOperations.getJobs(),
  add: (job: Record<string, unknown>) => dbOperations.addJob(job),
  update: (id: string, patch: Record<string, unknown>) => dbOperations.updateJob(id, patch),
};

export const usageLogRepository = {
  list: () => dbOperations.getUsageLog(),
  add: (entry: Record<string, unknown>) => dbOperations.addUsageLog(entry),
};
