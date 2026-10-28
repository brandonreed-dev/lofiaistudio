# Conventions — Decisions & Target Patterns (Phase 4, revised)

Each decision lists:
- **(a) industry-standard** — what a senior engineer at a well-run TypeScript/React/Node
  team would use today (2026), with the specific library/pattern.
- **(b) best in-repo** — the strongest candidate already present.
- **(c) chosen** — the standard to adopt.
- **(d) justification** — required whenever (c) ≠ (a), and never "it's already used here".

Prevalence is used **only** to break a tie between two *equally standard* options.

---

## 1. Data fetching & I/O

- **(a) Industry standard**: native `fetch` (undici on Node 20+) wrapped in one typed
  HTTP client with timeout/retry + `AbortSignal`; typed service functions per domain;
  a single shared SSE parser (`eventsource-parser`) for server-side streams and
  `@microsoft/fetch-event-source` (or native streaming) on the browser; WebSocket through
  a small typed wrapper. One reason: a single client is the only place to enforce
  timeouts, auth, retries and consistent errors.
- **(b) Best in-repo**: `lib/api.ts` `api<T>()` + `ApiError`; `BaseRuntimeAdapter` +
  `AdapterRegistry` + `runStudioResponse`; `openChatStream`/`openGroupChatStream`.
- **(c) Chosen**: keep `api<T>()` + adapter registry + services, and (i) add one shared
  SSE parser used by *all* adapters (kills the 6 copies), (ii) extract the duplicated
  WS-connect boilerplate into `openStudioSocket()`, (iii) move route-level raw `fetch`
  (chat summarize, self-origin) behind typed services, (iv) add timeout + `AbortSignal`
  to the shared client. No library change needed.
- **(d)**: none — (c) is (a) applied to the existing surface.

## 2. Error handling

- **(a) Industry standard**: a typed `AppError` base (with `code`/`status`), one
  centralized Express error middleware, HTTP status codes as the source of truth, and a
  `Result<T, E>`/never-throw convention only where a function's failure is expected.
  Client mirrors it with a typed `ApiError`.
- **(b) Best in-repo**: `createApiRouteHelpers` `respond`/`fail` + `ApiResponse<T>`
  envelope; `lib/api.ts` `ApiError`; the email module's never-throw `{ success, error }`.
- **(c) Chosen**: add a centralized Express error middleware + typed `AppError`, route
  all `fail()`/throws through it, and standardize expected-failure paths on the email
  module's Result style. Keep the `ApiResponse<T>` envelope as the wire shape for now.
- **(d)**: keeping the envelope is a *contract* choice (client + WS both consume it),
  not a style choice; dropping it is a separate client-migration step. A centralized
  handler is adopted because scattered `res.status().json()` is where status codes drift.

## 3. State management

- **(a) Industry standard**: **TanStack Query** for server/cache state (fetching, cache
  invalidation, retry, loading/error) + **Zustand** (or Jotai) for client/UI state only.
  Reason: server data and UI state have different lifecycles; mixing them is the root of
  "stale vs loading" bugs.
- **(b) Best in-repo**: Zustand stores composed from `stores/shared` slice factories;
  `api()` in services; WebSocket events patching store state.
- **(c) Chosen**: introduce TanStack Query **incrementally** for the server-cache-shaped
  reads (models, runtimes, orchestration collections, activity, downloads), keeping
  Zustand for client/UI state and WebSocket-driven streaming state.
- **(d)**: none — (c) is (a), phased to limit churn; the slice factories stay (they are
  client-state concerns, not server cache).

## 4. Config, secrets & data directories

- **(a) Industry standard**: `zod`-validated env (`dotenv`/`dotenv-flow`) loaded once into
  a typed `config`; **`env-paths`** for per-platform config/data/cache/log directories;
  **secrets via a `KeyProvider` abstraction** (env override → OS keychain → file fallback)
  with **versioned ciphertext**; a separate, user-configurable models directory.
- **(b) Best in-repo**: shared constants + `DEFAULT_*_PARAMS`; `STORAGE_KEYS`; scrypt
  password hashing; the (broken) XOR key scheme.
- **(c) Chosen**: `config.ts` with `zod`; `env-paths` dirs with a one-time `~/.lofiaistudio`
  migration; a user-configurable models dir (default under data, kept out of backups); a
  `KeyProvider` (`EnvKeyProvider` → `KeychainKeyProvider` via `@napi-rs/keyring` →
  `FileKeyProvider` `0600`) with `enc:v1:` versioned ciphertext.
