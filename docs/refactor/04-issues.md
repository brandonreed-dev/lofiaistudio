# Issues — v0.2.0 register

Every finding with its evidence, the step that closes it, and its state. This is the live
register; `07-refactor-plan.md` is the order the work happens in.

State: **closed** · **open** · **deferred** (with the reason).

## Blocking / correctness

| # | Finding | Evidence | Step | State |
| --- | --- | --- | --- | --- |
| I-1 | **The app could not run on its declared Node versions.** The store imports `node:sqlite` (unavailable before 22.13 without `--experimental-sqlite`), while `engines` said `>=20` and the README said `Node.js 18+`. | `apps/server/src/db/index.ts:3`, root `package.json`, `README.md` | Phase 0 | **closed** — `engines >=22.13.0`, `.nvmrc` 24, README corrected |
| I-2 | **CI pinned Node 20**, which cannot import `node:sqlite`; the job would fail before running a test. | `.github/workflows/ci.yml` | Phase 0 | **closed** — matrix `[22, 24]` |
| I-3 | **A web test was a time bomb.** `serversHelpers.test.ts` built its fixture from a fixed `2026-10-23` timestamp while `incidentsInWindow` looks back 48 hours, so the KPI assertion started failing once the suite ran two days later. It was red at `641b77d`. | `serversHelpers.test.ts` fixture vs `serversHelpers.ts:253` | Phase 1 | **closed** — fixture is now relative to the run, with the reason in a comment |
| I-4 | **The Workflows "Marketplace" tab was a fixture presented as a feature**: one hard-coded workflow, `1 available`, installed client-side. | `WorkflowsPanel.tsx:65-149` (pre-fix) | Phase 1 | **closed** — tab removed, `createFluxImageWorkflow` deleted, the persisted tab is re-validated (a stored `marketplace` now falls back to `editor`), and a test pins the absence |
| I-5 | **README was factually wrong** in four places: JSON storage, Node 18+, a Marketplace feature, and 3D/Code/Inbox/Calendar listed as "in progress" though they ship. | `README.md` | Phase 1 | **closed** |
| I-6 | **`drizzle-kit` is a production dependency that cannot be used** against the pinned `drizzle-orm` RC (the CLI imports a subpath the RC no longer ships). | `apps/server/package.json`, `db/migrations.ts:14-16` | Phase 1 | **open** — needs an install run to move/remove it and refresh the lock |
| I-7 | **Duplicate dependency versions across workspaces**: `@google/model-viewer` ^3.5 (web) vs ^4.3 (root); `supertest` ^6 (server) vs ^7 (root, and `@types/supertest` is already ^7). | `apps/*/package.json` | Phase 1 | **open** — needs an install run; doing it by hand would desync `package-lock.json` |

## Honesty gaps (features that exist in the catalogue but not in the code)

