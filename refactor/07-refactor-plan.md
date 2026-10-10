# Refactor Plan — LoFi AI Studio (Phase 4, revised v4)

> **Status: complete.** All of Steps 0–14 have shipped. See `08-completion.md` for
> the per-step evidence and the list of what is deliberately still open. The
> pre-refactor analysis in `04-issues.md` / `05-duplication.md` is historical.

Ordered, independently shippable steps. Foundational changes (security, config, types,
validation, persistence, layering) come first; dependent changes follow. Each step lists
goal, files, dependencies, risk, and verification. Target patterns are the decisions in
`06-conventions.md`.

## Decisions incorporated (your answers + latest direction)

| # | Decision |
|---|---|
| 1 | Cloud video/audio parity — **yes**, route through `runStudioResponse`. |
| 2 | Styling — **Tailwind + Radix**. |
| 3 | Encryption key — **`KeyProvider`** (env override → OS keychain via `@napi-rs/keyring` → `0600` file fallback); **versioned ciphertext**. |
| 4 | DB — **SQLite via Drizzle ORM**. |
| 5 | `workflowComfyUI.ts` — **remove**. |
| 7 | Cron — **full support**. |
| — | SSR — **dropped**; the `/pages/` restructure is cancelled. **Electron wrapper** is a future roadmap item. |
| — | Localhost security — **non-optional**: per-launch bearer token, Host/Origin allowlists, bind `127.0.0.1`, SSRF limits. |
| — | Data dirs — **`env-paths`** per platform + a separate user-configurable models dir. |
| — | New from `06` — **zod** validation/config, **pino**, **helmet/rate-limit**, **MSW**, **ESLint flat + Prettier**, **TanStack Query**, **repository layer**, **Drizzle**. |

---

## Step 0 — Characterization tests + web-structure review
- **Goal**: lock in current behavior; complete the web line-review (done — `01-file-notes.md`).
  Outstanding test-writing: `cronParser`, `cloudKeys`, `db/index`, `workflowRunner`, SSE parser.
- **Deps**: none. **Risk**: low. **Verify**: `npm test` green.

## Step 1 — Encryption via `KeyProvider` (Critical)
- **Goal**: replace XOR-obfuscation with AES-256-GCM backed by a `KeyProvider` interface and
  three implementations, selected in order **env override → OS keychain → `0600` file fallback**:
  - `EnvKeyProvider` — `CLOUD_ENCRYPTION_KEY` (Docker/server deployments).
  - `KeychainKeyProvider` — `@napi-rs/keyring` (macOS Keychain, Windows Credential Manager,
    libsecret). Identical in browser mode and Electron, so the server never depends on
    `safeStorage`.
  - `FileKeyProvider` — a random 32-byte key in a `0600` file under the config dir (headless
    Linux / no keychain).
  Ciphertext is **versioned** (`enc:v1:<iv.authTag.ciphertext>` base64) so the format can be
  migrated later.
- **Files**: `services/keyProvider.ts` (new); `services/cloudKeys.ts` (versioned cipher);
  `apps/server/package.json` (`@napi-rs/keyring`).
- **Deps**: Step 0 cloudKeys tests. **Risk**: high (legacy XOR values must migrate once;
  keychain availability varies by platform).
- **Verify**: round-trip + legacy-XOR migration tests; each provider's getOrCreate path; a
  re-encrypt-on-read path for `enc:v0`; masked keys still returned.

## Step 2 — Config, data directories & shared utilities
- **Goal**: `zod`-validated `config.ts` loaded once; **`env-paths`** for config/data/cache/log
  (per platform) with a **one-time migration** of `~/.lofiaistudio`; a separate,
  **user-configurable models directory** (default under the data dir, overridable via setting)
  so weights can live on a bigger drive and out of backups; `services/paths.ts`,
  `services/selfOrigin.ts`, shared `newId()`, a single SSE parser in `adapters/base.ts`.
- **Files**: new `config.ts`/`paths.ts`/`selfOrigin.ts` + a migration util; `adapters/base.ts`;
  update inline `process.env`/`homedir()`/self-origin callers + `db/index.ts`,
  `transformers.ts`, `*Outputs.ts`, `modelDownloadManager.ts`.
- **Deps**: Step 1. **Risk**: low-medium (directory move must not lose data). **Verify**:
  typecheck + tests; migration test (old dir → env-paths); models resolve from the new dir.

## Step 3 — Shared type consolidation
- **Goal**: one `Role`; one `SmartReplyOption`/`WritingStyle`; one `emailThreadParser`;
  one `ModelStatus`; fix `WorkflowVersion`/`ProjectVersion`; add `Model3DJob`; shared JAYNE seed.
