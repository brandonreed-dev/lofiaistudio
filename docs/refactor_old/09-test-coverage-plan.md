# Test Coverage Plan (Phase 0 landed)

The plan that closed the gap between "the suite is green" and "the gate is real",
plus the work still outstanding. Read with `docs/context/testing.md` (the
conventions) and `08-completion.md` (the refactor record).

## Where the net stands now

| Workspace | Tests | Coverage (stmt/branch/func/line) | Floors |
| --- | --- | --- | --- |
| `apps/server` | 151 files / 2,302 tests | 90.13 / 79.97 / 90.87 / 91.71 | 90 / 79 / 90 / 91 |
| `apps/web` | 186 files / 2,396 tests | 72.73 / 64.15 / 70.27 / 72.61 | 72 / 64 / 70 / 72 |
| `packages/shared` | 18 files / 216 tests | 84.67 / 68.70 / 81.64 / 87.63 | 84 / 68 / 81 / 87 |

Every floor is the measured figure rounded down, so each gate fails on a regression
and passes today. `npm run test:coverage` is now a **blocking CI step**.

## Phase 0 — what landed

### 1. Five red tests, reconciled against the code

All five pinned the state *before* commit `cb8b244` ("UX Updates"), which was
deliberate and is newer than the `docs/context` pages describing them (those were
written 2026-10-20 and moved, not edited, on 10-24). The code is the contract, so the
tests and the docs moved to it, with the reason written down in each:

| Test | Was asserting | Now |
| --- | --- | --- |
| `dashboard/dashboardHelpers.test.ts` | nine KPI cards including `spend` | eight: the Cloud-spend card was retired (it read `$0.00` on a local-first install) |
| `dashboard/DashboardPanel.test.tsx` | the local-first banner's text | the banner is not mounted (the Resources/Today/Live-activity row replaced it); the "Active agents" card is the readiness gate the banner assertion used to provide |
| `image`/`video`/`model3d` `*Panel.test.tsx` | the parameters rail starts **open** | it starts collapsed; the header's `Parameters` button opens it (with `aria-pressed` pinned in the image panel) |

`docs/context/dashboard.md` and `docs/context/panel-refactor-pattern.md` were
corrected for the retired card and the unmounted banner, and the dead residue of that
commit was removed (`DashboardBanner` import, the commented JSX, the unused `spend`
sums, the `spend` entry in `KpiKey`/`ICONS`).


### 2. Twelve server coverage floors restored

The suite was green while **32 per-file thresholds failed** — code had been added
without tests. Each is now covered at the line level:

| File | Uncovered | What was missing |
| --- | --- | --- |
| `adapters/ollama.ts` | 298-318, 450, 476 | **`embedTexts`** (the vectors capability) and the completion usage listener; `usageFromOllama` also had an unreachable branch, simplified away |
| `agentTools/skillTools.ts` | 90 | the `httpStatus` picker — the test stub was ignoring it (a mock-fidelity gap) |
| `routes/api/skills.ts` | 52-246 | four validator branches, two restore 404s, and the three catch blocks |
| `routes/api/calendar.ts` | 70-123 | the whole **calendar-sync surface** (`/sources`, `/sync`, `/sync/:accountId`) plus the schema guards and the nameless-row message |
| `routes/api/dashboard.ts` | 32-173 | the recorded-run figures, the timezone fallback, the agent-run window, the metrics catch |
| `routes/api/image.ts` / `model3d.ts` | 12 branch blocks | the failure activity rows, the `unknown error` copy, and the `studioResponse.runtime ?? runtime` fallback (reachable only with an unstamped model) |
| `routes/api/inbox.ts` | 378 + 14 blocks | the calendar sign-in attach/release on **both** create and update, the payload defaults, un-star, the refused move, the calendar-scope device-code start, the poll failure |
| `routes/api/chat.ts` | 209-210, 325 | the vanished-message 404, the summarize token listener, the bodyless-request defaults, the "Assistant" label |
| `routes/api/webhooks.ts` | 40 | a throwing job-event listener, and the router with no `emit` wired at all |
| `routes/api/workflowRunner.ts` | 64, 201, 245 | the throwing emit and the two text-node usage listeners (local + cloud) |

Two thresholds moved rather than being chased, each with the reason in the config:

- `routes/api/calendar.ts` branches 100 → **98**: the delete handler's `if (existing)`
  guard is unreachable (the lookup and the remove happen in the same tick).
