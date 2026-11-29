// First, so `.env` is in `process.env` before `config.ts`, `services/paths.ts` or the store resolve
// anything. Import order is the guarantee: an ESM module's imports evaluate before its body.
import './loadDotEnv.js';
import { createServer } from 'http';
import { createApp } from './app.js';
import { createWebSocketServer } from './websocket/index.js';
import { startTaskScheduler } from './scheduler/index.js';
import { startEmailScheduler } from './scheduler/emailScheduler.js';
import { startSocialScheduler } from './scheduler/socialScheduler.js';
import { startSocialSyncScheduler } from './scheduler/socialSyncScheduler.js';
import { startSocialRetention } from './services/social/socialRetention.js';
import { getCloudAdapterRegistry } from './services/cloudProviderRegistry.js';
import { startAllAccountSync, stopAllAccountSync } from './services/email/index.js';
import { startAllChannelRelays, stopAllChannelRelays } from './services/channels/index.js';
import { config } from './config.js';
import {
  bindHost,
  lanModeEnabled,
  launchToken,
  launchTokenIsConfigured,
  TRANSPORT_TOKEN_HEADER,
} from './services/transportSecurity.js';
import { mobileOrigins } from './services/mobileOrigins.js';
import { createLogger } from './services/logger.js';
import { startUsageRetention } from './services/usage/usageRetention.js';
import { startAgentRunRetention } from './services/agents/agentRunRetention.js';
import { startSkillRunRetention } from './services/skills/skillRunRetention.js';
import { startRuntimeEventRetention } from './services/runtimes/runtimeEventRetention.js';
import { startSupervisedRuntimes, stopSupervisedRuntimes } from './services/runtimes/index.js';
import { stopCraftSessions } from './services/craft/index.js';
import { disposeAll as stopMcpServers } from './services/mcp/mcpHost.js';

const log = createLogger('server');

const PORT = config.port;
const HOST = bindHost();

// Create Express app with middleware, routes, and adapter registry
const { app, adapterRegistry } = createApp();

// Create HTTP server
const server = createServer(app);

// Create WebSocket server for streaming. The cloud adapter registry is shared
// with the REST routes so chat can stream from cloud providers too.
createWebSocketServer(server, adapterRegistry, PORT, getCloudAdapterRegistry());

// Start task scheduler
const stopScheduler = startTaskScheduler(PORT);
// Send "Send later" email when its time comes.
const stopEmailScheduler = startEmailScheduler();
// The Socials queue: publishes what has come due. Its own timer, for the same reason the email
// one has one — a stuck publish must not delay a workflow tick.
const stopSocialScheduler = startSocialScheduler();
// The inbound pass: every fifteen minutes, for the accounts that are due. Its own interval because
// reading a feed is not a deadline, and a slow platform must not delay a post.
const stopSocialSyncScheduler = startSocialSyncScheduler();
// Trims the append-only usage log to the retention window (180 days by default).
const stopUsageRetention = startUsageRetention();
// Trims the append-only agent-run log (90 days by default) and closes any run the
// previous process left `running`.
const stopAgentRunRetention = startAgentRunRetention();
// Trims the append-only skill-run log (90 days by default) — the Skills panel's figures.
const stopSkillRunRetention = startSkillRunRetention();
// Trims the recorded runtime transitions (30 days by default) — the Servers panel's Events
// list and uptime strip.
const stopRuntimeEventRetention = startRuntimeEventRetention();

// The inbound feed (90 days) and the audience snapshots (180). Their own timer with the other
// retention sweeps: the sync pass grows both collections, so something has to shrink them.
const stopSocialRetention = startSocialRetention();

// Start server. Loopback only unless LAN mode was opted into — see
// services/transportSecurity.ts; this bind address is a boundary, not a preference.
server.listen(PORT, HOST, () => {
  log.info(`LoFi AI Studio server running on ${HOST}:${PORT}`);
  log.info(`API: http://localhost:${PORT}/api`);
  log.info(`WebSocket: ws://localhost:${PORT}/ws`);

  if (lanModeEnabled()) {
    log.warn(
      'LAN mode is ON: bound to 0.0.0.0 and the host/origin allowlists are relaxed. ' +
        'The launch token is the only boundary — only enable this on a trusted network.',
    );
  }

  // The native app shell's WebView origins. Printed because a typo in the list is otherwise
  // invisible: the shell is simply refused with a 403 that names its origin.
  const nativeAppOrigins = mobileOrigins();
  log.info(
    nativeAppOrigins.length > 0
      ? `Native app origins: ${nativeAppOrigins.join(', ')}`
      : 'Native app origins: none (set LOFIAISTUDIO_MOBILE_ORIGINS to a scheme://host list, or `none` to keep it off)',
  );

  // The launcher normally sets LOFIAISTUDIO_LAUNCH_TOKEN and hands the same value
  // to the browser. It is printed only when this process generated its own, so a
  // `curl` user can reach the API without having to guess the token.
  //
  // Deliberately `console.log` rather than the logger: this is a terminal hint for
  // whoever started the server, and a secret in the JSON log stream would be
  // shipped to whatever collector the logs end up in.
  if (!launchTokenIsConfigured()) {
    console.log(`Launch token (generated for this run): ${launchToken()}`);
    console.log(`  send it as the ${TRANSPORT_TOKEN_HEADER} header, or ?launchToken= on /ws`);
  }

  // Live mail: one IMAP IDLE connection per account, with scheduled polling as
  // the fallback. Runs after listen() so a slow mailbox cannot delay the API.
  startAllAccountSync();

  // Chat channels: one long-poll loop per enabled channel, for the same reason.
  startAllChannelRelays(adapterRegistry);

  // Attempt to connect to runtimes on startup
  adapterRegistry.connectAll().then((statuses) => {
    log.info('Runtime statuses:');
    statuses.forEach((status) => {
      log.info(
        `  - ${status.type}: ${status.connected ? 'connected' : 'disconnected'} (${status.models.length} models)`,
      );
    });
  });

  // Supervised runtimes: only the services a user configured a launch command *and*
  // auto-start for, and only when `LOFIAISTUDIO_SUPERVISOR` is on. Fire-and-forget — a
  // slow runtime must not delay the API — while `startAutoStart` awaits each one
  // internally, so a service that fails to come up is logged with its reason.
  void startSupervisedRuntimes();
});

// Graceful shutdown: drop the sync timers and the IMAP sockets they hold,
// otherwise an IDLE connection keeps the event loop (and the port) alive.
function shutdown(signal: string) {
  log.info(`${signal} received, shutting down gracefully...`);
  stopAllAccountSync();
  // Aborts any in-flight Telegram long poll, which would otherwise hold the
  // event loop (and the port) open for up to 30 seconds.
  stopAllChannelRelays();
  stopScheduler();
  stopEmailScheduler();
  stopSocialScheduler();
  stopSocialSyncScheduler();
  stopUsageRetention();
  stopAgentRunRetention();
  stopSkillRunRetention();
  stopRuntimeEventRetention();
  stopSocialRetention();
  // Kill anything the supervisor launched, *before* the HTTP server closes: a surviving
  // child keeps its port and the event loop, which is the same reason the sockets above
  // are torn down here. Bounded — each stop has a grace period and then a tree kill.
  stopMcpServers();
  void stopCraftSessions().finally(() =>
    stopSupervisedRuntimes().finally(() => {
      server.close(() => {
        log.info('Server closed');
        process.exit(0);
      });
    }),
  );
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

export { app, server, adapterRegistry };