| # | Finding | Evidence | Step | State |
| --- | --- | --- | --- | --- |
| I-8 | **5 of 9 cloud provider ids have no adapter** (`stability-ai`, `elevenlabs`, `replicate`, `fal-ai`, `together-ai`). A key can be stored and validated, and nothing can generate. | `types/modality.ts:28-37` vs `adapters/cloud/index.ts:144-167` | F1 | **open** |
| I-9 | **6 channel platforms, 1 relay.** Slack, Teams, Discord, WhatsApp and Matrix are disabled tiles. | `types/channels.ts:10-19` | F2 | **open** — Slack/Discord/Matrix in scope; WhatsApp/Teams stay unsupported with a stated reason (webhook-only) |
| I-10 | **Group chat was hard-typed to `OllamaAdapter`**, so a room could not use llama.cpp, Unsloth or a cloud provider even though Chat resolves through the registry. | `groupChatOrchestrator.ts` | F3 | **closed** — each turn resolves its own agent's model through `resolveChatTarget`; the tool loop runs only where the target says `allowTools` (Ollama), and the run row records the real runtime and `toolsEnabled` |
| I-11 | **`email.needs_reply` was declared and could never fire** (`implemented: false`), so the picker hid it and the event was dormant. | `packages/shared/src/jobEvents.ts:57` | F4 | **closed** — the smart-view rule moved to `packages/shared/src/inboxRules.ts`, `EmailAIService.classifyMessage` emits when the classification it just cached wants an answer, and the flag is `true` with its source |
| I-12 | **Auth has no API tokens and no password reset.** SMTP already exists in Inbox, so reset is cheap; tokens are what scripts/CLI need. | `docs/context/auth.md` | F5 | **open** |
| I-13 | **No Google calendar sync** and no recurrence expansion; Microsoft device flow exists. | `docs/context/calendar.md`, `emailProviders.ts:52` | F6 | **open** |
| I-14 | **Embeddings require an external runtime** — Ollama or an OpenAI-compatible server. No `transformers.js` / `llama.cpp` path. | `docs/context/vectors.md` | F7 | **open** |
| I-30 | **Every node type the palette draws is now executed.** | `routes/api/workflowRunner.ts` branches vs `panels/workflows/nodeCatalog.ts` | — | **closed** — 19 of the 21 have a runner branch and the two triggers are entry markers by design; `logic.loop` was the last, implemented as a bounded map over a named body workflow rather than as an inline subgraph iterating |
| I-34 | **Three node editors promised JavaScript the server cannot safely run** — `logic.branch` asked for a "Condition (JS expression)", `logic.transform` for a `(input) => …` function, and the runner evaluates neither (nor should it: there is no sandbox). | `panels/workflows/parts/nodeConfigEditors.tsx` | — | **closed** — both nodes take declarative config (`left`/`operator`/`right`, `template`), the editor asks for exactly that, and `packages/shared/src/branch.ts` holds the operator list both sides read |
| I-31 | **Templating was limited to `output.toast`.** | `workflowRunner.ts` | — | **closed** — `packages/shared/src/template.ts` (`resolveTemplate` / `resolveTemplateDeep`) renders every model node's text, a `skill` node's `input`, an `utility.http` node's `url`/`headers`/`body`, `output.note`, `output.toast`, `output.file`'s filename and `output.database`'s label |
| I-32 | **Bundled model files were invisible to the Models panel.** `GET /models/local` listed the user's root only and the adapters reported no provenance, so a shipped model could not be told apart from a downloaded one — and the delete route's 409 was something the UI could walk into. | `modelDownloadManager.listLocalFiles` vs `services/modelsDir.ts` | — | **closed** — `BaseModel.bundled`, set by both adapters for a model found past the first root; `listLocalFiles` scans both roots and marks its rows; the Models table shows a "Bundled with Studio" chip and the drawer's Delete is disabled with the reason |

## Code quality

