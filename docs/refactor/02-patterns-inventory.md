# Patterns Inventory — v0.2.0 starting point

What the codebase actually does today, per concern, with where it lives. Derived from the
file review in `01-file-notes.md`. The *decisions* (what to standardise on) are in
`06-conventions.md`; this file is descriptive.

## Data fetching / I/O

| Pattern | Where | Prevalence |
| --- | --- | --- |
| `api<T>()` + `ApiError` (web HTTP client) | `apps/web/src/lib/api.ts` → every `lib/services/*`, query hook and store action | dominant on web |
| TanStack Query hooks (`lib/queries/*`) for server state | 14 modules (`collections`, `models`, `runtimes`, `inbox`, `channels`, `users`, `storage`, `vectors`, `settings`, `security`, `license`, `agentRuns`, `skillRuns`, `skillVersions`) | dominant |
| Zustand for client/UI state, composed from slice factories | `apps/web/src/stores/*` + `stores/shared/*` | dominant |
| WebSocket via `openStudioSocket()` | `lib/services/ws.ts` → `chatService`, `groupChatService`, `downloadEvents` | 3 consumers, one helper |
| `BaseRuntimeAdapter.fetchJson` / `streamResponse` | `adapters/base.ts` | helper exists; adapters use it consistently |
| Shared SSE/NDJSON parser | `adapters/sse.ts` (`consumeJsonLines` / `consumeSse`) | one implementation, 6 consumers |
| `runStudioResponse()` dispatch | `responses.ts` ← text/image/audio/video/3d/responses routes | one canonical path |
| Direct adapter resolution (`modelResolver.ts`) | audio/video/workflow runner | 3 callers, one module |
| Self-origin URL | `services/selfOrigin.ts` | one implementation |
| `node:https` client with IPv4 + redirect handling | `services/modelDownloadManager.ts` | 1 (justified) |

## Errors

| Pattern | Where |
| --- | --- |
| `respond()` / `fail()` from `createApiRouteHelpers` | every router (`routes/api/context.ts`) |
| zod body schemas → 400 with the first issue | `packages/shared/src/schemas/*`, used by `createCrudRoutes` and the generation routes |
| Never-throw result objects (`{ success, error }`) | email services, `imapActions`, cloud model catalog |
| Typed `AppError`-style `ApiError` on the client | `lib/api.ts` |
| `measureUsage` records the failure **and** re-throws | `services/usage/usageRecorder.ts` |
| Empty `catch {}` | 3 sites (see `04-issues.md` I-6) — the only remaining ones |

## State

- Web: Zustand stores composed from `stores/shared/*` factories; query cache owns server data;
  panel-local ephemeral state is `useState` inside the component that owns it.
- Server: module-level singletons for the store (`dbOperations`), the adapter registry, the
  cloud registry, the workflow library, the download manager, the channel relays and the
  runtime supervisor.
- URL is the source of truth for navigation (`routes/routePaths.ts`), and for panel tabs where
  a deep link matters (`/users?tab=roles`).

## Config & directories

| Pattern | Where |
| --- | --- |
| `config.ts` (zod-validated env, read once) | `apps/server/src/config.ts` |
| `services/paths.ts` (env-paths, data/models/outputs/uploads) | single source of truth; `outputsDir()` is used by the mount **and** the archiver |
| `services/runtimes/endpoints.ts` (env → stored → default) | the rule that makes Settings actually change behaviour |
| `STORAGE_KEYS` registry | `apps/web/src/stores/shared/storageKeys.ts` |
| Shared defaults (`DEFAULT_*_PARAMS`, `DEFAULT_RUNTIME_ENDPOINTS`) | `packages/shared/src` |

## Naming

| Kind | Convention |
| --- | --- |
| React components | `PascalCase.tsx`; one component per file in `parts/**` |
| Hooks | `useThing.ts` in a `hooks/` folder |
| Pure logic | `<domain>Helpers.ts` / `<domain>Catalog.ts` next to a `.test.ts` |
| Stores | `useXxxStore` in `stores/xxxStore.ts` |
| Services (server) | lowerCamel `xxxService.ts` / `xxxRecorder.ts`; the `Email*Service.ts` PascalCase leftovers are gone |
| Routes | `routes/api/<resource>.ts`, one `createXxxRouter(deps)` each |
| Tests | `*.test.ts(x)` colocated; `integration/*.integration.test.ts` for supertest flows |

## Typing

- `strict` + `noImplicitOverride` + `noUncheckedIndexedAccess` + `exactOptionalPropertyTypes`.
- `Patch<T>` / `defined()` in `packages/shared/src/defined.ts` carry the merge-patch ergonomics
  the strict flags require.
- Wire data is zod-derived at the boundary (`schemas/entities.ts`, `schemas/generation.ts`).
- `as any` in production is **zero** (Phase 1 removed the last five; `GraphEditor`, which held two
  more, was dead code and was deleted).

## Testing

| Kind | Style |
| --- | --- |
| Pure logic | plain vitest, no DOM |
| Panel / part | Testing Library + MSW (`apps/web/src/test/msw.ts`) |
| Store | `installMemoryStorage()` + `setState` reset |
| Server route | supertest against a router on an isolated config dir |
| Server service with a seam | the module's own injectable seam (client, transport, clock) |
| Adapter over HTTP | `vi.stubGlobal('fetch', …)` + a real `ReadableStream` body |

Every suite that renders a component runs an axe assertion (`test/axe.ts`, scoped to
`document.body` for portalled content).

## Async

`async/await` + `AbortSignal` end to end: the socket close aborts a chat, Stop aborts an agent
run (the signal reaches `fetch` in the Ollama adapter), the supervisor kills a process tree on
shutdown, and every background timer is `unref()`ed so tests and CLI runs exit.
