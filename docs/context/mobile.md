# Mobile

How a phone or tablet reaches a Studio running on a computer, what it can do, and what it
deliberately cannot.

## The split, first

The Studio's server needs `node:sqlite`, a writable filesystem, a bound port and three native
modules (`node-llama-cpp`, `onnxruntime-node`, `@napi-rs/keyring`). None of that exists on iOS or
Android, so **the phone is a client**. It opens the Studio's own web app from the server's origin
and drives it over the LAN; every model, file and agent turn happens on the computer.

That sentence is why there is no "on-device mode" switch, and why the PWA's offline screen says the
*host* is unreachable rather than pretending to work.

## Reaching it

1. Start the Studio with `LOFIAISTUDIO_LAN=1`. It binds `0.0.0.0` and prints the addresses.
2. **Settings → Mobile access** lists `http://<lan-address>:<port>` for each interface, plus a
   sentence when pairing is impossible — LAN off, no LAN address, or no account yet. A disabled
   button that says nothing would be the one thing this panel never does.
3. **Pair a device** mints a personal API token labelled with the device name (revocable in
   **Users → Sessions & tokens**). It is shown once, and the card then lists it under **Paired
   devices** from `GET /api/mobile/devices` — so a refresh or a server restart no longer makes a
   paired device look as though it was never paired. Revoking is a real write
   (`DELETE /api/mobile/devices/:id`).
4. On the phone: open the address, sign in, and use **Add to Home Screen**.

There is no QR code yet — a QR encoder is a dependency this build has not taken on, and a
hand-rolled one would be security-adjacent code with no test behind it. The address and token are
copyable text, and the card says so.

## The credential, and why it is not the launch token

The launch token (`X-LoFi-Studio-Token`) is minted per launch and only ever exists on the machine
running the Studio — correct for a browser the launcher opens, impossible for a phone.

A paired device therefore presents a **session or a `lofi_` API token** instead, and
`services/transportSecurity.ts` accepts it at the transport gate through an injected check
(`acceptsDeviceCredential`) that `routes/api.ts` supplies. `resolveBearerCredential` is the one
resolver both the HTTP gate and the `/ws` upgrade use, so the two cannot disagree about what counts
as a credential. `requireAuth` still decides what it may do: `read` tokens cannot make mutating
calls — enforced across the whole API by `enforceApiTokenScope`, because the collection routes do
not mount `requireAuth` — and the socket gate refuses a `read` token outright, since a socket
carries chat turns.

### The native shell's origin

A Capacitor WebView is **not** same-origin with the Studio: iOS loads the app from
`capacitor://localhost` and Android from `https://localhost`, while the API lives on a LAN address
(or a tunnel hostname). Those two origins are the defaults in `services/mobileOrigins.ts`;
`LOFIAISTUDIO_MOBILE_ORIGINS` **replaces** the list, and `none` turns it off. A blank value keeps
the defaults, so copying `.env.example` cannot silently lock the app out.

Three rules make the shell reachable without weakening the boundary:

- **CORS is mounted before the transport gate.** A browser preflight carries no credential by
  design, so a gate in front of CORS would answer 401 to the question and the real request would
  never be sent. The preflight reveals only the allowlist decision; the actual request still needs
  the session or `lofi_` token, and a 401 now carries `Access-Control-Allow-Origin` so the client
  can read *why* it was refused.
- **A custom scheme is compared as a string.** `new URL('capacitor://localhost').origin` is
  `'null'` — the parser treats a non-special scheme as opaque — so the list is not built through
  `URL.origin`. A test asserts both halves of that.
- **Media gets one targeted allowance.** A shell `<img>`/`<video>` load is cross-site, and the
  media exemption normally rejects that; a request whose `Origin` is a configured shell origin is
  allowed instead. The shell's media elements set `crossOrigin`, which is what makes the browser
  send the header. A web page's cross-site media load is still a 403.

The origins are **not authentication**: any native app can send an `Origin` it chooses. The token
remains the boundary. `docs/refactor/18-capacitor-sprint.md` records the phases and the findings.