- **Files**: `packages/shared/src/types/*`; `emailThreadParser.ts` + `seed.ts` (new); delete
  server+web copies; update `EmailAIService.ts`, `db/index.ts`, `layout/constants.ts`.
- **Deps**: Step 0. **Risk**: low-medium. **Verify**: typecheck + tests; single definition via grep.

## Step 4 — Validation (zod) at the API boundary
- **Goal**: add `zod` to `packages/shared`; define request/response schemas; validate in
  `createApiRouteHelpers` + generation routes; replace `req.body as T` casts.
- **Files**: `packages/shared/src/schemas/*` (new); `routes/api/context.ts`; generation routes.
- **Deps**: Step 3. **Risk**: medium (malformed input now 400s). **Verify**: integration tests
  + new validation tests (bad bodies → 400 with typed error).

## Step 5 — SQLite via Drizzle + repository layer
- **Goal**: replace the JSON-file DB with SQLite using **Drizzle ORM** (`drizzle-orm` +
  `better-sqlite3` driver + `drizzle-kit` migrations). Typed schema for typed entities,
  keyed-JSON table for the rest. **A corrupt file must never silently reset to empty** — it is
  a hard error with a backup/prompt. One-time JSON import + archive. Insert a repository layer
  so routes stop importing `dbOperations` directly.
- **Files**: `apps/server/package.json`; `db/schema.ts` + `db/index.ts` + `drizzle.config.ts`
  + migrations (new); `services/repositories/*` (new); routes touching `dbOperations`;
  `services/email/*` (drop the `persist()` re-set hack).
- **Deps**: Steps 0/2/3. **Risk**: high. **Verify**: fixture JSON migration test; corruption →
  hard error test; integration tests (api/auth/chat/inbox/users) green; restart preserves data.
## Step 6 — Localhost security (non-optional)
- **Goal**: harden the localhost attack surface. Any website can hit `127.0.0.1`, and the
  server runs code, HTTP skills and file endpoints, so:
  - a **per-launch bearer token** the launcher (`scripts/dev.mjs`, future Electron) passes to
    the browser/Electron window, required on all `/api` + `/ws` (except `/health`);
  - **Host + Origin allowlists** (reject anything but `127.0.0.1`/`localhost`/the app origin)
    to defeat DNS rebinding and cross-site requests;
  - **bind to `127.0.0.1` only**; LAN/hosted mode is an explicit opt-in flag with documented risk;
  - **SSRF limits in `httpSkillExecutor`** (deny private/link-local/loopback targets, pin DNS,
    forbid redirects to disallowed ranges).
- **Files**: `app.ts`/`index.ts` (bind + middleware); new `services/transportSecurity.ts`;
  `scripts/dev.mjs`; `httpSkillExecutor.ts`.
- **Deps**: Step 2. **Risk**: medium (dev proxy/CORS and every client call must carry the token).
- **Verify**: integration tests use the token; spoofed `Host`/`Origin` rejected; SSRF probes
  against `127.0.0.1`/`169.254.169.254` blocked; LAN mode off by default.

## Step 7 — Observability & security hardening
- **Goal**: adopt `pino` + `pino-http` (structured logs, secret redaction); add `helmet` and
  `express-rate-limit` on login/register/webhook-trigger; remove `passwordHash` from the public
  `User` wire type.
- **Files**: `apps/server/package.json`; `app.ts`/`index.ts`; `services/logger.ts` (new);
  replace `console.*` + `[Component]` prefixes; `packages/shared/src/types/users.ts`.
- **Deps**: Step 6. **Risk**: low-medium. **Verify**: `npm test` (rate-limit disabled in test
  env); logs are JSON; auth routes still work.

## Step 8 — Route layer unification (+ remove `workflowComfyUI.ts`)
- **Goal**: every router uses `respond`/`fail`; extract the shared ComfyUI-workflow route
  helper; **delete `routes/api/workflowComfyUI.ts`**; route `chat.ts` summarize through the
  adapter registry.
- **Files**: `routes/api/{chat,auth,organizations,settings,cloudProviders,storage,code}.ts`;
  `routes/api/image|video|model3d.ts`; `routes/api/workflowComfyUI.ts` (delete); `api.ts`;
  `registerApiRoutes.ts`.
- **Deps**: Steps 4/5. **Risk**: medium. **Verify**: integration tests; manual chat + summarize;
  workflow CRUD on image/video/3d; no `workflowComfyUI` references remain.

