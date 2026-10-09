import { createServer } from 'http';
import { createApp } from './app.js';
import { createWebSocketServer } from './websocket/index.js';
import { startTaskScheduler } from './scheduler/index.js';
import { startEmailScheduler } from './scheduler/emailScheduler.js';
import { getCloudAdapterRegistry } from './services/cloudProviderRegistry.js';
import { startAllAccountSync, stopAllAccountSync } from './services/email/index.js';
import { config } from './config.js';
import {
  bindHost,
  lanModeEnabled,
  launchToken,
  launchTokenIsConfigured,
  TRANSPORT_TOKEN_HEADER,
} from './services/transportSecurity.js';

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

// Start server. Loopback only unless LAN mode was opted into — see
// services/transportSecurity.ts; this bind address is a boundary, not a preference.
server.listen(PORT, HOST, () => {
  console.log(`LoFi AI Studio server running on ${HOST}:${PORT}`);
  console.log(`API: http://localhost:${PORT}/api`);
  console.log(`WebSocket: ws://localhost:${PORT}/ws`);

  if (lanModeEnabled()) {
    console.warn(
      'LAN mode is ON: bound to 0.0.0.0 and the host/origin allowlists are relaxed. ' +
        'The launch token is the only boundary — only enable this on a trusted network.'
    );
  }

  // The launcher normally sets LOFIAISTUDIO_LAUNCH_TOKEN and hands the same value
  // to the browser. It is printed only when this process generated its own, so a
  // `curl` user can reach the API without having to guess the token.
  if (!launchTokenIsConfigured()) {
    console.log(`Launch token (generated for this run): ${launchToken()}`);
    console.log(`  send it as the ${TRANSPORT_TOKEN_HEADER} header, or ?launchToken= on /ws`);
  }

  // Live mail: one IMAP IDLE connection per account, with scheduled polling as
  // the fallback. Runs after listen() so a slow mailbox cannot delay the API.
  startAllAccountSync();

  // Attempt to connect to runtimes on startup
  adapterRegistry.connectAll().then(statuses => {
    console.log('Runtime statuses:');
    statuses.forEach(status => {
      console.log(`  - ${status.type}: ${status.connected ? 'connected' : 'disconnected'} (${status.models.length} models)`);
    });
  });
});

// Graceful shutdown: drop the sync timers and the IMAP sockets they hold,
// otherwise an IDLE connection keeps the event loop (and the port) alive.
function shutdown(signal: string) {
  console.log(`${signal} received, shutting down gracefully...`);
  stopAllAccountSync();
  stopScheduler();
  stopEmailScheduler();
  server.close(() => {
    console.log('Server closed');
    process.exit(0);
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

export { app, server, adapterRegistry };