**Signing in needs no launcher token.** `/api/auth/status`, `/api/auth/login` and the two
password-reset routes are token-exempt for exactly this reason (a sign-in screen behind the launcher
token would 401 the client it exists for). `/api/auth/register` is not: the owner account is created
on the machine.

What still protects the surface:

- the **Host/Origin allowlists** — relaxed in LAN mode by design, since the app is reached by an
  address the process cannot predict;
- the **token itself**, constant-time compared and hashed at rest;
- **revocation**, which takes effect on the next request (and on the next socket).

## Plain HTTP, stated

LAN mode is HTTP. The bearer token and every reply cross the network unencrypted, so the rule is:
**only pair on a network you control**, and for anything else put the Studio behind a private
overlay network (Tailscale, WireGuard) and use that address. The Settings card says this in the
blocker sentence rather than burying it here; a self-signed TLS story with pinning is a real
follow-up, not a checkbox.


## The shell (PWA)

- `public/manifest.webmanifest` — name, icons, `display: standalone`, theme colours for both
  schemes.
- `public/sw.js` — **network-first for navigations** (a new build is never hidden behind a stale
  shell), cache-first for hashed assets, and **no `/api` caching at all**: a cache is data at rest
  outside the Studio, which this build refuses. When the host cannot be reached, the worker answers
  with a page that says so.
- `lib/pwa.ts` registers it in production only (in dev it would sit between Vite's HMR socket and
  the page).
- `index.html` carries `viewport-fit=cover`, `theme-color` for both schemes and the Apple standalone
  meta tags; `Layout.tsx` adds the safe-area insets and `100dvh`.

## The native app shell

The packaged app is a **Capacitor shell** around the same web app: `apps/mobile` owns the
Capacitor workspace and the generated Android project, and `apps/web/src/mobile` owns the connect
screen, bootstrap and entry. Android is the first store target; the iOS project is generated and
built in macOS CI because Xcode cannot run on the Windows development machine. The PWA above
remains the supported phone client until the native shell is verified on a device.

- **The credential is the same one.** The app pairs like any other device — a `lofi_` token is
  preferred, a session works — and keeps it in the platform Keychain/Keystore, mirroring it into
  the WebView's storage for the synchronous transport layer.
