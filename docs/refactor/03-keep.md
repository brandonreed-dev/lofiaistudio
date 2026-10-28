# Keep — what is already the benchmark

Preserve these; they are the shapes new code should copy. Writing them down is what stops a
foundation pass from "improving" the parts that already work.

## Modules worth copying

| Module | Why it is the benchmark |
| --- | --- |
| `services/email/*` | Pure builders (`emailAuth`, `imapFolders`), a narrow injectable seam (`imapClient` → `ImapSession`, `imapWatcher` → `WatchableClient`), never-throw action outcomes (`imapActions`), and rationale comments that explain the *why* (imapflow over node-imap; mirror mailbox skipping). |
| `services/transportSecurity.ts` | The localhost boundary in one module: per-launch token, Host/Origin allowlists, loopback rules, with the packaged-build exception documented. |
| `services/keyProvider.ts` + `cloudKeys.ts` | Env → OS keychain → `0600` file, versioned ciphertext (`enc:v1:`), and a legacy re-encrypt-on-read path. |
| `services/usage/usageRecorder.ts` | One measurement, recorded on success **and** failure, with an optional `onRecord` seam so the Activity row is written from the same numbers. |
| `services/agents/agentRunRecorder.ts` | The same three rules for agent work, plus an `AbortController` per run so Stop is a real abort. |
| `services/jobs/eventLedger.ts` | A loop guard designed *before* the feature: origin tag in `AsyncLocalStorage`, depth cap, per-job cooldown. |
| `services/runtimes/processSupervisor.ts` | Readiness-based state machine, crash-loop limit, tree kill, bounded log ring with a monotonic cursor. |
| `services/vectors/vectorIndexer.ts` | Incremental rules (size+mtime skip, content hash confirm), stated caps, transactional per-file replace. |
| `adapters/wav.ts` | Dependency-free, side-effect-free, fully tested pure functions. |
| `adapters/sse.ts` | One stream parser (NDJSON + SSE) with a picker callback, replacing six copies. |
| `groupChat/judgeDecision.ts` | Pure decision logic, re-exporting shared clamps instead of duplicating them. |
| `packages/shared/src/defined.ts` | `defined()` and `Patch<T>`: the two helpers that make the strict tsconfig flags livable. |
| `packages/shared/src/cron.ts` | One cron rule read by the tick, the validator and the panel. |
| `apps/web/src/lib/api.ts` | The single HTTP client: token header, `ApiError`, `FormData` handling. |
| `apps/web/src/lib/queries/*` | Server state in one cache with keyed reads; writes invalidate prefixes. |
| `apps/web/src/stores/shared/*` | Slice factories + `STORAGE_KEYS` + `installMemoryStorage()`. |
| `apps/web/src/test/{msw,axe}.ts` | The only two ways to fake a wire or assert accessibility. |

## Practices to keep

- **`createXxxRouter(deps)` + `createApiRouteHelpers`** (`respond`/`fail`, `createCrudRoutes`)
  — every router uses it; a new one must too.
- **zod at the boundary** — `schemas/entities.ts` and `schemas/generation.ts` are the only
  places a request body is trusted.
- **Rate a count of links as a real zero, and a missing measurement as `—`.** The Jobs,
  Agents, Skills, Dashboard and Servers panels all follow this; it is the codebase's most
  distinctive rule.
- **A cancellation is not a failure.** Excluded from every success-rate denominator; kept in
  every total.
- **The panel pattern**: domain state in a store, ephemeral UI state colocated, focused hooks,
  pure logic extracted and tested, root thin.
- **One write surface per kind of write** (`useAgentActions`, `useTaskBoard`, `useServerDraft`,
  `useIntegrationActions`, …), with the payload built by a pure, tested function.
- **A secret is never sent blank, and never returned.** Every editor follows it.
- **Owner checks before the operation, refusal messages over silence.** `userWriteGuards`,
  `guard` on `createCrudRoutes`, and the "why this button is disabled" tooltips.
- **Timers are `unref()`ed and torn down on shutdown** — the IMAP, supervisor, scheduler,
  retention and watchdog timers all do it.
- **Test the behaviour, not the mock.** The suites in `08-completion` were worth their cost
  precisely because they assert bodies, refusal codes and recorded rows.
