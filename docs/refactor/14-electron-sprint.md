# Electron Sprint — the desktop shell, folded into v0.2.0

The plan and record for packaging the local-first dashboard as a desktop app. Electron is a
**launcher and host**, not a second server or a second UI: it starts the existing server as a
separate child process and opens a hardened window on the server's own origin. This lands
**inside `0.2.0`** (not `0.3.0`) at the owner's direction — the release becomes *"the first
desktop release"*, tagged once for the combined foundation + desktop change set.

Read with `06-conventions.md` (the rules) and `13-llamacpp-lfm3.md` (the in-process engine
decision this builds beside). The domain description is `docs/context/electron.md`.

Status: `[x]` shipped · `[~]` in progress · `[ ]` not started.

| Phase | Theme | Size | Status |
| --- | --- | --- | --- |
| 0 | Privacy fixes — fonts + CSP (done before the shell) | S | `[x]` |
| 1 | Server serves the built web app (same origin + strict CSP) | M | `[x]` |
| 2 | Hardened Electron shell — scaffold + pure orchestration | L | `[x]` |
| 3 | Packaging, signing, release artifacts | L | `[x]` |
| 4 | Docs, coverage ratchet, release checklist | S | `[x]` |

---

## Decisions this sprint is built on

| # | Decision | Why |
| --- | --- | --- |
| D0 | **Fold into `0.2.0`.** One tag for the foundation + the desktop shell. | The checklist already said "more features are landing before 0.2.0 is cut"; Electron is the last and largest of them. |
| D1 | **The server stays a separate `utilityProcess` child; the main process is a launcher.** | `dev.mjs` documents a minutes-long node-llama-cpp event-loop freeze; running it in the main process would freeze the window. |
| D2 | **Serve the built web app from the server (same origin), not `file://` or a custom protocol.** | `lib/transportFetch.ts` keys off `url.origin === window.location.origin`, and `api()` uses relative URLs. Same-origin makes both work unchanged. |
| D3 | **Reuse the per-launch token; inject it via `contextBridge.exposeInMainWorld('__LOFI_TRANSPORT_TOKEN__', token)`.** | `transportToken.ts` already reads exactly that global. Zero web-code change, no Electron-only security path. |
| D4 | **`safeStorage` is not introduced.** | `@napi-rs/keyring` already gives OS-keychain encryption, identical in Node and Electron. |
| D5 | **No telemetry, crash reporter, or auto-update.** | The License panel states "Outbound traffic: None". An updater pinging a feed on every launch breaks that claim. |
| D6 | **Desktop and web/server share one store.** | `services/paths.ts` is OS-level; a user can switch between `npm run dev` and the packaged app without losing data. |
| D7 | **Harden the window to the old refactor's spec** — `contextIsolation`/`sandbox` on, Node integration off, `window.open`/nav denied, permissions denied, strict CSP. | The exact flags `docs/refactor_old/07-refactor-plan.md` recorded for the roadmap. |

---

## Phase 0 — Privacy fixes `[x]`

Two findings each contradicted the transport boundary, and both are fixed **before** the shell
so the fixes stand on their own:

- **E-1 — the Google Fonts CDN.** `apps/web/index.html` loaded Inter + JetBrains Mono from
  `fonts.googleapis.com`/`gstatic.com` on every launch — an unconditional outbound request. The
  links are gone; `index.css` (body) and `editor/theme.ts` (`.cm-scroller`) now use system font
  stacks. First paint makes zero outbound requests.
- **E-2 — no CSP anywhere.** `apps/server/src/app.ts` commented "the web app owns its own
  [CSP]" while `index.html` shipped none. The server now attaches a strict CSP to the document
  it serves (Phase 1), scoped to production so the Vite dev server's react-refresh inline
  preamble and HMR WebSocket are unaffected.

## Phase 1 — Server serves the app `[x]`

`services/serveWeb.ts` mounts the built `apps/web/dist` at the root:

- `LOFIAISTUDIO_WEB_DIR` (the packaged build points this at the unpacked directory), else the
  monorepo layout `apps/web/dist`; a miss is `null` and the server behaves as before.
- The document and assets are **token-exempt** (there is no token before the page's script
  runs) but still pass the app-wide Host/Origin guard — the `/api/files/**` precedent.
- A **strict CSP** is attached to the document only: `script-src 'self' 'wasm-unsafe-eval'`
  (shiki's Oniguruma WASM), `style-src 'self' 'unsafe-inline'` (ReactFlow/CodeMirror/model-viewer
  inline style attributes), `object-src 'none'`, `frame-ancestors 'none'`, loopback `connect-src`.
- The SPA fallback serves `index.html` for **extensionless** navigations only, so a missing
  `.js`/`.png` stays a 404 instead of being answered with HTML (which masks a stale build).

Seven tests pin the document, the CSP, asset serving and API/asset non-shadowing. The full
server suite (3 158 tests) passes.

## Phase 2 — Hardened Electron shell `[~]`

