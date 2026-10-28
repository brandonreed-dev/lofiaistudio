# Completion Record — v0.2.0

What has actually landed, with evidence. A phase is not "done" until the row below points at a
file, a test or a command that proves it. `07-refactor-plan.md` is the plan; this is the record.

## Phase status

| Phase | State | Evidence |
| --- | --- | --- |
| 0 — Baseline & scaffolding | **done** | four manifests at `0.2.0`; `CHANGELOG.md`; `engines >=22.13.0`; `.nvmrc`; CI matrix `[22, 24]`; baseline measured (below) |
| 1 — Correctness | **in progress** | I-1…I-5, I-15, I-16, I-18, I-26 closed; I-6, I-7, I-27 (dependency alignment) open |
| 2 — Shared contracts | **in progress** | I-23 closed: the five weak modules covered, shared at **97.03/86.81/98.11/98.75** with floors ratcheted to 97/86/98/98. Feature contracts (F1–F7 types) still to come |
| 3 — Server features | **in progress** | F3 (group-chat parity) and F4 (`email.needs_reply`) done; F1/F7/F5 still open |
| 4 — Channels | not started | — |
| 5 — Google calendar | not started | — |
| 6 — Web coverage | not started | — |
| 7 — Release | not started | — |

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



## Verification (this session)

| Check | Result |
| --- | --- |
| `npm test` | **163 server files / 2 600 tests**, **188 web files / 2 411 tests**, **21+ shared files / 254 tests** — all pass |
| `npm run typecheck` | clean (three workspaces) |
| `npm run lint` | clean, `--max-warnings 0` (two warnings found and fixed: an unused store selector left by the marketplace removal, and a stale `rmSync` import in `api.test.ts`) |
| `npm run format:check` | clean |
| `npm run build -w @lofiaistudio/web` | succeeds (2 740 modules, 15 s; only the pre-existing chunk-size warning) |
| `npm run test:coverage -w @lofiaistudio/shared` | 97.10 / 87.02 / 98.19 / 98.78, exit 0 against the 97/86/98/98 floors |
| `npm run test:coverage -w @lofiaistudio/server` | 93.49 / 84.51 / 93.98 / 94.74, exit 0 against floors ratcheted to 93/84/93/94 |

The full `npm run test:coverage` across all three workspaces is the CI gate and runs in Phase 7;
the workspace coverage this session changed (shared) was run and passes.

## Next up

1. I-6 / I-7 / I-27 — dependency alignment (`drizzle-kit`, `@types/multer`, `model-viewer`,
   `supertest`) needs a single install run so `package-lock.json` stays honest.
2. Phase 2 — the feature contracts (F1–F7 types), then Phase 3's server features.