## Step 9 — Single model resolution + cloud parity
- **Goal**: `workflowRunner`/adapters delegate to `modelResolver.ts`; **make video/audio
  cloud-capable** via `runStudioResponse`.
- **Files**: `modelResolver.ts`, `workflowRunner.ts`, `responses.ts`, `video.ts`, `audio.ts`,
  `packages/shared/src/responseConverters.ts`.
- **Deps**: Step 8. **Risk**: medium. **Verify**: local + cloud generation integration tests.

## Step 10 — Adapter deduplication
- **Goal**: shared SSE parser used by all cloud + ollama; `OpenAICompatibleAdapter` base for
  openai/deepseek/openrouter; split `AudioAdapter` into `SttAdapter`/`TtsAdapter`; qwen3 share a base.
- **Files**: `adapters/cloud/*`, `adapters/ollama.ts`, `adapters/qwen3-*.ts`, `adapters/base.ts`,
  `modelResolver.ts`, `audio.ts`.
- **Deps**: Steps 2/9. **Risk**: medium. **Verify**: adapter unit tests + audio integration.

## Step 11 — Output archiver + full cron
- **Goal**: single `persistOutputs`; replace the hand-rolled `cronParser` with a real cron
  library (5-field, day-of-month/day-of-week), explicit error for unsupported expressions.
- **Files**: `services/*Outputs.ts` → `services/outputs.ts`; `scheduler/cronParser.ts` (+ tests).
- **Deps**: Step 2. **Risk**: low-medium. **Verify**: output archiver tests; cron tests.
## Step 12 — Web data layer: TanStack Query + slice/service consolidation + MSW
- **Goal**: introduce **TanStack Query** for server-cache reads (models, runtimes,
  orchestration collections, activity, downloads), keeping Zustand for client/UI + streaming
  state; `createComfyWorkflowSlice` + `openStudioSocket` + `comfyWorkflowService(modality)`;
  **adopt MSW** to replace the three divergent fetch-mocking styles.
- **Files**: `apps/web/package.json`; `stores/*` (server-cache slices → query hooks);
  `stores/shared/*`; `lib/services/{ws,comfyWorkflowService}.ts` (new); `lib/services/*`; tests.
- **Deps**: Steps 3/4. **Risk**: medium (large but mechanical; behavior unchanged).
- **Verify**: store/query tests + `npm run build`; MSW intercepts the wire contract.

## Step 13 — Styling migration (incremental) + dead code cleanup
- **Goal**: migrate `orch-*` + inline styles to Tailwind/Radix via `ui/` primitives; replace
  `useAppDialog` with `@radix-ui/react-dialog`; fix the `MarkdownRenderer` link-scheme XSS;
  retire legacy `ModelSelector`, `useStarredIds`/`useItemTags`, `useNeovimStore`, dead smoke
  tests, commented nav, `ponytail:` comments, mojibake; fix indentation/whitespace and the
  chat panel's `.js` import extensions.
- **Files**: `components/**` (no `/pages/` move — see roadmap note), `stores/index.ts`, `lib/*`,
  `agentTools/constants.ts`.
- **Deps**: Step 12. **Risk**: low per-file (UI-only), high volume. **Verify**: visual regression
  + build + component tests; split into per-panel PRs.

## Step 14 — Tooling: ESLint flat config + Prettier + blocking CI
- **Goal**: migrate to ESLint flat config; add Prettier; add `lint-staged`; make CI lint +
  typecheck **blocking**; add `@typescript-eslint/naming-convention` and the extra `tsconfig`
  strictness flags (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`).
- **Files**: `.eslintrc.cjs` → `eslint.config.*`; `.prettierrc`; `tsconfig*.json`;
  `.github/workflows/ci.yml`; `package.json`.
- **Deps**: Steps 12-13. **Risk**: low. **Verify**: CI green on a clean run.

---

### Roadmap items (out of scope for this refactor)
- **Electron wrapper** — wraps the existing web UI + local server. When built, harden it with
  `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, a strict CSP, and blocked
  navigation/`window.open`. It reuses the same `KeyProvider` keychain + per-launch bearer token,
  so no Electron-only security path is introduced.
- **SSR** — dropped; no `/pages/` rename.

### Remaining notes
- In-repo `.md` docs (`docs/panel-refactor-pattern.md`, `apps/web/src/stores/README.md`) are
  historical, not authoritative; `refactor/` docs are authoritative. Rewrite/retire them after
  Step 13.
- Order is dependency-driven: config (2) → types (3) → validation (4) → persistence (5) →
  transport/localhost security (6) → route/adapter layers (8-10). TanStack Query + MSW (12)
  land after validation so query hooks bind to typed, validated endpoints.


