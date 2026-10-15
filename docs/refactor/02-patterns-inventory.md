# Patterns Inventory — LoFi AI Studio (Phase 3)

Every distinct approach in use, per concern, with where it appears and how
prevalent it is. Derived from `01-file-notes.md`.

## Data fetching / I/O

| Approach | Where | Prevalence |
|---|---|---|
| Raw `fetch()` inside adapter classes | `adapters/ollama.ts`, `comfyui.ts`, `qwen3-*.ts`, `unsloth.ts`, `adapters/cloud/*` | ~8 adapter files (dominant in adapters) |
| `BaseRuntimeAdapter.fetchJson()` / `streamResponse()` helpers | `adapters/base.ts` (defined), used by subclasses inconsistently | helper exists; many adapters bypass it |
| Copy-pasted SSE streaming loop (`buffer.split('\n')` + `JSON.parse`) | `ollama.ts` (×2), `openai.ts`, `anthropic.ts`, `deepseek.ts`, `openrouter.ts` | 6 copies |
| `httpSkillExecutor.executeHttpSkillRequest()` | `httpSkillExecutor.ts`, called by `skills.ts` route + `skillTools.ts` | 1 canonical + 2 callers |
| `runStudioResponse()` (adapter-registry dispatch) | `responses.ts`, called by text/image/3d/responses routes | 1 canonical |
| Direct adapter calls via `resolveVideoModel`/`resolveAudioModel` | `video.ts`, `audio.ts` | 2 routes (bypass Studio layer) |
| `api<T>()` JSON client (`lib/api.ts`) | all web `lib/services/*` + stores | dominant web pattern |
| WebSocket streaming | `lib/services/chatService.ts`, `groupChatService.ts`, `downloadEvents.ts` (ws-url+token boilerplate ×3) | 3 files |
| `loadShared: () => Promise<any>` dynamic import seam | text/image/3d routes, `registerApiRoutes`, `app.test.ts` mock | test seam leaking into production |
| Hardcoded self-origin fetch (`127.0.0.1:${port}` / `LOFIAI_API_SELF_ORIGIN`) | `httpSkillExecutor.ts:11`, `groupChatOrchestrator.ts:502`, `scheduler/index.ts:19`, `chatHandler.ts:51` | 4 copies |
| Direct Ollama fetch (bypassing registry) | `chat.ts` summarize endpoint | 1 outlier |
| Node `node:https` custom client (IPv4 + redirect) | `modelDownloadManager.ts` | 1 (justified) |

## Error handling

| Approach | Where | Prevalence |
|---|---|---|
| `respond()`/`fail()` helpers from `createApiRouteHelpers` | most `routes/api/*` routers | dominant (refactored routes) |
| Raw `res.json({ success, error })` / local `respond`/`fail` | `chat.ts`, `auth.ts`, `organizations.ts`, `settings.ts`, `cloudProviders.ts`, `storage.ts`, `code.ts` | 7+ older routes |
| Throw `Error`, caught → `fail(res, error)` | generation routes, `responses.ts` | dominant |
| Result objects `{ success, error }` (never throw) | email services (`EmailSendService`, `imapActions.ts`, `cloudModelCatalog.ts`) | email module |
| Client `ApiError` + `api()` throwing | `lib/api.ts` → stores/services catch | dominant web |
| Swallowed errors (`.catch(() => {})` / `catch {}`) | `chatStore.ts`, `db/index.ts` `saveDatabase`, `qwen3` getModels, WS emits | widespread |
| `error instanceof Error ? e.message : String(e)` | everywhere | dominant idiom |

## State management

| Approach | Where | Prevalence |
|---|---|---|
| Zustand stores, one file per domain | `stores/*Store.ts` | dominant web |
| Shared slice factories (`create*Slice`) composed into stores | `stores/shared/*` | dominant for cross-domain |
| Legacy slice aliases (`saveConfig(name, ...)` delegates) | `imageStore`/`audioStore`/`videoStore`/`model3dStore` | 4 stores |
| Server module-level singletons | `email/*Service`, `cloudProviderRegistry`, `comfyWorkflowLibrary`, `modelDownloadManager` | dominant server |
| JSON-file "DB" via `dbOperations` (generic + legacy specific methods) | `db/index.ts` | 1 (two APIs inside) |
| `useLocalStorageState` + deprecated `useStarredIds`/`useItemTags` | `components/ui/hooks.ts` | legacy, deprecated |


## Config / constants

| Approach | Where |
|---|---|
| Shared constants + `DEFAULT_*_PARAMS` in `packages/shared/src/index.ts` | dominant |
| `process.env.*` reads inline (endpoints, timeouts, dirs) | adapters, `app.ts`, `cloudKeys.ts`, services |
| `STORAGE_KEYS` registry (web localStorage) | `stores/shared/storageKeys.ts` |
| Hardcoded config dir fallback `join(homedir(), '.lofiaistudio')` repeated | `db/index.ts`, `audioOutputs.ts`, `imageOutputs.ts`, `model3dOutputs.ts`, `videoOutputs.ts`, `transformers.ts`, `storage.ts`, `code.ts` |
| Hardcoded defaults (`'gemma2:2b'`, `'qwen3-asr'`, `'default'`) | `chat.ts` summarize, `audioService.ts` |
| Duplicated seed data (JAYNE agent + prompt) | `db/index.ts` + `layout/constants.ts` (differing text) |

## Naming

