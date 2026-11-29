# 18 — Capacitor sprint (a real mobile app)

**Status:** Phases 1–5 landed (server origins/CORS; client origin plumbing, hash router,
connect screen, keychain seam; `apps/mobile` workspace, generated Android project, shell
bundle, back-button lifecycle and Keychain/Keystore adapter; debug APK builds with JDK 21 +
SDK 36; native downloads/share, microphone permission, uploads and the connection banner;
the shell's This-device settings with pairing identity, unpair and disconnect). Phase 6 —
icons/splash, release signing, the Android release and the macOS/iOS build — is next. The iOS
project is generated on macOS in Phase 6, and the PWA remains the supported phone client
until the shell ships.

**Scope decision (D0):** **Android first.** The iOS project is scaffolded and built in macOS
CI, because `cap add ios` and Xcode cannot run on the Windows development machine. Android is
the first store target; iOS follows the same code once its CI build and device verification
are wired.

## The split, restated

The Studio's server needs `node:sqlite`, a writable filesystem, a bound port and three native
modules. None of that exists on iOS or Android, so **the phone is a client**. A Capacitor
shell wraps the Studio's own web app and drives a Studio running on a computer over the LAN
(or a tunnel). Every model, file and agent turn happens on the computer.

The shell is thin on purpose: it changes *where* requests go and adds the native lifecycle,
not *what* the UI is.

## Decisions

| # | Decision | Why | Cost / rejected alternative |
| --- | --- | --- | --- |
| D1 | **Bundle the web assets** in the app; the Studio address is a runtime setting | Instant launch, a real offline error screen, not a browser wrapper | Needs CORS, media resolution and hash routing. Rejected: `server.url` — build-time address, no app without the Studio, weak App Store story |
| D2 | **Standard `fetch` + CORS**, not `CapacitorHttp` | Uses the existing transport layer; streaming WebSocket unaffected; one HTTP stack | Platform cleartext/ATS settings. `CapacitorHttp` remains a fallback if a WebView blocks the LAN scheme |
| D3 | **One route table, hash history in the shell** | Bundled assets have no per-route files; hash keeps deep links and the Android back button honest | Shell URLs look like `#/agents`; the PWA keeps clean URLs |
| D4 | **Paired `lofi_` token preferred, session fallback** | Long-lived and revocable without storing a password | Requires an account; pairing needs auth enabled. Stated in the connect screen |
| D5 | **Keychain/Keystore is durable; `localStorage` is the synchronous mirror** | The transport layer reads the token synchronously today | The mirror is app-private WebView storage, not the Keychain. Stated honestly |
| D6 | **`apps/mobile` owns native projects; the entry lives in `apps/web/src/mobile`** | One UI build graph; Capacitor imports stay out of the web bundle | A second Vite mode (`vite.mobile.config.ts`), not a second app |
| D7 | **Android first; iOS in macOS CI** | This machine cannot generate or build the iOS project | iOS bugs surface later; the macOS workflow must stay green |
| D8 | **Plain HTTP on a trusted LAN; HTTPS/WSS via a tailnet recommended** | Matches the existing mobile trade | Android cleartext + mixed content; iOS ATS local-networking exception |
| D9 | **No new UI in the first release**; a bottom navigation bar is a separate Phase 5 item | Keeps the first release a shell, not a redesign | The app feels like the PWA at first |

## Phases

| Phase | Contents | Status |
| --- | --- | --- |
| 0 | This record; decisions above | done |
| 1 | Server: mobile origins, CORS before the gate, media allowance, tests, shell smoke | **done** |
| 2 | Web: `studioOrigin`, absolute API/WS/media, hash router, connect screen, keychain seam | **done** |
| 3 | `apps/mobile`: Android project, Capacitor config, lifecycle, build scripts; iOS on macOS | **done** — debug APK builds; on-device run pending |
| 4 | Downloads (Filesystem/Share), microphone, uploads, connection banner | **done** |
| 5 | Pairing id + unpair, mobile settings, optional deep link / bottom nav | **done** (deep link/bottom nav deferred) |
| 6 | Icons/splash, versioning, Android release, iOS CI/TestFlight, store metadata | next |

## Phase 1 — what actually blocked the shell

Three findings, all fixed here and pinned by tests:

1. **A preflight was answered `401` before CORS could speak.** `app.ts` mounted the token
   gate before `cors`, and a browser preflight carries no credential by design. The shell
   could not make a single authenticated request. CORS now mounts **before** the transport
   gate, in both `app.ts` and `createApiRouter` (one factory, two mounts, the
   `apiTransportSecurity` precedent). The preflight reveals only the allowlist decision; the
   real request is still gated, and a `401` now carries `Access-Control-Allow-Origin` so the
   client can read the reason.
2. **A custom-scheme origin is opaque to `URL.origin`.** `new URL('capacitor://localhost').origin`
   is `'null'`, so adding mobile origins through `allowedOrigins()`' existing `URL.origin` loop
   would have added `'null'` and never matched a WebView's header. `services/mobileOrigins.ts`
   normalises and compares **raw strings**; a test asserts the trap and the correct match.
3. **Cross-site media was refused.** The media exemption rejects `Sec-Fetch-Site: cross-site`,
   which is exactly what a shell's `<img>`/`<video>` load is. The guard now allows a
   cross-site media request whose `Origin` is a configured shell origin; the client half is
   to set `crossOrigin` on those elements (Phase 2). A web page's cross-site media load is
   still a 403.

## Phase 1 — the files

| Concern | File |
| --- | --- |
| The origin list: defaults, `none`, normalisation, raw-string comparison | `apps/server/src/services/mobileOrigins.ts` |
| One CORS factory, mounted before the gate | `apps/server/src/services/apiCors.ts` |
| The allowlist + media allowance + OPTIONS safety net | `apps/server/src/services/transportSecurity.ts` |
| Mount ordering | `apps/server/src/app.ts`, `apps/server/src/routes/api.ts` |
| Startup log of the effective list | `apps/server/src/index.ts` |
| The setting and its safety note | `.env.example` |
| Tests | `mobileOrigins.test.ts`, `transportSecurity.test.ts`, `app.test.ts`, `websocket/index.test.ts` |
| The real cross-origin flow | `scripts/capacitor-smoke.mjs` (`npm run test:mobile:shell`) |

## Phase 2 — the client half

Five findings, and the files that close them:

1. **The client assumed same-origin.** `api()` used relative paths, `transportFetch` only
   recognised `window.location.origin`, and `wsUrl` used `window.location.host`. In the shell
   those ask the bundled asset server. `lib/studioOrigin.ts` stores the chosen Studio, and
   `lib/studioUrl.ts` owns the pure rules (`studioApiUrl`, `studioWebSocketUrl`,
   `studioMediaUrl`, `studioFetchUrl`). `api()` and `wsUrl` use them; `transportFetch` rewrites
   root-relative `/api` targets and still adds the launch token only to the Studio's API.
2. **Browser history has no files behind it.** `createBrowserRouter` sent `/dashboard` to the
   asset server. `createStudioRouter('hash')` reuses the same route table with hash history;
   the shell mounts it only after the connect screen, so its first location is the hash the
   gate chose.
3. **Media is stored relative on purpose.** A generated file is `/api/files/...`; rewriting it
   into the database would bake a LAN address into a record. `studioMediaProps` resolves it at
   render and sets `crossOrigin="anonymous"`, which is what makes the Phase 1 media allowance
   apply. External images get no `crossOrigin`, so they are not made to require CORS.
   `MarkdownRenderer` resolves link hrefs the same way.
4. **The credential is synchronous; the Keychain is not.** `authToken.ts` gained an optional
   write-through sink. `mobile/secureStore.ts` registers one that mirrors the token into a
   `SecureStore` (localStorage in this phase, the platform plugin in Phase 3) and hydrates the
   mirror at launch without overwriting a live session.
5. **The app needs an account.** The transport gate accepts only a launch token or a device
   credential, and pairing requires auth. `MobileShell` connects first: `probeStudio` reads
   `/health`, `/api/auth/status` and (only when a token was pasted) `/api/auth/me`;
   `connectProblem` blocks a Studio with no account and says what to do. `shellInitialHash`
   starts a credential-less launch at `/login`, including on a Studio that deliberately runs
   with auth off, because the API would otherwise answer 401.

| Concern | File |
| --- | --- |
| Pure address rules and media resolution | `apps/web/src/lib/studioUrl.ts` |
| The remembered Studio | `apps/web/src/lib/studioOrigin.ts` |
| Fetch rewrite + launch token | `apps/web/src/lib/transportFetch.ts` |
| Absolute API / WS targets | `apps/web/src/lib/api.ts`, `.../services/wsUrl.ts` |
| One route table, two histories | `apps/web/src/routes/router.tsx` |
| Shared app shell | `apps/web/src/StudioApp.tsx` |
| Shell root, bootstrap, connect screen, probe | `apps/web/src/mobile/**` |
| Durable-token seam | `apps/web/src/lib/authToken.ts`, `.../mobile/secureStore.ts` |
| Render sites | `ChatMediaGallery`, `MarkdownRenderer`, Storage, Image/Video/Audio/3D, Agents, Code, the shared `Avatar` |

## Phase 3 — the native workspace

- `apps/mobile` is a workspace with **Capacitor 8.6.3** (`core`, `cli`, `android`, `ios`,
  `app`, `keyboard`, `splash-screen`, `status-bar`, and `capacitor-secure-storage-plugin`).
  Its configuration table lives in `src/capacitorConfig.ts`; `capacitor.config.ts` is a
  one-line wrapper, so the CLI and the unit suite read the same object. The **Android project
  is generated and committed** (`android/`); there is no `ios/` on this Windows machine —
  `cap add ios` runs once on macOS and the project is committed there.
- **The bundle is a second Vite entry in the web app.** `apps/web/index.mobile.html` carries
  the shell CSP (`script-src 'self'`, scheme-wide `connect-src` because the Studio is a
  runtime choice); `apps/web/vite.mobile.config.ts` sets `base: './'` and writes
  `apps/mobile/www`; `scripts/build-mobile.mjs` refuses to build with
  `VITE_LOFI_TRANSPORT_TOKEN` set, renames `index.mobile.html` to `index.html`, and asserts
  the output has relative assets, the CSP and no dev entry.
- **The native code lives in `apps/mobile`, not the web package.** The shell entry imports
  `apps/mobile/src/lifecycle.ts` and `.../secureStore.ts`; `bootstrapMobileShell` takes the
  secure store as an option. That is what keeps `@capacitor/*` out of the web **browser**
  bundle and out of the web package's dependencies. Android's back gesture walks the hash
  history and minimizes at the root; the secure store adapter wraps the Keychain/Keystore
  plugin behind the same `SecureStore` interface.
- **The manifest and config** declare `INTERNET`, `RECORD_AUDIO` (the runtime prompt is the
  Phase 4 microphone work), `usesCleartextTraffic` and `allowMixedContent` for
  `https://localhost` → `http://studio`. The app id, name, version and the generated
  manifest are pinned by `apps/mobile/src/*.test.ts`.
- **The debug APK builds on this machine.** With **JDK 21** and **Android SDK 36** installed,
  `npm run mobile:assemble:android` produced `app-debug.apk` (6.2 MB, `com.lofiaistudio.app`
  0.2.0, minSdk 24, targetSdk 36, `INTERNET` + `RECORD_AUDIO`). No device or emulator is
  attached, so the on-device launch is the remaining Phase 3 check. **JDK 25 is too new for
  Gradle 8.14.3** (Android Studio's bundled JBR), so the Gradle JDK must be 21.

## Phase 4 — downloads, microphone, uploads, banner

- **Downloads go through one seam.** `lib/services/downloadFile.ts` describes *what* to save
  (a URL or a Blob, plus a filename) and a registered handler owns *how*. The browser clicks
  an attached anchor; the shell streams an http(s) URL through the native Filesystem downloader
  (or reads a `blob:`/`data:` URL in the WebView), writes it to
  `Directory.Cache/downloads/`, and opens the system share sheet. No storage permission is
  requested; the user chooses where the file goes. Images pass the Blob they already fetched;
  video, audio and 3D pass the resolved Studio URL; CSV, JSON, email attachments and transcript
  exports go through the same seam. `/api/files` is token-exempt for media, which is why the
  native download needs no auth header.
- **The microphone is requested at record time.** Capacitor's `BridgeWebChromeClient` launches
  the Android runtime request for `RECORD_AUDIO` and `MODIFY_AUDIO_SETTINGS` when the WebView
  calls `getUserMedia`; the manifest declares both, and the existing recording entry points show
  the browser's denial message. No custom plugin, and nothing is recorded natively. iOS lets its
  WKWebView prompt once `Info.plist` carries the purpose string (Phase 6).
- **Uploads need no new permission.** They use the WebView's system file picker (the Storage
  Access Framework), which Capacitor's `BridgeWebChromeClient` already implements; the app
  never asks for broad storage access.
- **The connected shell has a connection banner.** `ConnectionBanner` polls `/health` while
  the document is visible (every 15 s), immediately on `online` and on returning to the
  foreground, and offers Retry. `/health` is token-exempt and CORS-allowed, so the check needs
  no credential. It is mounted only after the connect gate; the connect screen already owns
  an unreachable address.

| Concern | File |
| --- | --- |
| Download seam | `apps/web/src/lib/services/downloadFile.ts` |
| Native saver (Filesystem → Share) | `apps/mobile/src/downloads.ts` |
| Microphone permissions | `android/app/src/main/AndroidManifest.xml` |
| Connection banner | `apps/web/src/mobile/connection.ts`, `.../ConnectionBanner.tsx` |

With Filesystem and Share added, the debug APK is 9.3 MB (the two plugins add ~3 MB). The
native build was re-run after `cap sync`; the merged manifest carries `INTERNET`,
`RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS` and `usesCleartextTraffic`.

## Phase 5 — this device, unpair and mobile settings

- **The shell's Mobile access is a "This device" card.** It shows the Studio origin, the
  signed-in account, the pairing name/prefix, a short pairing id, and created/last-used times.
  The browser keeps the LAN/pair-a-device card. Both live under one Settings category with a
  surface-aware catalogue (`availableFor: 'shell' | 'browser'`), so a row the surface cannot
  render is never a search hit that leads nowhere.
- **The app identifies its own pairing without a new endpoint.** It matches its `lofi_` token's
  prefix against `GET /api/mobile/devices`; only the prefix the Users panel already shows is
  exposed. `DELETE /api/mobile/devices/:id` revokes that token; the server test pins a device
  revoking **itself** — the route answers before the credential disappears, and the next call
  with that token is a 401.
- **Three actions, with honest boundaries.**
  - **Unpair** revokes the paired token, forgets the Studio and returns to the connect screen.
  - **Disconnect** forgets the Studio locally; the paired token stays valid on the computer.
  - A password session gets **Sign out** (revokes the session) instead of Unpair.

  `forgetStudio` clears the token (and, through the registered sink, the Keychain copy), the
  origin and the query cache, then reloads into the connect screen. A failed pairing read hides
  Unpair rather than acting on stale device data.
- **Deep links and a bottom navigation bar were deferred.** The drawer remains the navigation
  (D9); neither is needed for the first release, and a bottom bar would be a new UI rather than
  a shell concern.

| Concern | File |
| --- | --- |
| This-device card | `apps/web/src/components/panels/settings/parts/sections/MobileThisDeviceSection.tsx` |
| Forget/disconnect helper | `apps/web/src/mobile/session.ts` |
| Surface-aware rows | `apps/web/src/components/panels/settings/settingsCatalog.ts`, `.../settingsHelpers.ts` |
| Self-revoke proof | `apps/server/src/routes/api/mobile.test.ts` |

## Verification (Phases 1–5)

```sh
npm test -w @lofiaistudio/server -- src/services/mobileOrigins.test.ts src/services/transportSecurity.test.ts src/app.test.ts src/websocket/index.test.ts
npm test -w @lofiaistudio/server -- src/routes/api/mobile.test.ts   # pairing + self-revoke
npm run typecheck -w @lofiaistudio/server
npm test -w @lofiaistudio/web   # full suite, including the Phase 2/4 seam tests
npm run typecheck -w @lofiaistudio/web
npm test -w @lofiaistudio/mobile
npm run typecheck -w @lofiaistudio/mobile
npm run mobile:build          # shell bundle + output assertions
npm run mobile:sync:android   # build + copy into android/ and update plugins
npm run mobile:assemble:android  # the above + assembleDebug (JDK 21 + SDK 36)
npm run build -w @lofiaistudio/shared && npm run build -w @lofiaistudio/server
npm run test:mobile:shell   # 25/25, without LAN mode
npm run test:mobile         # 17/17, the existing LAN/pairing flow
# APK: apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk
# Install on a device: adb install -r <apk>
```

`mobile-smoke.mjs` runs **with** LAN mode, so it cannot prove the allowlist. The new smoke
runs **without** it on purpose: a preflight, an authorized GET, a 401 that keeps its CORS
header, a foreign origin that gets nothing, and a WebSocket at both Capacitor origins.

## Not in this sprint

On-device inference, push notifications, background sync/offline writes, auto-update, telemetry,
QR pairing, multiple Studios, biometrics, and account-less pairing. Each is a separate decision,
and the ones that are product limits are stated in `docs/context/mobile.md` rather than implied.

