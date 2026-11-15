# Completion Record — v0.2.0

What has actually landed, with evidence. A phase is not "done" until the row below points at a
file, a test or a command that proves it. `07-refactor-plan.md` is the plan; this is the record.

## Phase status

| Phase | State | Evidence |
| --- | --- | --- |
| 0 — Baseline & scaffolding | **done** | four manifests at `0.2.0`; `CHANGELOG.md`; `engines >=22.13.0`; `.nvmrc`; CI matrix `[22, 24]`; baseline measured (below) |
| 1 — Correctness | **done** | I-1…I-5, I-15, I-16, I-18, I-26 closed; **I-6 / I-7 / I-27 / I-40 closed by the security pass** (three were already true in the tree; the fourth is an npm CLI limitation, recorded) |
| 2 — Shared contracts | **done** | I-23 closed: the five weak modules covered and pinned. The F1–F7 contracts landed with their features in 3–5; `newId()` (UUIDv7) joined the shared surface in S3 of the security pass |
| 3 — Server features | **done** | F3 (group-chat parity), F4 (`email.needs_reply`), F1 (ten cloud adapters + the `enabled` switch), F7 (embeddings on `transformers.js` and llama.cpp), F5 (API tokens + password reset) |
| 4 — Channels | **done** | one relay contract behind Telegram, Slack, Discord and Matrix; `IMPLEMENTED_CHANNEL_PLATFORMS` = 4; WhatsApp/Teams blocked with their real reason |
| 5 — Google calendar | **done** | `services/calendar/googleCalendar.ts` (list/POST/PATCH/DELETE), Google device flow with its client secret, `calendarSyncMechanism('gmail')` → `'google'` |
| 6 — Web coverage | **done** | 49 suites added; no source file left at 0 % (one documented exclusion: `src/app.tsx`) |
| 7 — Release | **in progress** | `npm run test:e2e` passes (12 steps). Lint/typecheck/format/coverage/build green. Commit + tag `v0.2.0` still to do |
| **S — Security & bug-fix pass** | **done** | see *The security pass* below — twelve findings closed, the dependency closure cleared to one moderate, and the boundary test net that `docs/context/security.md` documents |

## The security pass (v0.2.0, before the tag)

A full boundary audit was run before the release was cut: transport, identity, filesystem, outbound,
secrets, supply chain and client HTML, each read rather than assumed. The plan and its record are
`docs/refactor/16-security-audit.md`; this is the evidence row.

| What | Result |
| --- | --- |
| Findings | **12** (2 critical, 2 high, 6 medium, 2 low) — **all closed**, each with the test that fails on the pre-fix code |
| Two most serious | `GET /api/storage/read` and `DELETE /api/storage/delete` took an **absolute** path and acted on it verbatim — an arbitrary file read and an arbitrary file delete (`encryption.key`, `.env`, the SQLite store) |
| The one that contradicted its own docs | the admin gate was decided **at boot**, so registering the owner left `/users`, `/roles`, `/security` open until a restart — while `docs/context/auth.md` said it closed immediately |
| The guard | `resolveInsideSource` compared string prefixes, so a **sibling** directory (`outputs-evil` beside `outputs`) was "inside"; the Code panel's guard had always used `path.relative` + a `..` check |
| Dependencies | `npm audit --omit=dev`: **10 advisories → 1** (moderate `qs`, unreachable here). Both criticals came from `node-llama-cpp`; `nodemailer` 9 → 10, `zod` → 4.6.7, `uuid` **removed** |
| New suites | `src/security/{adminGate,filesystemBoundary,secretBoundary}.test.ts` (41 tests) — the filesystem sweep alone is 36 cases (12 endpoints × 3 escape spellings) |
| Tier B | **30 of the 31** now have sibling suites (143 tests across 19 suites): tranche 1 — `auth` (12), `vectorRepository` (12), `imapActions` (11), `modelResolver` (10), `runSchedule` (8), `state` (6), `collection` (5), `registerApiRoutes` (2); tranche 2 — `channels` (9), `openaiChat` (11), `openaiCompatible` (9), `agentTaskRunner` (6), `aggregateAgentRuns` (6), `integrations` (6), `seed/lofiaistudio-project` (6), `text` (5), `qwen3Audio` (5), `comfyuiPaths` (5), `constants` (5), `unslothPaths` (4), `comfyDefaultWorkflows` (4), `agentChatTools` (2), `EmailSyncService` (5). The one row still open is `channelService` — `channels.test.ts` covers its storage/redaction/approval half, but the agent turn and the platform transports have no direct suite. The barrels and `test-utils` are **documented exclusions**, not gaps |
| New CI gates | `npm audit --omit=dev --audit-level=high`, and the e2e smoke as its own job |