- **(d)**: none — (c) is (a); the inline `process.env`/`homedir()` fallbacks and the
  hardcoded key are exactly the drift and the secret-in-source the standard eliminates.

## 5. Validation (new — was absent from the audit)

- **(a) Industry standard**: **zod** — schema-first validation at every boundary (HTTP
  request bodies, env, runtime/API responses), with TS types derived from the schemas and
  the same schemas shared server→client via `@lofiaistudio/shared`.
- **(b) Best in-repo**: none — request bodies are `req.body as T` casts; env is
  unvalidated; API responses are `any`-typed.
- **(c) Chosen**: add `zod` to `packages/shared`; define request/response schemas for the
  API surface and validate in the route helpers (`createCrudRoutes` + generation routes).
- **(d)**: none — (c) is (a). This is the single highest-leverage addition; today a
  malformed body is trusted end-to-end.
## 6. Naming

- **(a) Industry standard**: `@typescript-eslint/naming-convention` enforcing PascalCase
  components/classes, camelCase functions/variables, `use*` hooks, lowerCamel files; no
  redundant suffixes beyond disambiguation.
- **(b) Best in-repo**: `useXxxStore`, `createXxxSlice`, `createXxxRouter` (consistent).
- **(c) Chosen**: add the naming ESLint rule; standardize server service files to
  lowerCamel (`cloudKeys.ts` style) and retire `Email*Service.ts` PascalCase file names;
  drop the `.js` import extensions in the chat panel folder.
- **(d)**: none — (c) is (a).

## 7. Folder structure & layering

- **(a) Industry standard**: feature/route-based co-location with an inward dependency
  direction: routes → services → repositories/data-access → infra/adapters, where routes
  never touch persistence and services never know HTTP. (A `/pages/` layout matters only if
  SSR is on the table.)
- **(b) Best in-repo**: `routes/api/<resource>.ts` + `services/` + `adapters/` on the
  server; the panel root + `hooks/` + `parts/` pattern on the web.
- **(c) Chosen**: **keep the current web layout** (no `/pages/` rename) and insert a real
  repository layer on the server so routes stop importing `dbOperations` directly.
- **(d)**: the `/pages/` rename was tied to SSR, which is now dropped in favor of an
  Electron wrapper; with that benefit gone the rename is pure churn with no consumer. The
  layering change is kept because it is independent of any UI convention.

## 8. Typing

- **(a) Industry standard**: `strict` + `noUncheckedIndexedAccess` + `exactOptionalPropertyTypes`
  + `noImplicitOverride`; `unknown` at boundaries narrowed once; `zod`-derived types for
  wire data; no `as any`/`as unknown as` in production; `Date` in memory vs ISO `string`
  at rest.
- **(b) Best in-repo**: `strict` everywhere; discriminated unions; `SliceCreator` typing.
- **(c) Chosen**: enable the extra `tsconfig` strictness flags; replace `Record<string,
  unknown>` collections with typed rows after the SQLite migration; replace the loose
  `Studio*` `any` shapes with `zod`-derived types; remove `as any` from production code.
- **(d)**: none — (c) is (a).

## 9. Async style

- **(a) Industry standard**: `async/await` + `AbortSignal` for cancellable work; async
  `node:fs/promises` (no sync fs in request paths); `Promise.all` for parallelism; no
  `void promise` without a `.catch` that at least logs.
