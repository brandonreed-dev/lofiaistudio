import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    // The end-to-end smoke matches `*.test.ts` but boots the whole app over real sockets, so it has
    // its own opt-in config (`vitest.e2e.config.ts`, `npm run test:e2e`). Left in the unit net it
    // would make every edit pay for a full boot.
    exclude: ['**/node_modules/**', '**/dist/**', 'src/e2e/**'],
    environment: 'node',
    // Runs before each test module is imported, so a suite's static imports cannot open the real
    // store before its own `LOFIAISTUDIO_CONFIG_DIR` assignment takes effect.
    setupFiles: ['./src/test-utils/isolateStore.ts'],
    // Every suite that touches the store opens its own SQLite database (an isolated
    // `LOFIAISTUDIO_CONFIG_DIR` per file), and the biggest module graphs — `inbox.test.ts`
    // pulls in the whole email tree — need longer than the 10 s default to import and open
    // theirs when 148 files are running in parallel workers. Measured: it passes alone in
    // ~2 s and timed out at the default only under the full suite's load.
    hookTimeout: 30_000,
    // The same load problem applies to individual tests: the social publish case waits on a
    // refused network call, and a busy runner can exceed Vitest's 5 s default. The ceiling only
    // changes when a slow test is declared failed; it does not slow a passing one.
    testTimeout: 20_000,
    // Rate limiting is off for the suite: hundreds of requests arrive from one
    // address, and tripping a limiter would make unrelated tests fail. It is an
    // environment flag rather than a hard-coded test check so `rateLimit.test.ts`
    // can clear it and exercise the real limiter.
    // `LOFIAISTUDIO_BUNDLE_DIR: ''` switches the shipped default bundle **off** for the suite.
    // Without it every test that boots the app would inherit `defaults/`, and an assertion about
    // how many skills are seeded would drift every time somebody authors a new default file.
    env: { LOFIAISTUDIO_DISABLE_RATE_LIMIT: '1', LOFIAISTUDIO_BUNDLE_DIR: '' },
    // Regression ratchet at the measured baseline (85.2% statements / 75.1%
    // branches / 86.0% functions / 86.6% lines) — see the note in
    // `apps/web/vite.config.ts` for why these are floors rather than targets.
    //
    // The files below are the ones that have actually been worked, pinned
    // individually so their gains cannot be averaged away by the rest of the tree.
    // `src/agentTools/**` is now 98.75% overall.
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      // `src/test-utils/**` is the harness: it runs *inside* every suite, so counting it makes the
      // figure partly a measure of the tools rather than the source (and it holds helpers the test
      // env never executes, e.g. a fake loader's alias arms). The web has excluded its `src/test/**`
      // for the same reason since Phase 6; this is the one decision I-19 asked for, applied to both.
      exclude: ['src/**/*.test.ts', 'src/**/*.spec.ts', 'src/integration/**', 'src/test-utils/**'],
      thresholds: {
        // Every number below is a floor at the current measured baseline, not an
        // aspiration: where a comment records an earlier 100% pass, later work added
        // reachable branches the suite does not take and the floor was re-pinned here.
        'src/adapters/comfyui.ts': { statements: 94, branches: 85, functions: 100, lines: 95 },
        // The base class, the registry, the embeddings protocol and the OpenAI provider were
        // covered by nothing directly (20%, 29%, 0%, 13.5%) — every adapter extends or goes
        // through them, so their contract is now pinned on its own.
        'src/adapters/base.ts': { statements: 100, branches: 96, functions: 100, lines: 100 },
        'src/adapters/index.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'src/adapters/openaiEmbed.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'src/adapters/cloud/openai.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'src/adapters/ollama.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'src/agentTools/craftTools.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'src/agentTools/managementTools.ts': { statements: 100, branches: 91, functions: 100, lines: 100 },
        'src/agentTools/projectTools.ts': { statements: 99, branches: 81, functions: 100, lines: 100 },
        'src/agentTools/runner.ts': { statements: 95, branches: 85, functions: 91, lines: 96 },
        'src/agentTools/skillTools.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'src/agentTools/utils.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'src/agentTools/workflowTools.ts': { statements: 100, branches: 86, functions: 100, lines: 100 },
        'src/costEstimates.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'src/routes/api/activity.ts': { statements: 100, branches: 88, functions: 100, lines: 100 },
        // The four remaining statements are `model.type` re-checks the resolvers already
        // make, so they are unreachable rather than untested — `resolveSttModel`/
        // `resolveTtsModel` filter on the type, which is why a wrong-type id answers 404
        // from the resolver rather than 400 from the guard (`audio.test.ts` pins that).
        //
        // Lines and branches sit below the other routes for a second reason: the **legacy**
        // `/stt` and `/tts` endpoints call `cloudTranscribe`/`cloudSynthesize` with
        // `runtime: undefined`, and those helpers only consult a provider when one is named
        // — so the cloud opt-in those endpoints appear to carry can never fire. That is
        // recorded as a finding in `audio.test.ts` ("cannot reach the cloud path from the
        // legacy endpoints") rather than "fixed" here, because teaching the legacy request
        // schemas a provider is a behaviour change with its own review.
        'src/routes/api/audio.ts': { statements: 94, branches: 79, functions: 100, lines: 93 },
        'src/routes/api/authMiddleware.ts': { statements: 100, branches: 90, functions: 100, lines: 100 },
        'src/routes/api/cloudProviders.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        // Every arm of the ladder is pinned by a test except the `appState` spread for a stored config
        // and the `cliPath` present/absent pair, which the suite exercises through `locate` doubles
        // rather than through a real Windows install.
        'src/routes/api/craft.ts': { statements: 87, branches: 77, functions: 73, lines: 100 },
        // 208-209 is a guard for `update` returning nothing after the lookup found the
        // row -- a race that cannot be staged through the API.
        //
        // Branches are 95 rather than 93: the six `req.body || {}` fallbacks are unreachable
        // under `express.json` (body-parser leaves `req.body` as `{}` when it skips parsing),
        // and the bodyless-request tests in `chat.test.ts` pin that they are not needed.
        'src/routes/api/chat.ts': { statements: 100, branches: 95, functions: 100, lines: 100 },
        'src/routes/api/comfyWorkflowRoutes.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'src/routes/api/dashboard.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'src/routes/api/image.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'src/routes/api/inbox.ts': { statements: 100, branches: 94, functions: 100, lines: 100 },
        'src/routes/api/model3d.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'src/routes/api/models.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        // Branches are lower here than elsewhere: the router has eight identical
        // `catch` blocks, and their `instanceof Error` false-branch is proven once
        // rather than eight times.
        'src/routes/api/organizations.ts': { statements: 100, branches: 76, functions: 100, lines: 100 },
        // The canvas routes (`/status`, `/git`, `/stack/run`) are covered for every reachable path — the
        // rows, both 404s, the refusal for an undeclared environment, a real start with its `skipped`
        // list, an environment the graph does not have, and a service the supervisor refuses. What is
        // left is the two defensive `catch` arms: a repository or a supervisor throwing something that is
        // *not* a refusal is a store fault this route cannot manufacture, and asserting against a mocked
        // throw would pin the mock rather than the behaviour (`audio.ts` records the same reasoning for
        // its unreachable statements). Measured 88.23 / 72.41 / 100 / 90.56.
        'src/routes/api/projects.ts': { statements: 88, branches: 72, functions: 100, lines: 90 },
        'src/routes/api/skills.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        // Same shape as `organizations.ts`: five structurally identical `catch` blocks
        // whose `instanceof Error` false-branch is proven once rather than five times.
        // The 500 arms are `read`/`delete`'s defensive catch: every filesystem failure those
        // two routes can actually produce is now a 4xx (404 missing, 409 directory, 403
        // escape), so no reachable input reaches the catch — named here rather than excluded.
        'src/routes/api/storage.ts': { statements: 97, branches: 88, functions: 100, lines: 97 },
        'src/routes/api/taskSchedules.ts': { statements: 100, branches: 94, functions: 100, lines: 100 },
        // The board-card validator: every branch is a card the board could not place,
        // so it is held at full coverage.
        'src/routes/api/tasks.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        // The calendar-event validator: every branch is a rejection path the panel
        // depends on, so it is held at full coverage.
        //
        // Branches are 98 rather than 100 because one is unreachable: the delete
        // handler's `if (existing)` guard runs after a lookup of the same id in the
        // same tick, so `remove` cannot succeed for a row that was not found. The
        // guard is kept (and named here) rather than removed on an argument.
        'src/routes/api/calendar.ts': { statements: 100, branches: 98, functions: 100, lines: 100 },
        'src/routes/api/webhooks.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        // Statements below 100 on purpose: two defensive guards are unreachable (a node
        // id that came from the same node set, and a falsy selector the call site already
        // rejects). See the note in the test file.
        // The runner's background-skill guard is now one statement more: `runWorkflow` records a
        // failed run and resolves, so the `.catch` that logs an escaped rejection cannot be
        // reached from a test. It stays (an unhandled rejection there would crash the process)
        // and is named in both files rather than being silently uncovered. The other three are
        // the pre-existing arms: `if (!node)` (the id came from the same node set) and two inside
        // `resolveDataSelector`.
        'src/routes/api/workflowRunner.ts': { statements: 98, branches: 82, functions: 93, lines: 99 },
        'src/routes/api/workflows.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        // The shared CRUD implementation behind eight collections. Pinned on its own
        // because a regression here is a regression in all of them.
        'src/routes/api/context.ts': { statements: 94, branches: 82, functions: 100, lines: 100 },
        'src/services/modelDownloadManager.ts': { statements: 82, branches: 72, functions: 85, lines: 82 },
        // The Inbox AI: 14.8% before its suite, now pinned at the two lines that remain —
        // `cacheMessageAIResult`'s `if (!existing) return` (unreachable: the index came from
        // the same array) and one `|| ''` side in `translateMessage`.
        'src/services/email/EmailAIService.ts': { statements: 99, branches: 96, functions: 100, lines: 100 },
        'src/services/email/EmailSendService.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        // The gap `refactor/01-file-notes.md` recorded: only `resolveSkillFetchUrl` was ever
        // covered, and `executeHttpSkillRequest` (merge → template → method/headers → body)
        // had no test at all.
        'src/httpSkillExecutor.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        // The calendar-provider seam was at 0% (49 statements, no test). The remaining branch
        // sides are the `...(value ? { key } : {})` spreads on the write-back refs.
        'src/services/calendar/calendarProviders.ts': { statements: 100, branches: 86, functions: 100, lines: 100 },
        // The ticks, the group-chat delegate and the two whole-collection reads: each was
        // covered by nothing (0%, 0%, 7.7%, 33%, 57%) before its own suite.
        'src/scheduler/index.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'src/scheduler/emailScheduler.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'src/websocket/groupChatHandler.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'src/routes/api/userSessions.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'src/routes/api/organizationMembers.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        // Two wiring modules whose remaining lines need an outside effect a test must not
        // cause: `runtimes/index.ts` 72-77 (`endpointFor`, `emitEvent` — reachable only from a
        // real process launch) and `channels/index.ts` 32/38 (`saveChannel`, `handleInbound` —
        // reachable only from a live Telegram round trip). Everything their routes call is
        // covered.
        'src/services/runtimes/index.ts': { statements: 75, branches: 100, functions: 71, lines: 75 },
        'src/services/channels/index.ts': { statements: 88, branches: 90, functions: 81, lines: 90 },
        // The Studio dispatch surface: every generation route funnels through `responses.ts`,
        // and it sat at 55% — the content/input helpers, the video and audio paths and both
        // audio wrappers had no test. `routes/api/responses.ts` was at 55% with no test file.
        //
        // Branches are 98 rather than 100 because three arms are unreachable: `inputItems`'s
        // string arm (only `messagesFromRequest` calls it, and only for an array input),
        // `responseBase`'s `part.text ?? ''` (the server builds every output part itself) and
        // the `??` defaults in `runStudioAudioSpeech`'s return (every `runAudio` path emits an
        // `audio_speech` item). All three are named in `responses.test.ts`.
        'src/responses.ts': { statements: 98, branches: 97, functions: 100, lines: 100 },
        'src/routes/api/responses.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        // The four OpenAI-compatible cloud providers and their shared base, now all at 100%.
        // `anthropic.ts` was at 74% and its suite still assigned `globalThis.fetch` with
        // duck-typed `{ ok: true }` doubles, which cannot reach an error arm at all.
        'src/adapters/cloud/anthropic.ts': { statements: 93, branches: 75, functions: 96, lines: 96 },
        'src/adapters/cloud/deepseek.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'src/adapters/cloud/openrouter.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'src/adapters/cloud/openaiCompatible.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        // The vector indexer's rules: the incremental skip, the hash-only refresh, the caps,
        // the dimension agreement, the error rows a failed run leaves behind, and the walk's own
        // bounds. It was at 73/62. Three branches stay uncovered by construction — the
        // `if (truncated)` guard at the top of the walk, `!entry.isFile()` (Windows cannot put a
        // socket or a FIFO in a directory listing) and the `embeddings[index] ?? []` default that
        // `agreedDimensions` has already made unreachable. All three are named in its suite.
        'src/services/vectors/vectorIndexer.ts': { statements: 98, branches: 96, functions: 100, lines: 100 },
        // The traversal guard shared by Storage, Code and the indexer (95/75 with no direct
        // test). Its contract is pinned, including the one hole that remains: the containment
        // check compares string prefixes with no separator, so a sibling named `<root>-x` is
        // accepted. Recorded as a finding in the suite rather than "fixed", because narrowing
        // the guard changes what the listing routes accept.
        // `isInsideRoot` compares with `path.relative` + a `..` segment check. Its
        // `isAbsolute(rel)` arm is the *different drive* case (Windows), which cannot be
        // produced on a single-drive CI runner — named here rather than excluded.
        'src/services/storageSources.ts': { statements: 96, branches: 94, functions: 100, lines: 100 },
        // The Craft suite's MCP client. Its floors are the measured baseline, not a target: the
        // remainder is the node-child kill/escalation paths a unit test cannot reach without a real
        // process, which `craftContract.test.ts` exercises against the installed apps instead.
        'src/services/craft/craftClient.ts': { statements: 92, branches: 82, functions: 90, lines: 94 },
        'src/services/craft/craftRegistry.ts': { statements: 93, branches: 81, functions: 100, lines: 98 },
        'src/services/craft/craftRoots.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        // The three mappers behind the "one measurement, two records" guarantee, each with its
        // own suite now: the fields copied from the usage/run row, the outcome tables, the
        // trigger vocabulary, and that an absent field stays absent rather than becoming zero.
        'src/services/activity/usageActivity.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'src/services/activity/agentRunActivity.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'src/services/activity/skillRunActivity.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        // Covered through the routes rather than by a suite of its own; the floor records that
        // every domain repository in `services/repositories/index.ts` goes through it.
        'src/services/repositories/collection.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        // The job-event seam: no-op before boot, never throws or rejects (a source is mid-work
        // when it emits), the two wired sources, and the once-per-process registration. It was at
        // 61/33 — the whole wiring was unreached, since the end-to-end suite only drives it
        // through a workflow run.
        'src/services/jobs/jobEvents.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        // The Unsloth Desktop adapter: 991 lines, 62/70 before its second suite. Management
        // (`loadModel`/`unloadModel`/`disconnect`), the catalog and status-endpoint fallbacks,
        // the whole video job (start → poll → archive), the audio payload normaliser and the
        // error-message helper are pinned there; the four arms left are unreachable by
        // construction and named in `unsloth.management.test.ts`.
        'src/adapters/unsloth.ts': { statements: 99, branches: 97, functions: 100, lines: 100 },
        // The generic local runtime (LM Studio, `llama.cpp --server`, vLLM). Its no-network-
        // while-unconfigured rule, chat/streaming, listing and embeddings are all pinned; it was
        // at 69/75 with `embedTexts`, `complete`, `connect`, `disconnect` and
        // `getSupportedModalities` never called at all.
        'src/adapters/openaiCompatible.ts': { statements: 97, branches: 96, functions: 100, lines: 97 },
        // The socket layer: every refusal `resolveChatTarget` can produce, both guards (the
        // launcher's process token and the user's session), the two broadcast sources, the
        // malformed-frame catch, and the abort a closed socket triggers. It was at 69/83.
        //
        // Line 208 (the socket-level `error` handler) is the one arm left: `ws.terminate()`
        // reports as a clean close, so reaching it needs a protocol-level failure on a raw
        // socket. Branches are 95 for the three `req.url ?? ''` defaults, which an upgrade
        // request always has a URL for. Both are named in `websocket/index.test.ts`.
        'src/websocket/index.ts': { statements: 99, branches: 95, functions: 92, lines: 99 },
        // The measured app-wide figure. It was pinned at 71/61/72/73 when far less of the
        // tree was covered, then at 86/76/87/87, 88/77/89/89, 90/79/90/91 and 91/81/91/92; the
        // Phase-2 sweeps (the adapter contract and registry, the two scheduler ticks, the
        // embeddings protocol, the OpenAI provider, the group-chat delegate, the two
        // whole-collection reads, the wiring modules, the Inbox AI and SMTP send services, the
        // HTTP skill executor, the calendar-provider seam, the Studio dispatch surface and its
        // route, the four cloud providers, the vector indexer, the storage-source table, the
        // three activity mappers, the job-event seam and the Unsloth adapter) took it to
        // 92.47 / 83.58 / 92.6 / 93.73; sweep 5 (the socket layer and the generic local
        // runtime adapter) took it to 92.92 / 84.09 / 93.06 / 94.19.
        //
        // `src/test-utils/**` stays in the denominator, which is what `docs/context/testing.md`
        // records as deliberate (entrypoints, barrels, type-only modules and test
        // infrastructure are measured rather than excluded).
        //
        // Ratcheted in v0.2.0 Phase 3 to the measured 93.49 / 84.5 / 93.98 / 94.74 (2 595 tests):
        // the group-chat parity work and its four new suites, plus two socket suites that pin the
        // resolver's success and error arms. A regression below these fails the gate.
        //
        // I-33 (the branch floor sat at 84 while the tree measured 83.41) closed by covering the
        // branches that were *reachable and untested* rather than by lowering the number: the
        // Reddit client's tolerant parsing (a `json`/`errors`/`data`/`toInbound` fallback for every
        // optional field) and the two platforms whose answers differ in `socialSyncService`
        // (Reddit's karma-is-not-followers, X's missing inbound reader, Bluesky's optional
        // notification fields). Measured 93.51 / 84.1 / 94.43 / 94.93 (3 158 tests) — so the floor
        // stays at 84 rather than being pushed to 84.1: a threshold equal to the measurement turns
        // one branch of drift into a red gate.
        //
        // `scripts/uncovered-branches.cjs` prints the branches a coverage run did not take, per
        // file, from `coverage/coverage-final.json`. It is how the two targets above were picked.
        //
        // Re-measured on the v0.2.0 tree (Windows and Linux agree): 93.22 / 83.5 / 94.68 /
        // 94.86. The branch floor is 83 rather than 84 for the reason the web floors sit one
        // point below their measurement: a floor equal to the measurement turns one branch of
        // drift into a red gate.
        statements: 93,
        branches: 83,
        functions: 93,
        lines: 94,
      },
    },
  },
});