| # | Finding | Evidence | Step | State |
| --- | --- | --- | --- | --- |
| I-15 | **Empty `catch` blocks** swallowed failures with no log. Beyond the three found at the start, `TriggersView.tsx` had **five** — including a silent initial read that rendered “No webhooks configured” on a 500, and silent toggle/delete failures that left the row looking untouched. | `workflowRunner.ts`, `EmailSyncService.ts`, `TriggersView.tsx` | Phase 1 | **closed** — each site now logs (server) or reports (web); `TriggersView` gained a `loadError` state with Retry, a poll-failure caption, and per-action toasts |
| I-16 | **`as any` casts in production.** Four in the workflow runner's cloud lookups and one in the skills tool; a sixth and seventh hid a real bug in an unused shared editor. | grep `as any` | Phase 1 | **closed** — `isCloudProvider()` in `packages/shared` replaced the provider casts (with a test), `Object.assign` replaced the update cast, and `panels/shared/GraphEditor.tsx` was **deleted**: nothing imported it, and it passed a `SetStateAction` setter straight to ReactFlow's `onNodesChange`, which would have replaced the node array with a changes array. `as any` in production is now zero |
| I-18 | **`docs/credits.md` and `docs/contributors.md` were 0-byte stubs**, and `LICENSE` points at `credits.md`. | `LICENSE`, `docs/` | Phase 1 | **closed** — credits lists the direct dependencies by area (deferring to each package's own licence text) and contributors documents the gates and conventions |
| I-26 | **Doc references to `refactor/0X` were dangling** after the folder was renamed to `refactor_old`. | `docs/context/{channels-telegram,panel-refactor-pattern,testing}.md` + 6 source comments | Phase 0 | **closed** — `01`, `06`, `07`, `08` and `09` recreated at the referenced names |
| I-27 | **`@types/multer` is a runtime dependency** (it is types-only), and `@google/model-viewer` is declared at the repo root *and* in the web workspace. | `apps/server/package.json`, root `package.json` | Phase 1 | **open** — folded into the install-run change with I-6/I-7 |
| I-19 | **`src/test-utils/**` is inside the server's coverage denominator but `src/test/**` is excluded from the web's.** | `apps/server/vitest.config.ts`, `apps/web/vite.config.ts` | Phase 2 | **open** — decide once, apply to both, re-baseline |
| I-20 | **Vitest config comments carry stale measured figures** (server says 92.9/84.1/93.1/94.2; measured now 93.5/84.49/93.97/94.75). | the three configs | Phase 2 | **open** — floors ratchet as each area is finished |

## Testing gaps

| # | Finding | Step | State |
| --- | --- | --- | --- |
| I-21 | **31 server source files have no sibling test** (listed in `01-file-notes.md` Tier B). | Phase 3 | **open** |
| I-22 | **54 web files were at 0 %** (listed in `01-file-notes.md` Tier C). | Phase 6 | **closed** — all 50 that remained are covered in 49 suites; web coverage 73.44/64.88/71.03/73.41 → **78.71/69.26/75.85/78.85**, floors ratcheted to 78/69/75/78 |
| I-23 | **5 shared modules were under 80 %**, two of them (0 % and 7.1 %) because their tests stayed behind when the module moved. | Phase 2 | **closed** — all five covered and pinned; shared coverage 84.67/68.70/81.64/87.63 → **97.03/86.81/98.11/98.75**, floors ratcheted to 97/86/98/98 |
| I-28 | **Nested quote levels are under-counted** when the markers are space-separated (`> >` reads as one level and keeps the inner `>` in the text). Found while writing the parser's tests. | Phase 2 | **open, pinned** — `emailThreadParser.test.ts` asserts the current behaviour with the reason; fixing it changes what the inbox renders, so it needs its own change |
| I-24 | **11 query modules have no direct test**; the cache key and invalidation prefix are undocumented by any assertion. | Phase 6 | **open** |
| I-25 | **No E2E test at all**, and the per-launch-token + Host/Origin path — the security-critical one — has no end-to-end cover. | Phase 0/7 | **closed** — `src/e2e/smoke.e2e.test.ts` (opt-in `npm run test:e2e`) boots the real app on a real port and asserts the transport gate on `/api` **and** `/ws`, the register-owner step, the session gate that turns on with it, and one chat message |
| I-29 | **A missing model is reported as a server fault.** `runStudioResponse` threw a plain `Error` for an unknown model, and `fail()` defaulted to **500**, so a client mistake (a model id nothing serves) read as a server fault in the log and in the client. Found by the Phase 7 smoke, which asserted the message rather than the status. | `src/routes/api/context.ts`, `src/responses.ts` | Phase 7 | **closed** — `StudioRequestError` carries a status and `fail()` honours it: an unknown model is a **404**, a runtime that is not running a **503**, an unsupported provider or modality a **400 / 501**. Four tests that asserted the old 500 were the bug's own documentation; the smoke now asserts the 404 as well as the message |
| I-33 | **The server's global branch floor (84 %) was red at 83.41 %** — ~55 uncovered branches on a ~10 200-branch tree, unrelated to any one feature. | `apps/server/vitest.config.ts` | — | **closed** — covered the branches that were reachable and untested rather than lowering the number: `redditClient`'s tolerant parsing (a fallback for every optional field in `json`/`errors`/`data`/`toInbound`) and `socialSyncService`'s platform differences (Reddit's karma-is-not-followers, X's missing inbound reader, Bluesky's optional notification fields). Measured **93.51 / 84.1 / 94.43 / 94.93**, gate exit **0**; the floor stays at 84 rather than being pushed to the measurement, and `scripts/uncovered-branches.cjs` now prints what a run did not take |

## Deliberately out of scope for v0.2.0

- SSO/SAML/OIDC, 2FA, social inbox pulls, per-org permission matrices (roadmap 0.3/0.4).
- A real marketplace registry (0.3 community features).
- A sandbox for the Code panel's `▶ Run`, activity span tracing, and per-model memory fit —
  each needs an execution/privacy decision the release does not make.