- **(b) Best in-repo**: `async/await` dominant; `AbortController` in llama.cpp + WS.
- **(c) Chosen**: keep `async/await` + `AbortSignal`; migrate sync fs in db/storage/outputs
  to async (or rely on `better-sqlite3`'s sync API for SQLite); eliminate silent
  `.catch(() => {})` in favor of `console.warn`.
- **(d)**: `better-sqlite3`'s synchronous API is a deliberate exception — single-process,
  no event-loop contention at this scale — and is the SQLite library chosen in Step 2.

## 10. Logging

- **(a) Industry standard**: **pino** — structured JSON logs, `pino-http` request logging,
  levels, and automatic redaction of secrets (authorization headers, keys).
- **(b) Best in-repo**: `console.log/error/warn` with a sporadic `[Component]` prefix.
- **(c) Chosen**: adopt `pino` + `pino-http`; standardize a `logger.child({ module })` per
  file; drop the ad-hoc `[Component]` strings.
- **(d)**: none — (c) is (a); structured logs are what make the existing scattered
  `console.error` calls greppable and secrets-safe.
## 11. Security hardening

- **(a) Industry standard**: `helmet`, `express-rate-limit`, `zod` input validation, strict
  CORS allowlists, AES-256-GCM at-rest secrets, scrypt/argon2id passwords, token-hash
  sessions, dependency/secret scanning; and for a **localhost server**, a per-launch bearer
  token, **Host + Origin allowlists** (DNS-rebinding defence), **loopback-only bind**, SSRF
  limits on any outbound-fetch executor, and (under Electron) `contextIsolation`/`sandbox`/
  strict CSP/blocked navigation.
- **(b) Best in-repo**: scrypt passwords + timing-safe compare, token-hash sessions, CORS
  with `credentials`, path-traversal guards.
- **(c) Chosen**: keep the in-repo positives; add `helmet`, `express-rate-limit`, the
  `KeyProvider` AES-GCM scheme (§4), `zod` validation (§5), and the **localhost hardening**
  set — per-launch bearer token, Host/Origin allowlists, `127.0.0.1` bind with explicit LAN
  opt-in, and SSRF limits in `httpSkillExecutor`. Electron hardening (`contextIsolation:true`,
  `nodeIntegration:false`, `sandbox:true`, CSP, blocked nav/`window.open`) is captured in the
  roadmap item and reuses this token + keychain.
- **(d)**: none — (c) is (a); the current XOR "encryption", wide-open `cors()`, and missing
  token/allowlist/SSRF guards are direct gaps against the standard.

## 12. Testing

- **(a) Industry standard**: **Vitest** + **Testing Library** + **MSW** (`msw`) for HTTP
  mocking (instead of `vi.mock`/`stubGlobal` fetch), **supertest** for Express integration,
  **Playwright** for E2E, v8 coverage thresholds on the critical paths. One mock style.
- **(b) Best in-repo**: Vitest per-workspace; supertest + isolated config dir; Testing
  Library + `installMemoryStorage`; the email module's fake-seam tests.
- **(c) Chosen**: keep Vitest/supertest/Testing Library; **adopt MSW** to replace the three
  divergent fetch-mocking styles (`vi.stubGlobal`, `globalThis.fetch as any`,
  `global.fetch as any`); wire up or delete the broken Playwright smoke test; add the
  missing `cronParser` test.
- **(d)**: none — (c) is (a); MSW is chosen over `vi.mock` because it tests against the
  real wire contract instead of a hand-rolled fetch double.

## 13. Tooling & DX (new — was absent from the audit)

- **(a) Industry standard**: **ESLint flat config** + **Prettier** + **TypeScript**
  strictness flags; `lint-staged`/`husky` pre-commit; **blocking** lint/typecheck/build in
  CI; a monorepo task runner (`pnpm` or `nx`/`turborepo`); `npm ci` lockfile; Dependabot.
- **(b) Best in-repo**: ESLint 8 + `@typescript-eslint/recommended` + `react-hooks`;
  `npm ci`; per-workspace scripts; Vitest aggregator.
- **(c) Chosen**: migrate to ESLint flat config + add Prettier; make CI lint/typecheck
  **blocking** (remove `|| true`); add `lint-staged`; keep npm workspaces (no `nx`/`turborepo`
  until build times warrant it).
- **(d)**: keeping npm workspaces over `nx`/`turborepo` is justified by repo size — three
  workspaces with fast builds don't need incremental orchestration yet; revisit when the
  monorepo grows. (Not "already used" — a measured scope call.)

## 14. Persistence & migrations (Drizzle)

- **(a) Industry standard**: an ORM/query builder with typed schema + migration tooling —
  **Drizzle ORM** (`drizzle-orm` + `drizzle-kit`) on `better-sqlite3` for an embedded
  single-process store. Corruption is a hard error surfaced to the user, never a silent
  reset-to-empty.
- **(b) Best in-repo**: the JSON-file `dbOperations` facade (with the corrupt-file-silently-
  resets bug) and ad-hoc "if field missing" migrations.
- **(c) Chosen**: Drizzle + `better-sqlite3` + `drizzle-kit` migrations; typed tables for
  typed entities, keyed-JSON table for the rest; a one-time JSON import; repository layer
  on top so callers keep a stable facade.
- **(d)**: none — (c) is (a); the current JSON store's silent-reset-on-corruption and
  versionless migrations are exactly what Drizzle's migration history removes.


