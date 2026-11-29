# Testing

The conventions every suite in this repo follows, why they are what they are, and
where the gates live. Written after the coverage ratchet was first made real (see
`refactor/09-test-coverage-plan.md`).

## Where the gates are

| Workspace | Config | Command |
| --- | --- | --- |
| all workspaces | `scripts/test-all.mjs` (spawns vitest per workspace) | `npm test` / `npm run test:coverage` |
| `apps/server` | `apps/server/vitest.config.ts` (node) | `npm test -w @lofiaistudio/server` |
| `apps/server` (end to end) | `apps/server/vitest.e2e.config.ts` — boots the real app on a real port | `npm run test:e2e` |
| `apps/server` (mobile clients) | `scripts/mobile-smoke.mjs`, `scripts/capacitor-smoke.mjs` — boot the compiled server | `npm run test:mobile` / `npm run test:mobile:shell` |
| `apps/web` | `apps/web/vite.config.ts` (jsdom, `src/test/setup.ts`) | `npm test -w @lofiaistudio/web` |
| `apps/mobile` | `apps/mobile/vitest.config.mts` (node; the Capacitor config/data and generated-manifest assertions) | `npm test -w @lofiaistudio/mobile` |
| `packages/shared` | `packages/shared/vitest.config.ts` (node) | `npm test -w @lofiaistudio/shared` |
| the shell bundle | `scripts/build-mobile.mjs` — builds `apps/web`'s second entry and asserts the output | `npm run mobile:build` |
| the Android debug APK | `apps/mobile/android/gradlew assembleDebug` (JDK 21 + SDK 36) | `npm run mobile:assemble:android` |
| the Android icons/splash | `@capacitor/assets` from `apps/mobile/assets/logo.svg` | `npm run mobile:assets` |
| the signed Android bundle | `scripts/bundle-android.mjs` — four env variables, no committed keystore | `npm run mobile:bundle:android` |

`npm run test:e2e` is **opt-in and outside `npm test`**: `apps/server/src/e2e/smoke.e2e.test.ts`
builds the app with `createApp()`, serves it on an ephemeral port, attaches the WebSocket router, and
walks the first run in order — health, the launcher-token gate on `/api`, the token-only `/ws` gate,
registering the owner, the session gate that registering turns on (`/api` *and* `/ws`), and one chat
message. It is the only suite that asserts the transport guards end to end, and it lives in its own
config so a unit run never pays for a boot.

`npm run test:mobile` and `npm run test:mobile:shell` are opt-in for the same reason, and they cover
a surface no unit test can. The first pairs a device in **LAN mode** and drives HTTP + WebSocket with
only the `lofi_` token. The second runs **without** LAN mode — which would relax the origin allowlist
and make every check pass for the wrong reason — and proves the native shell's cross-origin path: a
preflight, an authorized GET with the shell `Origin`, a 401 that keeps its CORS header, media from
the shell origin, and a socket at both Capacitor origins. Both self-host the compiled server, so run
`npm run build -w @lofiaistudio/server` first.

`npm run mobile:assemble:android` is opt-in for the same reason: it needs JDK 21 and Android SDK 36,
not a browser, and writes an uncommitted debug APK. `npm run mobile:assets` regenerates the 74
Android icon/splash resources from the brand SVG; the generated files are committed, so an ordinary
test run never needs the generator.

`npm run mobile:bundle:android` is the signed counterpart to the debug build. It refuses to run
without `LOFIAISTUDIO_ANDROID_KEYSTORE`, `…_KEYSTORE_PASSWORD`, `…_KEY_ALIAS` and `…_KEY_PASSWORD`,
so a release can never silently fall back to debug signing; `.github/workflows/android-release.yml`
decodes the keystore from secrets and verifies the AAB with `jarsigner`. The signed path was
exercised locally with a throwaway one-day key (5.0 MB AAB, `jarsigner -verify` exit 0); the key and
the test-signed AAB were deleted, and no signing material is in the repo.