- `routes/api/audio.ts` → **94 / 79 / 100 / 93**: four `model.type` re-checks the
  resolvers already make, plus the inert legacy cloud path below.

### 3. Findings worth carrying forward

- **The legacy audio endpoints' cloud opt-in cannot fire.** `POST /stt` and
  `POST /tts` call `cloudTranscribe`/`cloudSynthesize` with `runtime: undefined`, and
  those helpers only consult a provider when one is *named* — so a registered cloud
  provider is never reached and the request always falls through to local resolution.
  Pinned as current behaviour in `audio.test.ts` ("cannot reach the cloud path from
  the legacy endpoints"); making it real means teaching the legacy request schemas a
  provider, which is a behaviour change with its own review.
- **Six `req.body || {}` fallbacks are unreachable** under `express.json`
  (body-parser leaves `req.body` as `{}` when it skips parsing). `chat.ts`'s branch
  floor is 95 rather than 100 for that reason, and the bodyless-request tests document
  it.
- **The ratchet was asymmetric.** The server's global floors sat ~14 points below
  reality while the per-file pins sat above it; the web's global floors were 35/31/32/36
  against a measured 72.73/64.14/70.27/72.60. Both directions are now corrected.

### 4. Gate mechanics

- `test:coverage` added to `apps/server` and `packages/shared` (only `apps/web` had
  it, so the documented per-package command failed in two of three workspaces).
- CI runs `npm run test:coverage`, not `npm test`.
- `docs/context/testing.md` written: where the gates are, how to pick a style, MSW vs
  `vi.stubGlobal`, the mock-fidelity rules, the accumulation traps, axe scoping, the
  clock rules, and the server's `src/integration/**` coverage exclusion.
- The last `globalThis.fetch = …` outlier (`model3dStats.test.ts`) migrated to MSW,
  with the transport-failure case added.

## What is still outstanding

### Phase 2 — in progress: server modules with no direct test

**Closed in this pass** (each now has its own suite and a per-file pin, and the server's
global floor rose 86 → 88 / 76 → 77 / 87 → 89 / 87 → 89):

| File | Was | Now | What the suite pins |
| --- | --- | --- | --- |
| `adapters/base.ts` | 20% | 100% | the capability narrowings, the status-listener fan-out (including a throwing listener), `fetchJson`'s header merge, and `streamResponse`'s SSE framing — including a JSON object split across two chunks, the case the loops it replaced used to drop |
| `adapters/index.ts` | 29% | 100% | registry tolerance: an adapter that cannot list models does not hide one another owns; a failing status probe shows as offline without losing the others; the registration order (built-ins first) |
| `adapters/openaiEmbed.ts` | 0% | 100% | the embeddings wire protocol: positional pairing, `index` ordering, the length-mismatch refusal, the empty-vector refusal |
| `adapters/cloud/openai.ts` | 13.5% | 100% | the catalog filter (only chat-capable ids), the image endpoint's defaults and error body, both audio endpoints' multipart/format/voice rules |
| `scheduler/index.ts` | 0% | 100% | the tick fires a due job against its own run endpoint, advances `nextRunAt`, disables an expression the parser rejects, and survives a failed call |
| `scheduler/emailScheduler.ts` | 0% | 100% | the send-later tick, including that a failed tick does not kill the interval |
| `websocket/groupChatHandler.ts` | 7.7% | 100% | the payload defaults, the `defined()` spreads (an absent option stays absent), and the error frame a failed orchestration sends |
| `routes/api/userSessions.ts` | 33% | 100% | every account's live sessions newest-first, revoked/expired excluded, and no `tokenHash` on the wire |
| `routes/api/organizationMembers.ts` | 57% | 100% | every membership across organizations, and that the route has no write surface |
| `services/runtimes/index.ts` | 25% | 75% | the endpoint accessors (re-read per call, so a Settings edit lands) and start/stop; the rest needs a real process launch |
| `services/channels/index.ts` | 46% | 88% | which channels get polled at boot, the per-channel controls, and `withRelayPaused`; the rest needs a live Telegram round trip |
| `services/email/EmailAIService.ts` | 14.8% | **99%** | the prompt each feature builds, the JSON parsed back out of a reply (fences included), the cache written onto the message row, the writing-style upsert, the usage row per operation, and every "no adapter / model answered nonsense" fallback |
| `services/email/EmailSendService.ts` | 49% | **100%** | the message handed to nodemailer (incl. base64 attachments and the reply headers), the queue's edit/cancel rules, and each per-row outcome of a due-email pass — including the "write the array the loop mutated" rule |
| `httpSkillExecutor.ts` | 19% | **100%** | `executeHttpSkillRequest`: the three-way input merge, endpoint templating (and the refusal when it cannot be filled), the GET/POST body+header rules, the reddit User-Agent, and JSON-vs-text bodies — the gap `refactor/01` recorded |
| `services/calendar/calendarProviders.ts` | 0% | **100%** | the protocol decision (CalDAV vs Graph vs needs-auth, with each provider's own message), discovery skipping, and both providers' list/create/update/delete mapping incl. the ref fallbacks |

**Closed in sweep 3** (the Studio dispatch surface, the cloud providers, the vector indexer and
the pure mappers; the server's global floor rose 90 → 91 / 79 → 81 / 90 → 91 / 91 → 92):

| File | Was | Now | What the suite pins |
| --- | --- | --- | --- |
| `responses.ts` | 55% | **100/98/100/100** | the content/input helpers, chat-vs-completion (and the `operation` override), the local-vs-cloud opt-in rule for text, video and audio, both audio wrappers, and every refusal (`Text model not found`, `… adapter not connected`, `does not support video generation`, the modality fallthrough) |
| `routes/api/responses.ts` | 55% | **100%** | the body schema, both envelopes, and the one thing only the route does: one usage row per request — completed or failed — with the runtime and tokens read from the **response**, not the request |
| `adapters/cloud/anthropic.ts` | 74% | **100%** | the `x-api-key` + `anthropic-version` headers, the system prompt hoisted out of `messages`, `complete()` as one user message, the catalog filter, every error arm, and the whole SSE parser (split events, `content_block` text, invalid JSON, no `[DONE]`, output-only usage) |
| `adapters/cloud/deepseek.ts` · `openrouter.ts` · `openaiCompatible.ts` | 100/100/95 | **100%** | what the base class supplies when a subclass overrides nothing (the default catalog filter and display name, the trailing-slash trim, the GET/POST header split) and OpenRouter's attribution headers on **both** verbs |
| `services/vectors/vectorIndexer.ts` | 73/62 | **98/96/100/100** | the incremental rules (skip on size+time, refresh on hash alone, replace a changed file, empty a file with no text), the three caps, both dimension refusals, the walk's bounds and skips, the error row a failed run leaves, ranking and the scan cost, and which runtimes can embed |
| `services/storageSources.ts` | 95/75 | **100%** | per-call root resolution, the traversal guard, the segment encoding in `mediaUrlFor`, and the label fallback |
| `services/activity/{usage,agentRun,skillRun}Activity.ts` | 100/75 indirect | **100%** | the "one measurement, two records" guarantee: the copied telemetry, the outcome tables, the trigger vocabulary, and that an absent field stays absent rather than becoming zero |
| `services/repositories/collection.ts` | 100% indirect | **100%** (pinned) | the boundary every domain repository goes through; the floor now records that it must stay covered |

Three findings came out of this sweep, all pinned in the tests rather than "fixed":

- **`options.relativePath` on a vector index run is inert.** It is used both as the folder to
  walk and as the equality test each walked file must pass: a file path cannot be walked
  (`readdirSync` refuses it) and a folder path can never equal a file's relative path, so the run
  is always over zero files. Nothing calls it either — both panel call sites send `{ id }`.
  Pinned in `vectorIndexer.test.ts` as "cannot actually re-index a single file".
- **The containment check in `resolveInsideSource` has no separator.** `target.startsWith(root)`
  accepts a sibling whose name merely begins with the root's (`<config>/outputs-evil` for
  `<config>/outputs`). Measured reachability: the static `/api/files/:sourceId` mount uses
  `express.static`, whose own resolution *is* separator-aware, so no file is served through the
  hole; the listing routes do go through the guard, so the effect there is a listing of a sibling
  inside the same parent. The one-line fix is `root + sep`; it is not applied because narrowing
  the guard changes what those routes accept.
- **`if (!entry.isFile())` in the indexer's walk is unreachable on Windows** (it needs a socket or
  a FIFO in a directory listing), as are the walk's `if (truncated)` entry guard and the
  `embeddings[index] ?? []` default. Named in the suite; the per-file pin is 98/96 accordingly.

**Closed in sweep 4** (the job-event seam and the Unsloth adapter; the server's global floor
rose 91 → 92 / 81 → 82 / 91 → 92 / 92 → 93):

| File | Was | Now | What the suite pins |
| --- | --- | --- | --- |
| `services/jobs/jobEvents.ts` | 61/33 | **100%** | the seam's contract rather than its plumbing: a no-op before boot, never throwing or rejecting (a source is mid-work when it emits), a failing dispatch logged rather than propagated, both wired sources (`agent.run.failed` with the agent name / empty error / optional schedule, `output.created` with the count), the once-per-process registration, and what `resetJobEvents` detaches |
| `adapters/unsloth.ts` | 62/70 | **99.65/97.58/100/100** | 991 lines: `loadModel`/`unloadModel` through the app's own routes (GGUF filename, the resident text/audio no-op, the emitted transitions, the error status), the catalog-vs-status fallbacks for video and audio models, the whole video job (start → poll → archive, the stale-record rule, the failure and timeout arms), `imageToImage` as an edit, the audio payload normaliser (data URL / percent-encoded / http / bare base64, every extension), and `failureMessage`'s two degraded arms |

Two findings came out of this sweep:

- **`generateVideo`'s `if (!videoFile)` guard cannot fire.** The url list has exactly one entry
  and `persistOutputs` answers one entry per input — a failed download keeps the *original* URL —
  so `[videoFile]` is always truthy. Named in the suite; the file's floor is 99/97 accordingly.
- **Three more defaults are unreachable by construction** in the same file: `(owner ?? '')` in
  both name helpers (`String.split` always yields at least one element) and `lines.pop() ?? ''`
  in the SSE reader (same reason).

**Closed in sweep 5** (the socket layer and the generic local runtime adapter; the server's
global floor rose 92 / 82 / 92 / 93 → 92 / 83 / 92 / 93 on branches):

| File | Was | Now | What the suite pins |
| --- | --- | --- | --- |
| `websocket/index.ts` | 69/83 | **99.05/95.83/92.85/99** | every refusal `resolveChatTarget` can produce (a cloud provider with no text, an adapter that cannot chat, an unreachable one, and the same two on the legacy path), **both** guards (the launcher's process token in a query *or* a header, and the user's session when accounts are enforced — including a real session opening the socket), both broadcast sources (a model-status event, a download event) and the running-download list a new client gets, an unknown frame type, a non-JSON frame, the mid-flight room close that aborts the controller, and a registry without `getAll` |
| `adapters/openaiCompatible.ts` | 69/75 | **100%** | `embedTexts` (the unconfigured refusal, the wire call, the forwarded abort signal), `complete`, `connect` (success, a refused server, no endpoint at all, a non-Error throw), `disconnect`, and `getSupportedModalities` — five methods that had never been called |

One finding came out of this sweep:

- **The socket-level `error` handler is unreachable from a test.** `ws.terminate()` reports as a
  clean close, so reaching it needs a protocol-level failure on a raw TCP socket. The handler
  stays (a `send` racing a client's close must not become an unhandled `error` event) and the
  file's floor is 99/95 accordingly, with the three `req.url ?? ''` defaults — an upgrade request
  always has a URL — named alongside it.

Two supporting changes came out of the earlier sweeps:

- **`hookTimeout: 30_000` on the server workspace.** With 148 files running in parallel,
  `inbox.test.ts`'s `beforeAll` — which imports the whole email tree and opens its own
  SQLite database — timed out at the 10 s default. Measured: it passes alone in ~2 s.
- **`cloud/openai.test.ts` rewritten.** It assigned `globalThis.fetch` directly and handed
  back duck-typed `{ ok: true }` objects that were not `Response`s, with two
  `@ts-expect-error` lines. It is now `vi.stubGlobal` with real response shapes, and it
  covers the file rather than 13.5% of it.

**Still to do**, worst-first as measured after sweep 5 (server 92.92 / 84.09 / 93.06 / 94.19):

- `routes/api/code.ts` (74/79) and `routes/api.ts` (77/80) — the two route surfaces that no
  suite drives directly.
- `services/channels/channelService.ts` (76/83) and `services/email/EmailSyncService.ts`
  (77/86) — both covered only through their integration suites, which the coverage include
  excludes; they are the two largest "measured through a seam" files left.
- `services/agents/aggregateAgentRuns.ts` (78/90) and `services/agents/agentTaskRunner.ts`
  (83/91) — the agent-schedule chain's arithmetic and runner.
- `src/db/index.ts` (89/68) and `services/repositories/index.ts` (79/100) — the store's own
  modules; the db layer's branches are the low half.
- `services/email/{emailOAuth,imapActions,imapWatcher}.ts` (81-84) — the IMAP/OAuth paths a
  test cannot drive without a live mailbox.
- `websocket/chatHandler.ts` (88/91) — the chat turn's own recording and fallbacks.
- `services/modelDownloadManager.ts` (84/90), `adapters/{llamaCpp,transformers,wav}.ts`
  (87-88), `services/calendar/{caldavClient,graphCalendar}.ts` (87-90),
  `services/comfyWorkflowLibrary.ts` (89), `routes/api/{license,vectors,security}.ts`
  (88-89) — the long tail, each one or two arms short of its own floor.

| Target | Why it is still worth doing |
| --- | --- |
| `routes/api/audio.ts` activity copy | the branch floors there are the four unreachable guards plus the inert legacy cloud block; the *reachable* remainder is the failure/success message copy on both directions (`?? 'local'`, `?? 'unknown error'`) |
| `routes/api/chat.ts` `req.body || {}` | unreachable today; a route mounted without `express.json` would need them, and the floor documents that |
| server integration for the **agent-schedule chain** | `taskSchedules` → run → `agentRuns` → Activity row is load-bearing (`docs/agents.md`) and is only covered through unit seams. `src/integration/**` does not count toward coverage, so this is about wiring confidence, not the number |

### Phase 1 — reachable gaps the restored pins did not need

| Target | Why it is still worth doing |
| --- | --- |
| **`src/test-utils/**` in the server's denominator** | `refactor/08` excluded test infrastructure in the web workspace (`src/test/**`: `axe.ts`, `msw.ts`, `setup.ts`, `utils.ts`) because it "is test infrastructure rather than application code"; the server keeps its own (`isolatedStore`, `transportAuth`, `logCapture`, `legacyCipher`, `sharedTestLoaders`, `cleanupStore`) in the denominator, and `docs/context/testing.md` records that as deliberate. Nothing in `src/` outside a test imports any of it. Measured both ways: 91.4/82.06/91.6/92.83 with it counted, 91.49/82.17/92.14/92.91 without. Whichever way it goes, the two workspaces should agree and the floors should be re-baselined with the change |
| `routes/api/audio.ts` activity copy | the branch floors there are the four unreachable guards plus the inert legacy cloud block; the *reachable* remainder is the failure/success message copy on both directions (`?? 'local'`, `?? 'unknown error'`) |
| `routes/api/chat.ts` `req.body || {}` | unreachable today; a route mounted without `express.json` would need them, and the floor documents that |
| server integration for the **agent-schedule chain** | `taskSchedules` → run → `agentRuns` → Activity row is load-bearing (`docs/agents.md`) and is only covered through unit seams. `src/integration/**` does not count toward coverage, so this is about wiring confidence, not the number |

### Phase 2 backlog — measured 0% or under 50% when this plan was written

Superseded in part by the pass above; this is the original measured list, and the
entries the pass closed are the ones in its table.

- `adapters/openaiEmbed.ts` (0%) — the vectors embedding wire protocol.
- `scheduler/index.ts` (0%) and `scheduler/emailScheduler.ts` (0%) — the cron tick and
  the send-later queue (`dueSchedules.test.ts` covers the pure rule only).
- `services/calendar/calendarProviders.ts` (0%).
- `services/email/EmailAIService.ts` (15%), `EmailSendService.ts` (49%),
  `EmailSyncService.ts` (no direct test) — the Inbox AI and the sync engine.
- `services/vectors/vectorIndexer.ts` (no direct test) — the incremental rules
  (`size`+`modified_at` skip, `content_hash` confirm, caps, transactional replace).
- `services/repositories/collection.ts` — the layer under every route, including the
  `Patch<T>` clear-a-key semantics.
- `services/storageSources.ts` — the traversal guard shared by Storage, Code and the
  indexer.
- `services/activity/{usageActivity,agentRunActivity,skillRunActivity}.ts` — the three
  mappers behind the "one measurement, two records" guarantee.
- `services/jobs/runSchedule.ts`, `agents/agentTaskRunner.ts`,
  `agents/aggregateAgentRuns.ts` (46%).
- `services/channels/channelService.ts` and `routes/api/channels.ts` — covered only by
  `channels.integration.test.ts`, which the coverage include excludes.
- `adapters/base.ts` (20%), `adapters/index.ts` (29%), `adapters/openaiChat.ts`,
  `adapters/cloud/openai.ts` (14%).
- `routes/api/modelResolver.ts`, `text.ts`, `responses.ts`, `auth.ts`,
  `userSessions.ts`, `organizationMembers.ts`, `registerApiRoutes.ts`.
- `websocket/groupChatHandler.ts` (8%).
- `services/auth/securityPolicy.ts` — the defaults must not be shared between calls
  (the bug `docs/users.md` records).

### Phase 3 — web data layer

- `lib/queries/*` with no direct test: `users`, `storage`, `vectors`, `settings`,
  `calendar`, `skillRuns`, `skillVersions`, `agentRuns`, `license`, `security`,
  `inbox`. Panel tests reach them through MSW, but the cache key and the invalidation
  prefix are the hook's own contract.
- Remaining services: `videoService`, `model3dService`, `agentService`, `authService`,
  `downloadEvents`, `downloadFile`, `ws`, `wsUrl`, `dashboardExport`.
- Small libs: `format`, `formatMetrics`, `keyboard`, `windowRange`, `transportToken`,
  `authToken`, `queryClient`, `syntax`, `languageIds`, `utils`, `editor/theme`,
  `editor/useIsDark` — and they are where the duplication clusters
  (`refactor/08`, "small duplications left in place") can be pinned before merging.
- Untested stores: `activityStore`, `agentsStore`, `jobsStore`, `tasksStore`,
  `usersStore`, `calendarStore`, `integrationsStore`, `workflowsStore`, `appStore`,
  `settingsStore`, `audioStore`, `orchestrationUi`.
- `stores/shared/*` factories without tests: `cappedHistory`, `galleryView`,
  `promptTemplates`, `savedConfigs`, `starredItems`, `streaming`, `tagging`,
  `storageKeys`, `reactions`.

### Phase 4 — web components and hooks

- `components/layout/CommandPalette.tsx`, `hooks/useNavBadges.ts`, `ResourceRow`,
  `CheckMark`.
- `components/ui/dialog.tsx` (mocked by 15 test files, so the real one is unverified),
  `button`, `field`, `switch`, `metrics`, `popover`, `reaction-bar`,
  `tool-call-indicator`, `panels/SimpleGrid.tsx`.
- `routes/routePaths.ts`, `routes/router.tsx`, `routes/viewTypes.ts`, `app.tsx` — the
  URL-as-source-of-truth contract and the `/roles → /users?tab=roles` redirect.
- The per-panel **"one write surface"** hooks (`useAgentActions`, `useTaskBoard`,
  `useJobActions`, `useUserActions`, the integrations/settings/servers/storage hooks,
  the modality `use*Actions`/`use*Generation`, `useInboxHotkeys`), asserting the
  **request body** — that is where the payload hazards live (a blank secret must not be
  sent; a cleared field must be sent as an empty value; provider and model move
  together).
- `parts/**` stays covered through its panel: a part earns its own test when it owns
  logic or its own state, not because the file exists.

### Phase 5 — end-to-end, or a recorded decision

There is **no E2E test at all**: the Playwright smoke file was deleted by
`refactor/07` Step 12 and `playwright-core` remains a root devDependency used only by
`scripts/debug-ui-chat.mjs`. Either:

- reinstate a three-flow smoke (boot → create the owner account → send one chat
  message) as an opt-in `test:smoke` script, using the installed Chrome via
  `playwright-core`, kept out of `npm test`; or
- drop the dependency and record in `08-completion.md` that E2E is out of scope for
  v0.1.

The first is preferred: the per-launch token plus Host/Origin allowlist path
(`refactor/07` Step 6) is security-critical and has no end-to-end cover.

### Phase 6 — documentation

- Keep each `docs/context/*.md` **Tests** table true as suites land.
- `docs/contributors.md` and `docs/credits.md` are still 0-byte stubs
  (`docs/context/license.md` records the gap).