Final measured state after both Tier B tranches — every workspace **exits 0**, and **no floor moved**:

| Workspace | st / br / fn / ln | Floors | Suites |
| --- | --- | --- | --- |
| server | **93.88 / 84.75 / 95.14 / 95.27** | 93 / 84 / 93 / 94 | 228 files / 3 519 tests |
| web | **79.26 / 70.10 / 76.51 / 79.42** | 78 / 69 / 75 / 78 | 260 files / 3 035 tests |
| desktop | **100 / 100 / 100 / 100** | 100 across the board | 4 files / 16 tests |
| shared | **97.53 / 88.85 / 98.61 / 98.88** | 97 / 86 / 98 / 98 | 31 files / 363 tests |

The gate table (lint, format, typecheck, build, e2e, audit) is in `16-security-audit.md`, measured
after the last change in the pass.

Two tests were **proved to fail before the fix** (`expected 401, got 200` on the admin gate; a
malformed anonymous body answering 400 from the parser instead of 401 from the gate), because a test
that cannot fail is not evidence.

One bug was found by the audit rather than by a reader: `agentTools/skillTools.test.ts` opened the
**user's real SQLite store** (a write hazard and a lock race), which surfaced as `disk I/O error` on
a run where another process held it. It is isolated now, the P-1 way.

## Baseline measured at the start of the pass

| Workspace | Statements | Branches | Functions | Lines | Suites |
| --- | --- | --- | --- | --- | --- |
| server | 93.50 | 84.49 | 93.97 | 94.75 | 163 files / 2 589 tests |
| web | 72.77 | 64.17 | 70.31 | 72.66 | 187 files / 2 378 tests |
| shared | 84.67 | 68.70 | 81.64 | 87.63 | 18 files |

The web suite was **red** at `641b77d`: `serversHelpers.test.ts` asserted an incidents KPI from
a fixed `2026-10-23` fixture while the helper looks back 48 hours. It now passes.

## Phase 0 — what landed

| Change | Files |
| --- | --- |
| Version `0.1.0` → `0.2.0` in all four manifests and the lockfile | `package.json`, `apps/{web,server}/package.json`, `packages/shared/package.json`, `package-lock.json` |
| Node floor raised to 22.13 (the first release where `node:sqlite` needs no flag) | root `package.json` (`engines`), `.nvmrc` |
| CI tests the floor **and** the active LTS instead of a version the app cannot boot on | `.github/workflows/ci.yml` |
| `CHANGELOG.md` (Keep a Changelog), with the Node floor recorded as the breaking change | `CHANGELOG.md` |
| `docs/refactor/` created — `00`–`11` — repairing the `refactor/0X` references in `docs/context` and six source comments | this folder |

## Phase 1 — what landed

**I-1 / I-2 — the app could not start on its declared runtime.** `db/index.ts` imports
`node:sqlite`; `engines` said `>=20`, README said 18+, CI pinned 20. Fixed at all three points.

**I-3 — a time-bomb test.** `serversHelpers.test.ts` built its fixture from a hard-coded
timestamp; `incidentsInWindow` looks back 48 hours, so the assertion expired two days after it
was written. The fixture is now an hour before the run, with the reason in a comment. Verified:
`npm test -w @lofiaistudio/web -- src/components/panels/servers/serversHelpers.test.ts` → 18
tests pass (it failed before the change).

**I-4 — the Workflows marketplace was a fixture wearing a feature's name.** One hard-coded
workflow, rendered as `1 available`, installed client-side through `createFluxImageWorkflow`.
Removed:

| File | Change |
| --- | --- |
| `panels/workflows/WorkflowListsView.tsx` | `MarketplaceWorkflowsList` deleted |
| `panels/workflows/WorkflowsPanel.tsx` | fixture list, `installMarketplaceWorkflow` and the tab branch deleted; `createEntity` import dropped |
| `panels/workflows/parts/WorkflowHeader.tsx` | `Marketplace` tab entry removed |
| `panels/workflows/types.ts` | `WORKFLOW_TABS` + `isWorkflowTab` added; the union now derives from the list |
| `panels/workflows/workflowHelpers.ts` | `createFluxImageWorkflow` deleted (dead once the tab went) |
| `stores/workflowsStore.ts` | persisted tab and workflow id are **re-validated** on load |
| `panels/workflows/WorkflowsPanel.test.tsx` | pins the tab's absence |
| `stores/workflowsStore.test.ts` | **new** — 7 tests: defaults, persistence, reload, the retired `marketplace` value, a non-string id, `openWorkflow`, one-shot import |

