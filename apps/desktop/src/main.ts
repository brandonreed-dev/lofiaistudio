import { app, BrowserWindow, ipcMain, session, utilityProcess } from 'electron';
import { join } from 'node:path';
import { mintToken } from './token';
import { bundleDir, licenseFile, portFrom, serverEntry, webDir } from './paths';
import { webPreferences } from './webPreferences';
import { launchServer, type LaunchDeps, type LaunchOutcome } from './launcher';

/** The IPC channel the sandboxed preload asks for the per-launch token on. */
const TOKEN_CHANNEL = 'lofi:transport-token';

/** Set once the server is up, so `before-quit` can forward SIGTERM to it. */
let stopServer: (() => void) | undefined;

async function boot(): Promise<void> {
  // A second instance would fight the first for the loopback port. The server
  // binds 127.0.0.1:<port>, so one instance owns it and the others must yield.
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }

  const port = portFrom(process.env);
  const token = mintToken();
  const resourcesPath = app.isPackaged ? process.resourcesPath : undefined;
  const entry = serverEntry(__dirname, resourcesPath);

  // The renderer receives the token synchronously over IPC at preload time, so
  // the page's first request already carries it. It is never written to disk.
  ipcMain.on(TOKEN_CHANNEL, (event) => {
    event.returnValue = token;
  });

  const env: NodeJS.ProcessEnv = { ...process.env, LOFIAISTUDIO_LAUNCH_TOKEN: token };
  if (resourcesPath) {
    // In the packaged layout these live *beside* the server, not above it, so
    // the server's walk-up resolution cannot find them — point at them here.
    const web = webDir(resourcesPath);
    const bundle = bundleDir(resourcesPath);
    const licence = licenseFile(resourcesPath);
    if (web) env.LOFIAISTUDIO_WEB_DIR = web;
    if (bundle) env.LOFIAISTUDIO_BUNDLE_DIR = bundle;
    if (licence) env.LOFIAISTUDIO_LICENSE_FILE = licence;
  }

  const deps: LaunchDeps = {
    start: (entryPath, childEnv) => {
      const child = utilityProcess.fork(entryPath, [], {
        env: childEnv,
        serviceName: 'lofiaistudio-server',
        // Inherit stdio so the server's logs reach the terminal (the dev.mjs
        // observation: piped stdio froze the engine during llama.cpp startup).
        stdio: 'inherit',
      });
      child.on('exit', () => app.quit());
      return { kill: () => child.kill() };
    },
    isHealthy: async (url) => {
      try {
        const res = await fetch(url);
        return res.ok;
      } catch {
        return false;
      }
    },
    now: () => Date.now(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  };

  const outcome: LaunchOutcome = await launchServer(deps, entry, port, env);
  stopServer = outcome.stop;

  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    webPreferences: webPreferences(join(__dirname, 'preload.js')),
  });

  // The window may only load the app's own loopback origin. External links are
  // refused outright, and the permission handler denies everything — a
  // local-first dashboard asks for no OS permission.
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(outcome.url)) event.preventDefault();
  });
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));

  await window.loadURL(outcome.url);
}

void app.whenReady().then(boot);

app.on('window-all-closed', () => {
  // On macOS the convention is to keep the app alive after the last window
  // closes; the lifecycle refinement (recreate-on-activate) is a Phase 3 item.
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  // The server tears itself down on SIGTERM (IMAP sockets, channel relays,
  // retention timers, supervised runtimes). Forward it; a surviving child keeps
  // its port and the event loop alive after the window is gone.
  stopServer?.();
});