- **The app needs an account.** The transport gate accepts only a launch token or a device
  credential, and pairing requires auth to be enabled. A Studio with **no account** cannot be
  reached from the app (or from the PWA's API calls); Settings → Mobile access says so. Creating
  the owner account is a thing done on the computer.
- **Phases 1–6 are implemented**: the server accepts the shell's origins, the client aims its API,
  WebSocket and media requests at a chosen Studio, `apps/mobile` has the Capacitor 8 workspace,
  the generated Android project, the shell bundle, the back-button/Keychain lifecycle, native
  downloads/share, the microphone permission, uploads, the connection banner, the shell's
  **This-device** settings with pairing identity, unpair and disconnect, generated icons/splash,
  versioning, environment-only release signing, a signed AAB verified against a throwaway keystore,
  Android release + macOS/iOS CI workflows, and the store copy in `apps/mobile/store`. Remaining
  before a listing: a real keystore and store secrets, an on-device launch, Apple credentials for
  TestFlight, and hosting the privacy policy. The sprint record is
  `docs/refactor/18-capacitor-sprint.md`.
- **The bundle is a build, not a dev server.** `npm run mobile:build` builds
  `apps/web/index.mobile.html` (its own CSP, relative assets) into `apps/mobile/www` and refuses
  to run with `VITE_LOFI_TRANSPORT_TOKEN` set; `npm run mobile:sync:android` copies it into the
  generated project; `npm run mobile:assemble:android` runs Gradle and writes
  `apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk`. The debug APK is ~6.8 MB
  (`com.lofiaistudio.app` 0.2.0, versionCode 1, minSdk 24, targetSdk 36) with the generated launcher
  icon and splash. No device or emulator is attached, so the on-device launch is the remaining check.
- **Icons and splash are generated, not drawn in the native project.**
  `apps/mobile/assets/logo.svg` is the same mark as the PWA icon. `npm run mobile:assets` runs
  `@capacitor/assets` in Easy Mode on the Studio background (`#0a0b10`) and writes 74 Android
  resources — legacy and adaptive icons at every density, and day/night splash images for every
  density in portrait and landscape. The generated `android/app/src/main/res` files are committed;
  edit the SVG and regenerate, never the PNGs. `npm run mobile:assets:ios` does the iOS half inside
  the macOS workflow.
- **The store version is data.** `apps/mobile/android/version.properties` holds `versionCode` and
  `versionName`, read by `app/build.gradle`; `npm run mobile:version -- 0.2.1 2` is the one edit a
  release makes. `versionCode` must strictly increase for every Play upload. It is independent of
  the npm package version, which is a repo version, not a store version.
- **A release is signed only from the environment.** The Gradle release config reads
  `LOFIAISTUDIO_ANDROID_KEYSTORE`, `…_KEYSTORE_PASSWORD`, `…_KEY_ALIAS` and `…_KEY_PASSWORD`;
  without them the build is unsigned, and `npm run mobile:bundle:android` refuses to produce it.
  The keystore is never committed (`*.jks`/`*.keystore`/`keystore.properties` are ignored); CI
  decodes a base64 secret into `$RUNNER_TEMP`. `apps/mobile/store/README.md` has the `keytool`
  command, the secret names and the upload checklist. The signed AAB path was exercised with a
  throwaway key: 5.0 MB, `jarsigner -verify` exit 0, shell assets and splash present, key deleted.
- **The app opens on a connect screen.** It asks for the Studio address and an optional paired
  token, probes `/health` and `/api/auth/status`, and refuses a Studio with no account before
  saving anything. A path prefix is refused; `http://192.168.1.20:3001` is the default shape.
- **Navigation is hash-based in the shell.** The app loads bundled assets, so a path-based route
  would ask for a file that does not exist; the same route table runs with hash history, and
  Android's back gesture walks that history before minimizing the app.
- **Media is resolved at render.** Stored paths stay relative and become absolute at the element,
  with `crossOrigin`, which is what makes the media allowance above apply.
- **Plain HTTP is the same trade as above.** Android has `usesCleartextTraffic` and
  `allowMixedContent` for `https://localhost` → `http://studio`; the iOS workflow adds
  `NSAppTransportSecurity`/`NSAllowsLocalNetworking` **and** `NSAllowsArbitraryLoads` (plus an
  `NSLocalNetworkUsageDescription`), because a raw `http://192.168.x.x` Studio and the native
  downloader's `URLSession` are not covered by the local-networking key alone. This is the same
  trusted-LAN trade as Android's `usesCleartextTraffic`; HTTPS/WSS through a tailnet avoids both,
  and the sprint record says which platform setting each one needs.
- **Downloads end in the platform share sheet.** A WebView cannot save a cross-origin file with
  an `<a download>` click, so `lib/services/downloadFile.ts` is the one seam: the browser
  anchors the file, while the shell streams an http(s) URL through the native Filesystem
  downloader (or reads a `blob:`/`data:` URL in the WebView), writes it to
  `Directory.Cache/downloads/`, and calls `Share`. No storage permission; the user chooses the
  destination. Images, video, audio, 3D meshes, CSV/JSON exports, transcripts and email
  attachments all go through it.
- **Voice input asks for the microphone at record time.** Capacitor's `BridgeWebChromeClient`
  requests `RECORD_AUDIO` (and the normal `MODIFY_AUDIO_SETTINGS`) when the WebView calls
  `getUserMedia`, so the manifest declares both and the user is prompted on the first recording.
  Nothing is recorded natively. On iOS the macOS workflow adds `NSMicrophoneUsageDescription` (and
  `NSPhotoLibraryUsageDescription` for uploads) before building; if the iOS project is committed from
  a Mac, keep the purpose strings there too.
- **Uploads use the system file picker.** Capacitor's `BridgeWebChromeClient` implements the
  Storage Access Framework chooser, so no broad storage permission is requested.
- **A connected shell says when the Studio disappears.** `ConnectionBanner` polls `/health`
  while visible (15 s), on `online` and on return to the foreground, and offers Retry. The route
  is token-exempt and CORS-allowed, so it needs no credential; the connect screen still owns the
  "nothing is there" state before a Studio is saved.
- **The shell can show and end its own pairing.** Settings → Mobile access is a **This device**
  card: the Studio, the signed-in account, the pairing name/prefix and a short pairing id. The
  app matches its `lofi_` prefix against `GET /api/mobile/devices` (no new endpoint) and
  `DELETE /api/mobile/devices/:id` revokes it. **Unpair** revokes and returns to the connect
  screen; **Disconnect** only forgets the Studio, leaving the token valid on the computer; a
  password session gets **Sign out**. The browser keeps the LAN/pair-a-device card, and the
  Settings search is surface-aware. Deep links and a bottom navigation bar are deferred; the
  drawer remains.

### Native build prerequisites

- **JDK 21** on `JAVA_HOME` (or selected as the Gradle JDK in Android Studio). Gradle 8.14.3 and
  AGP 8.13 do not run on JDK 25, which is what Android Studio 2026 bundles as its JBR. In Android
  Studio: **Settings → Build, Execution, Deployment → Build Tools → Gradle → Gradle JDK → Add JDK**
  and point it at the JDK 21 (the CLI build used
  `C:\Users\brand\.jdks\jdk-21.0.13.1+2` on this machine).
- **Android SDK 36** plus build-tools 36 (`platform-tools` for `adb`). Either set
  `ANDROID_HOME`/`ANDROID_SDK_ROOT`, or let Android Studio write the ignored
  `apps/mobile/android/local.properties` with `sdk.dir=...`.
- `npm run mobile:assemble:android` does the shell build, `cap sync` and `assembleDebug`. The APK
  is `apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk`; install it with
  `adb install -r <apk>`, or open the project in Android Studio and run it.
- **Running it against a Studio:** start the Studio with `LOFIAISTUDIO_LAN=1` (pairing needs it),
  pair the device in **Settings → Mobile access**, then enter the address on the connect screen. A
  physical phone uses the LAN address; an Android emulator uses `http://10.0.2.2:3001` for the
  host's port 3001.
- **A signed release** needs a keystore and the four environment variables in
  `apps/mobile/store/README.md`; `npm run mobile:bundle:android` then writes
  `apps/mobile/android/app/build/outputs/bundle/release/app-release.aab`. The script refuses an
  unsigned bundle. `npm run mobile:version -- <version> <versionCode>` bumps the store version
  before each upload.
- **iOS is generated on macOS.** `.github/workflows/ios.yml` runs `cap add ios`, generates the iOS
  icons/splash, syncs, adds the purpose strings/ATS exception and builds for the simulator without
  signing. TestFlight/App Store upload needs an Apple Developer account, a distribution certificate
  and an App Store Connect API key; `apps/mobile/store/ios-metadata.md` lists the steps. The iOS
  project is not generated on Windows; a Mac can run `npm run mobile:add:ios` and commit it with the
  purpose strings and ATS exception if a checked-in project is preferred.

## What the UI does at phone widths

- **Navigation is a drawer.** Below 700 px the sidebar is off-canvas; the top-bar button opens it,
  the scrim closes it, navigation closes it, Escape closes it, and while closed it is `invisible`
  so its links leave the tab order. (Before this, the narrow layout translated the sidebar away and
  the only toggle flipped a desktop grid column — a phone had no navigation at all.)
- The breadcrumb trail, the `Ctrl K` chip, and the *Create* label are hidden rather than squeezed.
- Panels that need a pointer and a big viewport — Workflows/Projects graphs, Code, the model and
  runtime admin tables — are **not** reworked into phone layouts. They are reachable and legible,
  but the honest place to use them is the desktop; forcing them into 390 px would be a worse
  product than saying so.

## Not implemented

| Thing | Why |
| --- | --- |
| On-device inference | The stack cannot run on iOS/Android (see above) |
| Push notifications | Needs APNs/FCM credentials and a public relay; neither exists |
| Background sync / offline writes | A queue that replays writes would need conflict rules the API does not have |
| QR pairing | No dependency for it; text + copy ships instead |
| Store uploads / on-device verification | The shell and release path are implemented (Phases 1–6), but the APK has not been launched on a device or emulator, the signed AAB has only been built with a throwaway key, Play upload needs the real keystore/secrets and TestFlight needs Apple credentials. The PWA remains the supported phone client until then. |
| Phone layouts for the graph and editor panels | A deliberate "use the desktop" rather than a cramped rework |

## Tests

| Rule | Where |
| --- | --- |
| The host answer explains itself (LAN off / no address / no account) | `routes/api/mobile.test.ts` |
| Pairing mints a revocable `lofi_` token, and never logs it | `routes/api/mobile.test.ts` |
| A device credential satisfies the transport gate, and only when the mount accepts it | `services/transportSecurity.test.ts` |
| Native-app origins: defaults, `none`, normalisation, the raw custom-scheme comparison | `services/mobileOrigins.test.ts` |
| A shell preflight is answered without a credential, a 401 keeps its CORS header, and media from a shell origin is allowed | `services/transportSecurity.test.ts`, `app.test.ts` |
| A paired device opens a socket without the launch token; a `read` token is refused; the shell origin opens with a device token, and is refused when the list is off | `websocket/index.test.ts` |
| URL parsing, origin normalisation, API/WS/media resolution | `lib/studioUrl.test.ts` |
| The remembered Studio, including a stale value | `lib/studioOrigin.test.ts` |
| Absolute API/WS targets and the fetch rewrite | `lib/transportFetch.test.ts`, `lib/api.test.ts` |
| Connect rules, the three-read probe, and the gate | `mobile/connectHelpers.test.ts`, `mobile/probe.test.ts`, `mobile/MobileShell.test.tsx` |
| The Keychain seam and the synchronous mirror | `lib/authToken.test.ts`, `mobile/secureStore.test.ts` |
| The app identity, WebView schemes and mixed-content switch | `apps/mobile/src/capacitorConfig.test.ts` |
| The generated Android manifest (LAN, microphone) | `apps/mobile/src/nativeProject.test.ts` |
| The store version format, environment-only signing, and the generated launcher icon/splash | `apps/mobile/src/nativeProject.test.ts` |
| Android back walks the shell history, or minimizes at the root | `apps/mobile/src/lifecycle.test.ts` |
| The Keychain/Keystore adapter | `apps/mobile/src/secureStore.test.ts` |
| The shell bundle is relative, CSP-bearing and token-free | `npm run mobile:build` — `scripts/build-mobile.mjs` |
| The Android debug APK builds (JDK 21 + SDK 36) | `npm run mobile:assemble:android` — `scripts/assemble-android.mjs` |
| Icons/splash regenerate from the brand SVG | `npm run mobile:assets` — `@capacitor/assets` Easy Mode, 74 resources |
| A signed release bundle (needs a keystore) | `npm run mobile:bundle:android`; CI verifies the AAB with `jarsigner` |
| Downloads: browser anchor, native hand-off, native saver | `lib/services/downloadFile.test.ts`, `apps/mobile/src/downloads.test.ts`, the four panel `use*Downloads` tests |
| Microphone permissions declared for the WebView's request | `apps/mobile/src/nativeProject.test.ts` |
| The connected-shell connection banner | `mobile/connection.test.ts`, `mobile/ConnectionBanner.test.tsx` |
| This-device card, unpair/disconnect and session sign-out | `mobile/session.test.ts`, `.../MobileThisDeviceSection.test.tsx`, `.../rowsForSurface.test.ts` |
| A paired device revoking its own token | `apps/server/src/routes/api/mobile.test.ts` |
| The same route table with hash and browser history | `routes/router.test.ts` |
| Media resolved at render with `crossOrigin` | `components/chat/ChatMediaGallery.test.tsx`, `components/panels/agents/parts/shared/AgentAvatar.test.tsx` |
| The drawer opens, closes and leaves the tab order when closed | `components/layout/Layout.test.tsx` |
| The card's copy is never empty and never prints the token | `panels/settings/mobileHelpers.test.ts` |
| The worker registers in production only | `lib/pwa.test.ts` |
| **The whole flow, over real HTTP and WebSocket** | `npm run test:mobile` — `scripts/mobile-smoke.mjs`, 17 checks, self-hosting |
| **The cross-origin shell flow, over real HTTP and WebSocket, without LAN mode** | `npm run test:mobile:shell` — `scripts/capacitor-smoke.mjs`, 25 checks, self-hosting |