Verified: `workflowHelpers.test.ts` + `WorkflowsPanel.test.tsx` → 24 tests pass;
`workflowsStore.test.ts` → 7 tests pass.

**I-5 — README truth.** Storage is SQLite (`drizzle-orm/node-sqlite`), not a JSON file; Node is
22.13+/24; the Marketplace claim is gone; the runtime matrix is a table with the implemented
cloud providers only; the roadmap separates what landed, what v0.2.0 adds and what is 0.3;
`POST /api/storage/sources` corrected to `GET`; the architecture tree now matches the folders
that exist; every `docs/…` link in it resolves.

**I-15 — swallowed failures.** `workflowRunner` logs a failed background skill run;
`EmailSyncService` logs a failed scheduled sync instead of dropping it; and `TriggersView` — which
had **five** silent catches — now reports:

| Before | After |
| --- | --- |
| a failed initial read rendered “No webhooks configured” | `loadError` state with the server's message and a **Retry** |
| a failed 10 s poll vanished | the schedule header reads “Refresh failing — retrying” (no toast spam) |
| a refused toggle left the row silently unchanged | toast naming the webhook and the direction |
| a refused delete vanished while the row stayed | toast saying it could not be deleted |
| a refused clipboard write vanished | toast saying the clipboard was refused |
| the empty state said “Create one via the Tasks panel” | **Jobs panel** — where schedules actually live since migration 0001 |

New suite: `TriggersView.test.tsx`, **8 tests** over MSW — the two lists render with their real
state, the failure state is not the empty state, Retry re-reads, the create body carries
`name`/`workflowId`/`enabled`/a 32-char token, the toggle sends the flipped flag, refused
toggle/delete keep the row and report, and an axe scan of the body. Verified green.

**I-16 — `as any` in production is now zero.** `isCloudProvider()` (new, in `packages/shared`,
with `index.test.ts` covering the catalogue, an unknown id, a non-string and a prototype key)
replaced the two registry lookups and the cost estimate's cast; `Object.assign` replaced the
skill-update cast. `panels/shared/GraphEditor.tsx` was **deleted**: nothing imported it, and its
`onNodesChange={onNodesChange as any}` hid a real bug — it passed a `SetStateAction` setter where
ReactFlow supplies a `NodeChange[]`, so the first interaction would have replaced the node array
with a changes array.

> **Workflow note.** `packages/shared` is consumed from its **built** `dist/`. After editing it,
> run `npm run build -w @lofiaistudio/shared` before the server's tests or typecheck, or the new
> export is `undefined` and every node in the runner fails with a `TypeError` caught per-node. The
> `npm run dev` script already does this (`setup` runs first).

**I-18 — the empty stubs.** `docs/credits.md` now names the direct dependencies by area and
defers to each package's own licence text; `docs/contributors.md` states the gates and the
conventions a change must pass.

## Phase 3 — what landed so far

### F4 — `email.needs_reply` has a source

The event existed with `implemented: false`: the picker hid it, and nothing could ever emit it.
The blocker was that the rule lived in the Inbox panel (`smartViewForMessage`), so the server had
no way to ask the same question.

| Change | File |
| --- | --- |
| The smart-view rule moved to `packages/shared/src/inboxRules.ts` — `inboxSmartViewFor`, `needsReply`, the three tag sets, one `InboxSmartView` union | shared |
| The Inbox panel delegates to it (`smartViewForMessage` is now a two-line adapter), so the Priority tab and the event cannot disagree | `panels/inbox/inboxHelpers.ts` |
| `EmailAIService.classifyMessage` emits the event after caching the classification — the same call that was happening anyway | `services/email/EmailAIService.ts` |
| The catalogue flag flipped, and the test that pins "a flag is only true with a source" now expects **no** unoffered events | `packages/shared/src/jobEvents.ts` + test |

**No background model call.** The event fires when a classification is stored — the panel's on-demand
Classify — so nothing spends the user's compute unasked, and a mailbox nobody classifies emits nothing.