| Concern | Conventions seen |
|---|---|
| Server routes | `createXxxRouter(deps)` factory (dominant) + bare `createChatRouter()` |
| Stores | `useXxxStore` + `xxxStore.ts` (consistent) |
| Services (server) | `Email*Service.ts` (PascalCase) vs `audioOutputs.ts`/`cloudKeys.ts` (lowerCamel) — mixed |
| Services (web) | `xxxService.ts` (lowerCamel) — consistent |
| Slices | `createXxxSlice` (consistent) |
| Output archivers | `persistXxxOutputs` (consistent) |
| Resolvers | `resolveXxx` / `findModel` (consistent-ish) |
| Test files | `*.test.ts` colocated + `integration/*.integration.test.ts` |

## Folder structure

| Area | Structure |
|---|---|
| Server routes | `routes/api/<resource>.ts` (one file per resource) — consistent, post-refactor |
| Server services | `services/` flat + `services/auth/`, `services/email/` (email well-nested; others flat) |
| Server adapters | `adapters/` flat + `adapters/cloud/` |
| Web components | `components/panels/<panel>/` with `hooks/` + `parts/` + `types.ts` (audio/image/video/model3d/inbox/chat follow; older panels flat) |
| Web stores | `stores/<domain>Store.ts` + `stores/shared/` |
| Web lib | `lib/` + `lib/services/` + `lib/editor/` + `lib/groupChat/` |

## Typing

| Approach | Prevalence |
|---|---|
| `strict` TS everywhere; explicit `interface`/`type` | dominant |
| `as any` / `as unknown as X` casts | heavy in `db/index.ts`, email services, `responses.ts`, slice factories, test fakes, route bodies |
| `Record<string, unknown>` for collections | `db/index.ts`, email services (collections untyped despite shared types) |
| Loose `Studio*` interop types (`any` index signatures) | `types/api.ts` |
| `eslint-disable no-explicit-any` one-offs | `managementTools.ts:343` |
| Timestamp typing: `Date` vs ISO `string` mixed | `types/chat.ts`, `types/models.ts`, store revival |

## Async style

- `async/await` + `Promise` dominant; `AbortController` for cancellation (llama.cpp, WS chat/group).
- `void promise.catch()` fire-and-forget widespread (chatStore, webhooks).
- Synchronous `readFileSync`/`writeFileSync` (blocking) throughout db + storage + outputs.

## Logging

- `console.log`/`error`/`warn` throughout; no logger abstraction. `[Component]` prefix in `llamaCpp.ts`, `groupChatOrchestrator.ts`, `transformers.ts`, but not elsewhere.

## Testing

| Approach | Where |
|---|---|
| Vitest per workspace (jsdom/node/node) | `apps/web/vite.config.ts`, `apps/server/vitest.config.ts`, `packages/shared/vitest.config.ts` |
| Supertest + isolated `LOFIAISTUDIO_CONFIG_DIR` tmpdir | `integration/*.integration.test.ts`, `app.test.ts` |
| `vi.mock('@lofiaistudio/shared')` + `loadShared: testLoadShared` | `app.test.ts`, integration tests |
| Fake adapter registry + `makeFakeTextAdapter` | `test-utils/sharedTestLoaders.ts` |
| Testing Library + `installMemoryStorage()` | web store/slice/component tests |
| Playwright smoke (separate) | `src/test/smoke/` |
| Coverage thresholds (chat only) | `apps/web/vite.config.ts` |


## Concerns not covered in the first pass (added)

The decisions for every concern — including the industry-standard vs best-in-repo
comparison with an explicit chosen option and non-prevalence justification — live in
`06-conventions.md`. Below are the gaps the first pass missed, with the industry standard
(2026) and the current in-repo reality.

| Concern | Industry standard (2026) | In-repo today |
|---|---|---|
| **Validation** | `zod` schema-first at HTTP/env/response boundaries; types derived from schemas, shared via `@lofiaistudio/shared` | none — `req.body as T` casts, unvalidated env, `any`-typed `Studio*` response shapes |
| **Config** | `zod`-validated env; `env-paths` per-platform dirs + a separate user-configurable models dir; `KeyProvider` (env → OS keychain via `@napi-rs/keyring` → `0600` file) with versioned ciphertext | inline `process.env` reads, `CLOUD_ENCRYPTION_KEY` hardcoded default, `homedir()` fallback repeated in 8 files |
| **Logging** | `pino` structured JSON + `pino-http` request logging + secret redaction | `console.log/error/warn` with sporadic `[Component]` prefix |
| **Layering** | routes → services → repositories → infra/adapters; routes never touch persistence | routes import `dbOperations` directly; `workflowRunner.ts` and `QuickDrawer.tsx` are god-modules |
| **Persistence** | Drizzle ORM (`drizzle-orm` + `drizzle-kit`) on `better-sqlite3`; typed schema + migrations; corruption is a hard error | JSON-file `dbOperations` with silent-reset-on-corruption and ad-hoc "if field missing" migrations |
| **Security hardening** | `helmet`, `express-rate-limit`, AES-256-GCM (KeyProvider), validation, secret/dependency scanning, localhost token/Host-allowlist/loopback-bind/SSRF limits | scrypt + token-hash + CORS + traversal guards are good, but XOR "encryption", no helmet/rate-limit, no per-launch token/Host-allowlist, binds all interfaces, no SSRF limits, `passwordHash` on `User` |
| **Tooling** | ESLint flat config + Prettier + blocking CI + lint-staged; `nx`/`turborepo`/`pnpm` | ESLint 8 `.eslintrc.cjs`, no Prettier, CI lint/typecheck non-blocking (`\|\| true`), no pre-commit hooks |

For each concern in this file, the industry-standard option and the senior-engineer
rationale are one-liners in `06-conventions.md` sections 1–14; the (a)/(b)/(c)/(d)
decision structure there is authoritative.
