# Refactor Plan — v0.2.0 (Foundation)

Ordered, independently shippable phases. Contracts land before the features that change them,
and coverage is pinned **after** the contracts settle, so no test is written against a
signature that is about to move.

Scope agreed for this release: **foundation + everything already advertised + new
integrations** (Slack, Discord and Matrix channel relays; Google calendar sync;
`transformers.js` / `llama.cpp` embeddings). See `10-feature-backlog.md` for the specs and
`04-issues.md` for the findings each phase closes.

Status: `[x]` shipped · `[~]` in progress · `[ ]` not started.

| Phase | Theme | Size | Status |
| --- | --- | --- | --- |
| 0 | Baseline & release scaffolding | S | `[x]` |
| 1 | Correctness | S | `[~]` |
| 2 | Shared contracts & coverage | M | `[~]` |
| 3 | Server features + suites | L | `[~]` |
| 4 | Channels | L | `[ ]` |
| 5 | Google calendar | M | `[ ]` |
| 6 | Web file-by-file & coverage | L | `[ ]` |
| 7 | Release | S | `[ ]` |

---

## Phase 0 — Baseline & release scaffolding `[x]`

**Goal:** a releasable skeleton and a true measurement.

| Step | State |
| --- | --- |
| Bump all four manifests to `0.2.0` (root, web, server, shared) + `package-lock.json` | `[x]` |
| `CHANGELOG.md`, Keep-a-Changelog format, with the Node floor as the breaking change | `[x]` |
| `engines.node >=22.13.0`, `.nvmrc` = 24, CI matrix `[22, 24]` | `[x]` |
| Measure the real baseline (server 93.5 / 84.49 / 93.97 / 94.75; web 72.77 / 64.17 / 70.31 / 72.66) into `09-test-coverage-plan.md` | `[x]` |
| E2E smoke script (opt-in `test:e2e`) | `[x]` — `src/e2e/smoke.e2e.test.ts` + `vitest.e2e.config.ts`; 11 steps from boot to one chat message, asserting both transport gates |

**Exit:** versions consistent, gates green on both Node versions, baseline written down.

## Phase 1 — Correctness `[~]`

| Step | Issue | State |
| --- | --- | --- |
| Node engine + CI | I-1, I-2 | `[x]` |
| README truth: storage, Node, Marketplace, roadmap, API verbs, doc links | I-5 | `[x]` |
| Remove the Workflows marketplace fixture; re-validate the persisted tab | I-4 | `[x]` |
| Fix the date-based test time bomb in `serversHelpers.test.ts` | I-3 | `[x]` |
| Recreate `docs/refactor/{01,06,07,08,09}` so existing cross-references resolve | I-17 | `[x]` |
| Remove the 3 empty `catch` blocks | I-15 | `[ ]` |
| Remove the 4 production `as any` casts | I-16 | `[ ]` |
| Align dependency versions; move/remove `drizzle-kit` (**needs an install run**) | I-6, I-7 | `[ ]` |
| Populate `docs/credits.md` / `docs/contributors.md` | I-18 | `[ ]` |

**Exit:** every item closed or re-scoped with a reason; `lint`, `typecheck`, `build` and the
targeted suites green.

## Phase 2 — Shared contracts & coverage `[ ]`

1. Cover the five weak modules: `modelMetadata` (0 %), `workflowFormat` (7.1 %),
   `responseConverters` (39.5 %), `emailThreadParser` (66.1 %), `authPolicy` (78.6 %). The first
   two moved out of panels and their tests stayed behind — move the tests with them.
2. Add the type surface the features need, each **with its test written first**:
   `ChannelPlatformConfig` + per-platform relay capability; `CloudProviderConfig.enabled` and a
   per-provider `implemented` flag; an embedding capability on the adapter contract; the
   `email.needs_reply` rule in shared (moved out of `inboxHelpers`).
3. Decide I-19 (`src/test-utils/**` in or out of the denominator), apply it to both workspaces,
   re-baseline.
4. Re-read every shared module (Tier A) and raise the global floor to the measured figure.