Tests: `inboxRules.test.ts` (6 — precedence, case-insensitivity, `needsReply`'s narrowness),
`jobEvents.test.ts` updated, and two in `EmailAIService.test.ts` (the announcement's payload, and
silence for a receipt or an unremarkable message). Inbox panel suites: 92 tests still green.

### F3 — group chat runs on any chat-capable runtime

A room used to be typed to `OllamaAdapter`, so the only runtime a group conversation could use was
Ollama — even though Chat itself resolves through the registry and works on llama.cpp, Unsloth and
a cloud provider.

| Change | File |
| --- | --- |
| The room resolves **each turn's** model through the same `resolveChatTarget` a chat turn uses | `websocket/index.ts` |
| `GroupChatTarget` (`adapter`, `provider`, `allowTools`) + a per-turn resolver on the constructor | `groupChatOrchestrator.ts` |
| The tool loop runs only when the target says it can (`chatCompleteRound`), and `toolsEnabled` records that decision | `groupChatOrchestrator.ts` |
| `runAgentToolChat` takes `Pick<OllamaAdapter, 'chatCompleteRound'>` instead of the whole adapter — the type now says what the loop actually needs | `agentTools/runner.ts` |
| The usage event and the agent run record the **real** runtime, not `'ollama'` | both |
| The handler accepts a fallback adapter + resolver; the socket layer supplies both | `websocket/groupChatHandler.ts` |
| A turn whose model cannot be resolved is still recorded as a failed run (with no runtime to name), so the Agents panel sees the attempt | `groupChatOrchestrator.ts` |
| An **empty roster** is refused up front with a typed error instead of starting a room with nothing to run | `websocket/index.ts` |

Six new tests cover it: four in `groupChatOrchestrator.test.ts` (a cloud turn runs and is recorded
with `runtime: 'openai'`; a llama.cpp turn with skills attached does **not** run the tool loop and
records `toolsEnabled: false`; an unresolvable model falls back to the connected adapter; with no
fallback the turn reads `[Error: …]`, the run is recorded as failed, and the room still finishes)
and two socket suites in `websocket/index.test.ts` (the resolver's error arm, and its success arm).
The old “Ollama adapter not connected” assertion became the empty-roster refusal.

## Phase 2 — what landed

**The five shared modules below 80 % are covered and pinned.** Two of them were at 0 % and 7.1 %
for a boring reason: they had **moved** out of a panel and their tests stayed behind. The other
three had only their happy paths.

| Module | Was | Now | Suite |
| --- | --- | --- | --- |
| `modelMetadata.ts` | 0 % | 100 % | `modelMetadata.test.ts` (4) |
| `workflowFormat.ts` | 7.1 % | 100 / 95 / 100 / 100 | `workflowFormat.test.ts` (9) |
| `responseConverters.ts` | 39.5 % | 100 / 83 / 100 / 100 | `responseConverters.test.ts` (11) |
| `emailThreadParser.ts` | 66.1 % | 93 / 68 / 88 / 96 | `emailThreadParser.test.ts` (11) |
| `authPolicy.ts` | 78.6 % | 100 % | `authPolicy.test.ts` (10) |

Shared coverage went **84.67 / 68.70 / 81.64 / 87.63 → 97.03 / 86.81 / 98.11 / 98.75**, and the
floors were ratcheted to 97 / 86 / 98 / 98 with a per-file pin for each of the five, so a
regression cannot hide in a well-covered neighbour. Verified: `npm run test:coverage -w
@lofiaistudio/shared` → 248 tests, exit 0.

Two findings came out of writing those tests, both pinned rather than "fixed":

- **`emailThreadParser` under-counts space-separated quote levels.** `> > text` reads as level 1
  and keeps the inner marker in the text; `>> text` reads as level 2. Changing it would change
  what the Inbox renders, so the suite asserts today's behaviour and names the limitation.
- **`extractOutlookMeta`'s from-only and sent-only arms are unreachable** — its only caller runs
  on text matched by a pattern that requires *both* a `From:` and a `Sent:` line. Recorded in the
  suite, and the pin reflects it.



## Phase 6 / 7 — what landed

**Coverage (Phase 6).** 50 web files were still at 0 %. All of them are covered, in 49 suites and 310
tests, with the tranching recorded in `09-test-coverage-plan.md`:

| Tranche | Files | Notable |
| --- | --- | --- |
| 1 | 11 | the workflow editor's state machine and hotkeys, the route table + auth gate (rendered), the command palette, the image download helpers, `useIsDark`, `downloadFile`, the ComfyUI card in all three panels |
| 2 | 29 | the pure `lib` helpers, the three download hooks, both generating tiles, the run history + its poll, the code diff, history/template tabs, the skills grid/categories/grant, the server discovery + dependency views |
| 3 | 9 | the editor surfaces: **`CodeEditor` against the real CodeMirror in jsdom**, `WorkflowCanvas`, `WorkflowEditorTab`, version history, the storage grid, and the skills test/version/overview tabs |

Two figures are deliberately below 100 % and named in the plan: `WorkflowCanvas` 50 % branches (the
paths needing a real ReactFlow drag) and `StorageGrid` 57 % functions (the `⋯` menu's Radix
callbacks). `src/app.tsx` is the one exclusion, on the same reasoning the server uses for `index.ts`.

**Release (Phase 7).** `apps/server/src/e2e/smoke.e2e.test.ts` + `vitest.e2e.config.ts`, wired as
`npm run test:e2e` (opt-in; the unit config excludes `src/e2e/**` so a normal run never boots the app).
It walks the first run in the order the guards apply:

1. `/health` answers without a token (nothing is behind it);
2. `/api/auth/status` is **401** without the launcher token, 200 with it;
3. `/ws` without the token closes **1008**; with it, open (`enabled: false`, no accounts yet);
4. `POST /api/auth/register` creates the **owner** and returns a session — and the response never
   contains the password;
5. registering flips auth on: `/api/auth/me` is 401 without a session even with the launcher token;
6. `/ws` now demands `&token=` too, and its close reason says *session*; with both it opens;
7. `/api/responses` answers one chat message — a completion, or a structured refusal naming the model
   — and `/health` is still 200 afterwards.

The chat step accepts a refusal because the smoke has to pass on a machine with no runtime; what it
insists on is that the refusal is *structured* and names the missing model. That is how it found
I-29 (an unknown model is reported as a 500 by `fail()`'s default, so a client mistake reads as a
server fault), which is now recorded rather than papered over.

## Default skills & workflows — what landed

The sprint that gave a fresh install something to run: a new executable skill kind, a file-based seed
bundle, and the two things a default needs to be honest about (a read-only second models root, and a
prompt that can actually be chained).

**One new kind, not a new field.** `Skill.executionType` gains `'studio'`, and `Skill.operation` names
one of sixteen in-process operations. The requirement flags live on the operation table
(`packages/shared/src/studioOperations.ts`), not on the skill, so "does this need a runtime?" has one
answer. `internal` keeps its old meaning — it records a *skip* — which is why the new kind had to be
additive: existing installs that used `internal` for "documented but not executed" did not change
behaviour. The executor's handler map is a total `Record` over the operation union, so forgetting a
handler is a compile error rather than a runtime surprise.

**Reconciled by content hash, not by time.** The bundle cannot use `updatedAt` (the repository does not
stamp it on an update) and cannot use mtime (a checkout touches every file). It hashes the bundle's own
bytes and stores that hash per skill in a keyed `settings.seed` record, which gives exactly four
outcomes and no fifth: unchanged → left alone; bundle file changed → updated; local copy differs from the
hash the bundle last wrote → `kept-local-edits`, and the bundle stops managing that row; row gone →
`removed-locally`, and it is never resurrected. That last rule is the one a user would notice: deleting a
default is a decision, not a gap to be filled on the next boot.

**A validation pass before anything is written.** `seed/bundleLoader.ts` parses the whole bundle and
returns issues rather than throwing on the first one: a `seed.`-prefixed id must match its filename
(otherwise two files can claim one id), a workflow's `skill` nodes must reference a skill the bundle
ships (otherwise a default ships broken), nodes and edges must agree, and the format must be native — a
ComfyUI graph is an import, not a default. `bundleLoader.test.ts` asserts the *shipped* bundle parses
with zero issues, so a typo in a default fails the suite instead of appearing as a silent skip.

**Two mistakes the suites caught.** A `describe` added after the models suite's `afterAll` closed the
database ("database is not open"), and `dirFor` briefly inverted the meaning it was added for — the
transformers suite failed eighteen tests within a second. Both were in the plumbing, not the feature,
which is the point of having the plumbing tested.

**Two follow-ups the gates and one question forced.** `model.audio.stt` was the cheapest of the nine
silent node types — the adapters already transcribe — so it now runs, with `audioData` templated, which
is what makes speak-then-transcribe expressible; writing its fixture against an adapter that lacked
`getModels` also showed why resolution enumerates adapters when a node names no model. And asking
"which rows does the Models panel actually list?" showed that the bundle's 409 guard had the order
backwards: it refused to delete the user's **own** copy of a name the bundle happened to ship. The route
now asks whether the user owns the file first, and `isSafeModelFileName` is one predicate behind the
route's 400 and the manager's traversal guard instead of two copies of the same check.

**Deviations, both deliberate and both recorded.** The four legacy seed rows (`skill-reddit-*`,
`workflow-daily-shorts`, `workflow-runtime-check`) were **not** moved into `defaults/`: bundle ids must be
`seed.`-prefixed and match the filename, so moving them would rename them for existing installs *and*
duplicate them. They stay as the frozen hand-written seed. And `fs.*` operations were left out of the
operation table on purpose — they need the code-workspace extraction, and a second traversal guard is
exactly the duplication this pass spent its time removing.


## Verification (this session)

| Check | Result |
| --- | --- |
| `npm test -w @lofiaistudio/web` | **237 files / 2 732 tests** — all pass |
| `npm test -w @lofiaistudio/server` | **180 files / 2 841 tests** — all pass (the e2e smoke is excluded from this run) |
| `npm run test:coverage -w @lofiaistudio/web` | **78.71 / 69.26 / 75.85 / 78.85**, exit 0 against floors ratcheted to **78 / 69 / 75 / 78** |
| `npm run test:e2e` | **11 steps pass** — boot, `/api` token gate, token-only `/ws` gate, owner registration, the session gate it turns on for `/api` and `/ws`, one chat message |
| `npm run typecheck` | clean (web + server) |
| `npm run lint` | clean, `--max-warnings 0` (fixtures reshaped where a11y rules or a no-op expression tripped it) |
| `npm run format:check` | clean |

The full `npm run test:coverage` across all three workspaces is the CI gate; the two workspaces this
session changed (web, server) were run with coverage and pass.

### Verification after the ArtCraft sprint (F11)

| Check | Result |
| --- | --- |
| `npm test -w @lofiaistudio/server` | **236 files / 3 664 tests** — all pass (17 skipped: the opt-in Craft contract suite) |
| `npm test -w @lofiaistudio/web` | **260 files / 3 063 tests** — all pass |
| `npm run test:coverage -w @lofiaistudio/server` | **93.86 / 84.72 / 94.94 / 95.36**, exit **0** — every per-file pin passes, including the new Craft ones |
| `CRAFT_CONTRACT=1 npm test -w @lofiaistudio/server -- src/services/craft/craftContract.test.ts` | **17 / 17** installed apps verify their `mcp --help` against the contract table |
| `npm run typecheck` / `lint` / `format:check` | clean |

The Craft suite is the eighth Integrations source and the first MCP client this app has had. It is
**off by default** (`LOFIAISTUDIO_CRAFT`), every writing tool is gated on that tool's own MCP
annotations, and a folder grant may not contain the Studio's own data directory. Docs:
`docs/context/artcraft.md`.


### Verification of the default-skills sprint

The numbers below were taken after the last change in that sprint (prompt templating in the runner):

| Check | Result |
| --- | --- |
| `npm test -w @lofiaistudio/server` | **195 files / 3 158 tests** — all pass (the e2e smoke is excluded from this run) |
| `npm test -w @lofiaistudio/shared` | **28 files / 334 tests** — all pass |
| `npm test -w @lofiaistudio/web` | **246 files / 2 872 tests** — all pass |
| `npm run test:coverage -w @lofiaistudio/web` | **78.74 / 69.51 / 75.97 / 78.90**, exit 0 against floors **78 / 69 / 75 / 78** |
| `npm run test:coverage -w @lofiaistudio/shared` | **97.39 / 88.32 / 98.46 / 98.91**, exit 0 against floors **97 / 86 / 98 / 98** |
| `npm run test:coverage -w @lofiaistudio/server` | **93.51 / 84.10 / 94.43 / 94.93**, exit **0** against floors **93 / 84 / 93 / 94** — every per-file pin passes too. This is the first green run of this gate: I-33 was closed by covering the reachable-but-untested branches (the Reddit client's tolerant parsing and the social sync's platform differences), not by lowering the floor, which stays at 84 rather than being pushed to the measurement |
| `npm run test:e2e` | **12 steps pass** — the eleven above plus a fresh boot that imports `seed.text.summarize` and `seed.workflow.runtime-health` and writes a `seed.bundle.applied` activity row |
| `npm run typecheck` / `lint` / `format:check` | clean |

### Verification of the mobile pass (v0.2.0)

Mobile is a **client**, and that sentence is the design: the server needs `node:sqlite`, a
filesystem and three native modules, so nothing runs on iOS or Android
(`docs/context/mobile.md`). What this pass had to fix first was not a feature — **navigation was
unreachable below 700 px**, because the narrow layout translated the sidebar off-canvas and the
only toggle flipped `collapsed`, a desktop grid column.

| Check | Result |
| --- | --- |
| `mobile.test.ts` (server) | **11 / 11** — the three refusals (bind / network / account), the LAN address list, pairing mints a revocable `lofi_` token, the raw token never reaches the activity feed, 401 without a credential, 400 with the prerequisite named |
| `transportSecurity.test.ts` | **24 / 24** — a device credential satisfies the transport gate only when the mount accepts it |
| `websocket/index.test.ts` | **31 / 31** — a session opens a socket with no launch token, a `read` token is refused, a `write` token opens |
| `Layout.test.tsx` | **5 / 5** — the drawer opens, closes by its scrim, is `invisible` while closed |
| `MobileSection.test.tsx` | **4 / 4** — addresses, the server's reason with the button disabled, the token shown once with steps that do not repeat it, a refusal surfaced as an alert |
| `mobileHelpers.test.ts` | **7 / 7** — never an empty sentence, never the token in the steps |
| `lib/pwa.test.ts` | **3 / 3** — production-only registration |
| `npm run test:mobile` | **17 / 17** — the whole paired-client flow over real HTTP and `ws`: register on the machine, sign in with no launcher token, pair, device token for HTTP and `/ws`, anonymous and bogus refused, `read` token refused a write and a socket |
| defective behaviour it caught | **three**, each individually plausible: a sign-in screen behind the launcher token; a second transport gate that kept the launcher-only default; and `read` tokens able to write to the collection routes (scope was enforced only where `requireAuth` is mounted). Fixed and pinned in `app.test.ts` |
| `npm run test:coverage` | re-measured below: **93.87 / 84.78 / 94.93 / 95.36** server, **79.25 / 70.09 / 76.55 / 79.44** web, 100s desktop, **97.82 / 89.41 / 98.71 / 99.01** shared — exit 0. The web branch floor (70) was **red at 69.99** before `MobileSection.test.tsx` existed and is green again **by covering it, not lowering it** |
| `npm run test:e2e` | **13 steps** — boot, `/api` token gate, token-only `/ws` gate, owner registration, the session gate it turns on, one chat message, the shipped-bundle import, the 404 for an unknown model, and the credential-establishing exemption (`/api/settings` 401 vs `/api/auth/status` 200 without a token) |

**What the shell gained.** Safe-area insets and `100dvh` (a phone's address bar moves), a manifest
with icons and theme colours for both schemes, and a service worker that is network-first for
navigations, cache-first for hashed assets, and **never caches an `/api` response** — a cache is
data at rest outside the Studio, which this build refuses. An unreachable host gets a page that says
so rather than a stale shell.

**What it deliberately does not do.** No on-device inference, no push, no offline writes, no QR
pairing (no dependency for it; text + copy ships instead), and no Capacitor/app-store builds — that
is the next release, named in the checklist rather than implied.

### Verification of the release close-out pass (v0.2.0)

The last pass before the tag, and it was mostly the two packaged-build gaps plus the gates they
were hiding behind.

| Check | Result |
| --- | --- |
| `npm run format:check` | green — **it was red on entry** (three hand-authored marketing pages), fixed by ignoring them beside `marketing/deck/` |
| `npm run lint` | green, `--max-warnings 0` |
| `npm run typecheck` | green in all four workspaces |
| `licenseInfo.test.ts` | **15 / 15** (four new cases: override wins, empty is "off", a missing path never falls back to a walk-up, a licence with no manifest beside it) |
| `paths.test.ts` (desktop) | **7 / 7** (`licenseFile`) |
| `model3dDecoders.test.ts` | **4 / 4** (both loader paths, configure-once, retry after a throw, the shipped filenames) |
| `Model3DPanel.test.tsx` | **7 / 7** with the decoder seam stubbed, so the suite stays WebGL-free |
| `npm run build -w @lofiaistudio/web` | green; `dist/decoders/{draco,basis}` contains every file the loaders fetch |
| `electron-builder --dir` | green — `release/win-unpacked/`, unsigned, then the **packaged server booted from it** with the launcher's own env: `/health` 200, `/api/license` → holder + `0.2.0` (from `resources/LICENSE`), `/decoders/{draco,basis}/*` 200, `seed bundle: 32 imported`, and `/api/runtimes` reporting the built-in llama.cpp engine ready — all after the resource copy was pruned of build/test tooling |
| `electron-builder` (NSIS) | green — `release/LoFi AI Studio Setup 0.2.0.exe`, **596 MB**, unsigned, plus its `.blockmap`. Dominated by `onnxruntime-node` (~288 MB), not by the app |
| packaging bugs found by that smoke | three: `drizzle-orm` is workspace-local and was not shipped, `node_modules/@lofiaistudio/*` are absolute symlinks on Windows, and `electron` was a range `electron-builder` refuses — all fixed in `electron-builder.yml` / `apps/desktop/package.json` |
| `npm ci` | clean after the manifest changes; typecheck, lint and `format:check` re-run green on the reinstalled tree |
| `npm run test:coverage` / `test:e2e` | re-measured in this pass; see the numbers in `11-release-checklist.md` |
| `npm run test:coverage` (measured) | **93.88 / 84.79 / 94.97 / 95.37 server** (238 files + 1 skipped, 3 712 tests), **79.25 / 70.09 / 76.55 / 79.44 web** (264 files, 3 082 tests), **100 / 100 / 100 / 100 desktop** (4 files, 16 tests), **97.82 / 89.41 / 98.71 / 99.01 shared** (32 files, 419 tests) — all four exit 0, no floor moved (the web branch floor went red at 69.99 and was re-earned with a new test) |

**What changed, and why it is not cosmetic.** E-6 and E-7 were both "failed closed" absences: the
License panel silently lost the holder and the version in a packaged install, and a compressed glTF
could not be previewed because the CSP refused Google's decoder CDN. Both now work from the
Studio's own files. The decoder fix needed **no CSP relaxation** — the loaders fetch same-origin,
build a blob worker and compile wasm inside it, which the existing policy already permits — so the
"Outbound traffic: None" claim is unchanged.

**Two stray artifacts found on the way.** `apps/server/workflows/comfyui/*.json` (three ComfyUI
graphs, untracked) duplicated `DEFAULT_COMFY_WORKFLOWS` and were read by nothing — the library
resolves `<configDir>/workflows/comfyui`, not the repo — so they were removed. And the root
manifest carried `"0": "^0.0.0"`, an accidental install present in the lockfile and in
`node_modules` (which the desktop package ships); `npm uninstall 0` removed it.

## Next up

1. **Commit and tag — deferred by choice.** The working tree holds the whole v0.2.0 change set and the
   gates above ran against it, so whenever the tag lands it has to be on the commit that contains it.
   A few more features are being added first, so this moves to the end of that work rather than being
   the next step.
2. **`npm ci` + `npm run build` on Node 22 and 24** — the two checklist rows that need a clean
   install and a build, and the only gates this session could not run.
3. **I-29 is closed** — `StudioRequestError` + a `fail()` that honours `error.status`: an unknown model is a
   404, an unstarted runtime a 503, an unsupported provider or modality 400/501. Four tests that
   asserted the old 500 were rewritten, and the e2e smoke now asserts the 404 alongside the message.
4. **I-32 is closed** — bundled models are now visible: `BaseModel.bundled`, `listLocalFiles` scanning both roots,
   a "Bundled with Studio" chip, and a Delete button that is disabled with the reason instead of failing
   with a 409.
5. **I-30 is closed** — every node type the palette draws now executes (`logic.loop` was the last, as a
   bounded map over a body workflow). What remains in that subsystem is the gap the loop's design
   names: iterating the nodes *drawn below* a loop, which needs an execution loop that re-enters a
   subgraph rather than another node.
6. **I-33 is closed** — the server's global branch floor is green for the first time (84.10 % against 84,
   exit 0), earned by covering the reachable-but-untested branches in `redditClient`'s optional-field
   handling and `socialSyncService`'s platform differences. The floor was not moved.
7. Phase 1 leftovers: I-6 / I-7 / I-27 (dependency alignment, one install run) and I-19
   (`test-utils` in the coverage denominator).