The Phase 4 download hand-off and the connected-shell connection banner are covered by unit tests
in the web and mobile workspaces (the mobile workspace's coverage floor is 100%). The microphone
permissions are asserted against the generated Android manifest. The APK build is the only native
check that needs the SDK; there is no device/emulator suite yet.

Phase 5's This-device card, the forget/disconnect helper and the surface-aware search are covered
by `mobile/session.test.ts`, `.../MobileThisDeviceSection.test.tsx` and
`.../rowsForSurface.test.ts`; `routes/api/mobile.test.ts` pins a paired device revoking its own
token.

Phase 6's store version, environment-only signing and generated launcher icon/splash are asserted
by `apps/mobile/src/nativeProject.test.ts` (the mobile workspace is 33 tests). The signed AAB and
the iOS build are intentional non-unit gates: the first needs a real keystore, the second needs
macOS + Xcode (`.github/workflows/ios.yml`). The on-device launch, Play upload and TestFlight are
manual checks until a device and store credentials exist.

Coverage is **blocking in CI** (`.github/workflows/ci.yml` runs `npm run
test:coverage`). The thresholds in the per-workspace configs are **floors at the measured
baseline**, not aspirations: a regression below one fails the run. Raise a floor in
the same change that earns it.

## Store isolation

`apps/server/vitest.config.ts` loads `src/test-utils/isolateStore.ts` as a **setup file**. It creates a
fresh temp directory and sets `LOFIAISTUDIO_CONFIG_DIR` before the test module is imported.

That ordering is the whole point. A suite that assigns the variable in its own body is already too
late for a **static** import: ES module imports evaluate first, so the repositories, the agent-run
recorder or the WebSocket router open the default store while the assignment waits its turn. Test
agent runs, activity rows and stuck `running` rows then appear in the real Studio store. The setup
file closes the hole for every suite at once. A suite that needs a specific directory still overrides
the variable, preferably before a dynamic import.

`db/index.ts` is the backstop: under Vitest it throws if no explicit store location is configured, so
a missing setup file fails loudly instead of writing to the real database.

## Picking a style

| The thing under test | Style | Example |
| --- | --- | --- |
| Pure logic (filters, derivations, parsers) | plain unit test, no DOM, no mocks | `panels/activity/activityHelpers.test.ts` |
| A React panel or part | Testing Library + **MSW** for the wire | `panels/users/UsersPanel.test.tsx` |
| A hook that owns behaviour (a "one write surface") | `renderHook` + MSW, asserting the **request body** | `panels/settings` hooks |
| A store | `installMemoryStorage()` + `setState` reset | `stores/serversStore.test.ts` |
| A server route | supertest against a router on an isolated config dir | `routes/api/inbox.test.ts` |
| A server service with a seam | the module's own injectable seam (client, transport, clock) | `services/email/imapWatcher.test.ts` |
| An adapter that speaks HTTP | `vi.stubGlobal('fetch', …)` + a real `ReadableStream` body | `adapters/ollama.test.ts` |

## Faking the wire

**On the web, MSW is the only way** (`src/test/msw.ts`). Three styles used to
coexist — real `Response` objects handed to a stubbed `fetch`, hand-rolled
duck-typed `{ ok, status, json }` objects that were not `Response`s at all, and
assertions on `fetch.mock.calls` to infer what a server would have seen. Handlers
state the contract instead (method, path, request) and the client runs its real
code path. `installMsw()` fails the test on an unhandled request rather than
letting it reach the network.

**On the server, `vi.stubGlobal('fetch', …)` is the norm**, because there is no
service worker to run MSW in and the adapters are the boundary being pinned. Use a
real `ReadableStream` for a streaming body, so the parser is exercised rather than
mocked around.

No duck-typed response doubles anywhere. If a test needs a `Response`, it builds
one.

## Mock fidelity — the trap this codebase keeps hitting

A stub that is more permissive than the real thing hides what it stands in for.
Every one of these was a real find, and each is now written down in the suite that
hit it:

- A repository stub that returned rows **by reference** made a `delete` look like it
  worked; returning copies (as the real store does) turned it into a failure.
- A `measureSkillRun` stub that ignored the `httpStatus` picker left the picker
  uncovered *and* left the recorded status unasserted (`agentTools/skillTools.test.ts`).
- A fetch double that **ignored its abort signal** left a cancelled download stuck in
  `downloading`, so the cancellation path never ran (`modelDownloadManager.test.ts`).
- A 3D history stub that reported meshes under `models` (the *classifier's* name) rather
  than `meshes` (the wire name) made every run poll to timeout.
- Asserting a model's status via `getModels()` proves nothing: that call re-fetches and
  rebuilds the list, resetting every status.

## Things that persist across tests

Repositories and mock objects accumulate within a file. So:

- a lookup by key returns the **first** match ever recorded — assert the *most recent*
  match (`latestEvent(title)` is the shared shape for activity rows), or
- set the fixture explicitly with `replace([...])` when the assertion is exact.

`beforeEach` resets every stub. A test that stubs a *rejection* against a
synchronous call is not testing the catch — `mockRejectedValue` hands a sync caller
a rejected promise, which is truthy.

## Accessibility

Two tools, and they do not overlap (`src/test/axe.ts`):

- `eslint-plugin-jsx-a11y` is static and catches clickable `div`s and missing
  handlers; it reports **nothing** for `<button><Icon /></button>`.
- `axe-core` catches the icon-only button (`button-name`) and the orphaned label; it
  reports nothing for a clickable `div`.

Every suite that renders a component runs an axe assertion. **Scope it to
`document.body` for anything that portals** (every Radix dialog): a container-scoped
scan reports *clean*, which is worse than no assertion. jsdom applies no CSS, so
`hidden`/`sr-only` hide nothing — give the element a name anyway.

## Time and the clock

Pin the clock when an assertion reads it (`vi.useFakeTimers({ toFake: ['Date'] })` +
`vi.setSystemTime`), and build timezone-sensitive expectations from local day keys
rather than fixed `…Z` instants — a UTC timestamp lands on a different local day
depending on where the suite runs.

## The server's coverage caveat

`apps/server/vitest.config.ts` **excludes `src/integration/**` from coverage**. Those
suites still run and still fail the build, but they do not count toward the numbers —
so a module exercised only by an integration test reads as uncovered. Route-level
supertest suites exist alongside them for exactly that reason.

## Deliberately uncovered

Kept in the denominator rather than excluded, per `refactor/08`:

- `apps/server/src/index.ts` — the process entrypoint; it binds a port on import.
- Barrel files (`agentChatTools.ts`, `services/email/index.ts`, `packages/shared/src/index.ts`).
- `packages/shared/src/types/**` — type-only.
- `src/test/**` and `test-utils/**` — test infrastructure.

Excluded outright, with the reason in the config:

- `apps/web/src/app.tsx` — the Vite entrypoint, the web's counterpart to `index.ts` above: it imports
  the stylesheets and calls `ReactDOM.createRoot(...).render(...)` at module scope, so a test could
  only assert against a mocked ReactDOM.
- `apps/server/src/e2e/**` — the opt-in smoke, which boots the whole app; it is run by
  `npm run test:e2e` and not by the unit net.



**Rule:** when a stub disagrees with the module it replaces, fix the stub — never
weaken the assertion.