**Exit:** shared ≥ **94 / 85 / 93 / 95**; features compile against stable types.

## Phase 3 — Server features + suites `[ ]`

Each feature ships with its suite in the same change.

| Feature | Issue | Acceptance |
| --- | --- | --- |
| F3 group-chat provider parity | I-10 | A room runs on llama.cpp / Unsloth / a cloud provider; the tool loop stays Ollama-only and records `toolsEnabled: false` |
| F4 `email.needs_reply` | I-11 | A newly synced message matching the deterministic rule emits the event and fires a listening job; `implemented` flips to `true` |
| F1 cloud providers | I-8 | `together-ai`, `elevenlabs`, `stability-ai` adapters; `replicate` / `fal-ai` flagged; the panel's switch is honoured by `createCloudAdapters` |
| F7 embeddings | I-14 | `transformers.js` and `llama.cpp` appear in `/api/vectors/models`; a collection built on either indexes and queries |
| F5 API tokens + reset | I-12 | A token authenticates `/api`; hashed at rest, revocable, never shown twice; reset mails a single-use link |

Then the 31 no-test files (Tier B), in the order listed in `01-file-notes.md`.

**Exit:** server ≥ **95 / 88 / 95 / 96**; every new route has a route-level test.

## Phase 4 — Channels `[ ]`

1. Extract a `ChannelRelay` interface from `telegramRelay` (`start` / `stop` / `status` /
   `send` / `discover`) with the backoff, watermark and dedupe loop shared.
2. Slack (Socket Mode), Discord (Gateway), Matrix (`/sync`) transports.
3. WhatsApp / Teams: keep the tile, replace "coming soon" with the real reason (webhook-only,
   and this build is loopback-only).
4. Chat panel: platform picker, per-platform token fields, status vocabulary, approvals.
5. Tests: request/stream shapes, the shared loop, refusal mapping, teardown — all with injected
   transport, no network.

**Exit:** three new channels can be added, tested, enabled and answered; no token round-trips
to the browser; every timer is torn down on shutdown.

## Phase 5 — Google calendar `[ ]`

Enable Google device-code (`EMAIL_OAUTH_DEVICE_CODE_SUPPORT.google`), add the client-secret
field the TV/limited-input flow requires, request the calendar scope, implement
`GoogleCalendarProvider` beside CalDAV and Graph, and reuse `calendarSyncPlan` unchanged.
Recurrence: expand `FREQ` / `INTERVAL` / `COUNT` / `UNTIL` only, or record the decision not to.

**Exit:** a Google account syncs once each way with the same etag/updatedAt rules as the other
providers; a revoked token surfaces as `needs_auth` with an actionable message.

## Phase 6 — Web file-by-file & coverage `[x]`

Two tranches, so nothing is pinned twice:

- **6a — untouched by features:** activity, jobs, models, storage browser, users, license,
  settings, dashboard, code, layout/ui primitives, the three `use*Downloads` hooks and the 11
  query modules.
- **6b — feature-touched:** workflows, integrations, chat/channels, agents, calendar — after
  Phases 3–5 settle their contracts.

**Exit:** web ≥ **80 / 72 / 78 / 80**; zero files at 0 % outside the documented list; a
per-folder floor for each folder finished.

## Phase 7 — Release `[~]`

Refresh every `docs/context/*.md` Tests table, finish `08-completion.md`, run the E2E smoke
(boot → register owner → one chat message, asserting the token path), tag `v0.2.0`.

Done: the smoke exists and passes, `08-completion.md` carries the Phase 6/7 evidence, `04-issues.md`
is updated (I-22 and I-25 closed, I-29 opened by the smoke), and the checklist's runnable gates are
ticked. Left: commit, then tag on that commit — plus the two rows that need a clean install
(`npm ci` and `npm run build` on Node 22 and 24).

---

## Ordering rules

- A phase starts only when the one before it has its exit criteria met — except 3 and 5, which
  touch disjoint areas and may run in parallel.
- A rename or a move never shares a commit with a feature.
- Every step updates `04-issues.md` and `08-completion.md` in the same change.

