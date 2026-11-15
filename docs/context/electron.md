# Desktop (Electron shell)

How the desktop app wraps the existing local server + web UI, and which parts are deliberately
thin — the shell launches and hosts, the server owns everything else.

## Where it lives

| Concern | File |
| --- | --- |
| Electron entry (launcher + window) | `apps/desktop/src/main.ts` |
| The one renderer bridge | `apps/desktop/src/preload.ts` |
| Token minting | `apps/desktop/src/token.ts` |
| Port + path resolution | `apps/desktop/src/paths.ts` |
| Hardened `webPreferences` table | `apps/desktop/src/webPreferences.ts` |
| Server launch + readiness poll | `apps/desktop/src/launcher.ts` |
| Web app document + CSP (served by the server) | `apps/server/src/services/serveWeb.ts` |

## The shape

Electron is a **launcher and a host**, not a second server or a second UI:

1. The main process takes a single-instance lock, mints the per-launch transport token, and
   starts the **existing server as a separate `utilityProcess` child** with
   `LOFIAISTUDIO_LAUNCH_TOKEN` in its environment.
2. It polls `/health` (token-exempt) until the server answers.
3. It opens one `BrowserWindow` pointed at `http://127.0.0.1:<port>/`, where the server now
   serves the built web app (`services/serveWeb.ts`).
4. On quit it forwards `utilityProcess.kill()` — SIGTERM on POSIX, terminate on Windows — and
   the server's own graceful shutdown runs.

The server is a separate process because node-llama-cpp's engine startup can freeze an event
loop for minutes (`scripts/dev.mjs` documents it); running it inside the main process would
freeze the window. The window loads the **same origin** the API lives on, so
`lib/transportFetch.ts` and `api()` work unchanged.

## The token

The per-launch token is minted in the main process, handed to the child via
`LOFIAISTUDIO_LAUNCH_TOKEN`, and handed to the page through the **sandboxed preload**:

```
ipcRenderer.sendSync('lofi:transport-token') → contextBridge.exposeInMainWorld('__LOFI_TRANSPORT_TOKEN__', token)
```

`apps/web/src/lib/transportToken.ts` already prefers that runtime value over the build-time
one, so **no web-code change** was needed. The token is never written to disk and never
appears in a URL.

## The hardened window

| Control | Setting |
| --- | --- |
| `contextIsolation` | true |
| `sandbox` | true |
| `nodeIntegration` / `nodeIntegrationInWorker` | false |
| `webSecurity` | true |
| `allowRunningInsecureContent` | false |
| `window.open` / external navigation | denied; `will-navigate` blocked off the loopback origin |
| Permissions | denied by default |
| CSP | a strict policy, attached by the server to the document (`serveWeb.ts`) |

These are the flags `docs/refactor_old/07-refactor-plan.md` recorded for the roadmap, pinned
by `webPreferences.test.ts`.

## Privacy / local-first

- **Zero outbound requests on first paint.** The Google Fonts CDN was removed from
  `apps/web/index.html`; UI text uses a system font stack and code uses the system mono
  stack, so the License panel's "Outbound traffic: None" claim holds.
- **No telemetry, no crash reporter, no auto-update.** None is wired, by design.
- **Same store.** `services/paths.ts` resolves OS-level directories, so the desktop app and a
  `npm run dev` install read the same SQLite store, models and outputs.
- **Same secrets.** `services/keyProvider.ts` already uses `@napi-rs/keyring` (the OS
  keychain), so `safeStorage` is deliberately not introduced.

## Not implemented (deliberate, for now)

- **Packaging & signing.** `electron-builder` is not wired yet; the layout it must produce is
  documented in `apps/desktop/src/paths.ts` (`server/`, `web/`, `defaults/` under the
  resources directory).
- **Auto-update.** Absent — it would break the "no outbound traffic" claim.
- **macOS lifecycle** (recreate-on-activate). The window quits on close; the macOS convention
  is a follow-up.
- **`LICENSE` / `package.json` in the packaged layout.** The server's `licenseInfo` walks up
  from `apps/server/dist`, and in a packaged install those files live *beside* the server
  (`<resources>/LICENSE`, `<resources>/package.json`) rather than above it. The launcher now
  points `LOFIAISTUDIO_LICENSE_FILE` at the shipped file — the third of the packaged-path
  overrides, after `LOFIAISTUDIO_WEB_DIR` and `LOFIAISTUDIO_BUNDLE_DIR` — and the manifest is
  read from beside it. See `docs/context/license.md`.

## Installing the binary (proxied machines)

The Electron **binary** is fetched from GitHub releases at install time; it does not ship in the
npm package. On a machine that reaches the npm registry only through a proxy, that download
needs `ELECTRON_GET_USE_PROXY=1` — `@electron/get` does not honour `HTTP_PROXY`/`HTTPS_PROXY`
unless told to, so the postinstall otherwise fails with `ENOTFOUND github.com`.

## What remains to verify

The native-module ABI question is **resolved**: `node:sqlite`, `@napi-rs/keyring`,
`onnxruntime-node` and `node-llama-cpp` all load under Electron 35's Node 22.14
(`ELECTRON_RUN_AS_NODE=1`, verified headlessly). What remains is the GUI launch itself — open
the window and confirm a chat streams — which needs a display:
`npm run build && npm run dev -w @lofiaistudio/desktop`.

## Tests

| Area | File |
| --- | --- |
| Token shape + uniqueness | `apps/desktop/src/token.test.ts` |
| Port parsing, server/web/bundle path resolution | `apps/desktop/src/paths.test.ts` |
| The hardened `webPreferences` table | `apps/desktop/src/webPreferences.test.ts` |
| Health polling (immediate, retry, timeout) + the launch contract | `apps/desktop/src/launcher.test.ts` |
| Static document serving + CSP + API/asset non-shadowing | `apps/server/src/services/serveWeb.test.ts` |

```sh
npm test -w @lofiaistudio/desktop
npm test -w @lofiaistudio/server -- src/services/serveWeb.test.ts
```

The Electron entry points (`main.ts`, `preload.ts`) are excluded from the unit net (the
`index.ts` / `app.tsx` precedent) and belong to a packaged smoke, not a jsdom suite.
