/**
 * Dev launcher: runs the API server and the web dev server together.
 *
 * Deliberately *not* `concurrently`: its children get piped stdio, and in that
 * configuration node-llama-cpp's engine startup (prebuilt-binary validation +
 * loading ~150 MB of native DLLs) was observed to freeze the API server's event
 * loop for minutes on Windows — the server stopped answering HTTP/WebSocket
 * requests, so chats never streamed a single token. Children here inherit this
 * process's stdio (the same setup that works when the server is started on its
 * own), which keeps both logs in the terminal and the server responsive.
 *
 * Usage: `npm run dev` (see the root package.json).
 */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';

/** `[label, npm script]` pairs, started together. */
const TARGETS = [
  ['server', 'dev:server'],
  ['web', 'dev:web'],
];

/**
 * Per-launch transport token.
 *
 * The server requires it on `/api` and `/ws`, and the browser needs the same
 * value, so it is generated once here and handed to both children: the API reads
 * `LOFIAISTUDIO_LAUNCH_TOKEN`, and the web dev server inlines
 * `VITE_LOFI_TRANSPORT_TOKEN` for the client (see `lib/transportToken.ts`). A new
 * token every launch means a stale tab cannot keep talking to a restarted server.
 */
const launchToken = process.env.LOFIAISTUDIO_LAUNCH_TOKEN?.trim() || randomBytes(32).toString('base64url');
console.log(`[launch] transport token: ${launchToken}`);

const children = TARGETS.map(([label, script]) => {
  const child = spawn('npm', ['run', script], {
    stdio: 'inherit',
    shell: true,
    env: {
      ...process.env,
      // Both names carry the same secret: one for the API, one for the browser.
      LOFIAISTUDIO_LAUNCH_TOKEN: launchToken,
      VITE_LOFI_TRANSPORT_TOKEN: launchToken,
    },
  });
  child.on('exit', (code, signal) => {
    console.log(`[${label}] exited (code=${code ?? 'null'}${signal ? `, signal=${signal}` : ''})`);
  });
  child.on('error', (error) => {
    console.error(`[${label}] failed to start:`, error.message);
  });
  return child;
});

let shuttingDown = false;
function shutdownAll() {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (child.exitCode == null) child.kill('SIGINT');
  }
  setTimeout(() => process.exit(0), 500);
}

process.on('SIGINT', shutdownAll);
process.on('SIGTERM', shutdownAll);