`apps/desktop` is a new CommonJS workspace (Electron's sandboxed preload is CJS-only, which is
why the repo's usual ESM was not carried over). The pure orchestration is electron-free and
unit tested; the entry points are excluded from the net:

| Module | What it owns | Tested |
| --- | --- | --- |
| `token.ts` | the 32-byte base64url launch token | yes |
| `paths.ts` | port parsing; server/web/bundle path resolution (dev + packaged) | yes |
| `webPreferences.ts` | the hardened `webPreferences` table (D7) | yes |
| `launcher.ts` | health polling + the launch contract (injected `start`/`isHealthy`/clock) | yes |
| `main.ts` | single-instance lock, `utilityProcess.fork`, window, nav/permission lockdown | excluded |
| `preload.ts` | `contextBridge.exposeInMainWorld` of the token | excluded |

Sixteen unit tests pass; `tsc --noEmit` is clean against Electron 35's types. The window
loads `http://127.0.0.1:<port>/`, denies external navigation and all permissions, and forwards
`utilityProcess.kill()` on quit so the server's graceful shutdown runs.

**Resolved.** The binary downloads through the machine's proxy (`ELECTRON_GET_USE_PROXY=1`), the
four native modules load under Electron's Node 22.14 (`node:sqlite`, `@napi-rs/keyring`,
`onnxruntime-node`, `node-llama-cpp` — verified headlessly), and the full
`npm run dev -w @lofiaistudio/desktop` launch was confirmed by the owner.

## Phase 3 — Packaging & signing `[x]`

`apps/desktop/electron-builder.yml` and a `package` script (`electron-builder@26.18.0`) landed.
The config ships the shell in `app.asar` and the server/web/content as resources — `server/dist`,
`web/dist`, `defaults`, `LICENSE`, the root `package.json`, the pruned root `node_modules`, the
server's own `node_modules` and `@lofiaistudio/shared` as a real directory.

**Verified in the release pass, and three bugs were found by doing it.** `electron` had to move from
`^35.0.0` to `35.7.5` (the builder needs an exact version, not a range); the packaged server died on
`Cannot find package 'drizzle-orm'` because npm keeps that one workspace-local rather than hoisted;
and the `@lofiaistudio/*` links npm writes on Windows are **absolute**, so a shipped `shared` pointed
at the build machine. All three are fixed in the config. The result: `--dir` output whose packaged
server boots with the launcher's own environment (`/health` 200, `/api/license` returning the holder
and version from `resources/LICENSE`, decoders 200, the bundle imported, llama.cpp ready), and an
unsigned NSIS installer of 596 MB — dominated by `onnxruntime-node` (~288 MB), which is the
transformers engine's own runtime rather than app weight.

Still open, and deliberately: signed/notarized distribution, and pruning the resource copy to the
production closure (the exclusion list removes build/test tooling by name; a resolver-driven closure
is the follow-up).

## Phase 4 — Docs, coverage ratchet, release checklist `[x]`

This file and `docs/context/electron.md` land here; the architecture map, issue register,
release checklist, README and CHANGELOG are updated in the same change — and the close-out pass
re-measured coverage on the exact tree the tag points at.

---

## Issue rows

| # | Finding | State |
| --- | --- | --- |
| E-1 | Google Fonts CDN is an unconditional outbound request that contradicts the License panel's "Outbound traffic: None". | **closed** — system font stacks |
| E-2 | No CSP anywhere, despite `app.ts`'s comment claiming the web app owns one. | **closed** — strict CSP on the served document |
| E-3 | `node:sqlite` availability + native-module ABI under Electron's Node 22. | **closed** — all four load under Electron 35's Node 22.14, and the full desktop launch was confirmed |
| E-4 | Port `3001` collision between instances. | **closed** — single-instance lock owns the port |
| E-5 | node-llama-cpp's event-loop freeze ⇒ the server must never run in the main process. | **closed** — D1 |
| E-6 | `licenseInfo`/`bundleDir` `findUp` paths won't resolve in the packaged layout. | **closed** — `LOFIAISTUDIO_LICENSE_FILE` is the third packaged-path override, set by the launcher from `<resources>/LICENSE`; the manifest is read from beside it and never walked up for, so a packaged build that lost its licence reports a miss instead of the developer's copy (`licenseInfo.test.ts`, four cases) |
| E-7 | `model-viewer` loads its Draco/KTX2 decoders from a CDN by default. | **closed** — the decoders ship in `apps/web/public/decoders/` (copied from the `three` release model-viewer resolves against) and `model3dDecoders.ts` points both loaders at them through `CachingGLTFLoader`'s static setters. No CSP relaxation: same-origin fetch (`connect-src 'self'`), blob worker (`worker-src 'self' blob:`), wasm compile (`'wasm-unsafe-eval'`). `model3dDecoders.test.ts` pins both paths, the once-only rule and the shipped filenames |

## Verification (this session)

| Check | Result |
| --- | --- |
| `npm test -w @lofiaistudio/server` | full suite passes (3 158 tests) with `serveWeb` wired in |
| `npm test -w @lofiaistudio/server -- src/services/serveWeb.test.ts` | 7/7 |
| `npx tsc --noEmit -p apps/desktop/tsconfig.json` | clean (against Electron 35 types) |
| `npm test` (desktop, via the vitest shim) | 16/16 |
| `eslint` (desktop + serveWeb files) | clean, `--max-warnings 0` |
| `prettier --check` (new/changed files) | clean after `--write` |
| `npm run typecheck -w @lofiaistudio/{server,web}` | clean |

Added since the first pass: the native modules load under Electron's Node 22.14 (headless
`ELECTRON_RUN_AS_NODE=1` import check, all four OK), the desktop launch was confirmed by the
owner, `electron-builder@26.18.0` is installed, and the desktop coverage floor is 100/100/100/100
(exit 0). The only networked step left is the `electron-builder` packaging run itself (its code
signing tools fetch from `github.com`).

