# Keep — Practices & Modules Already Sound (Phase 3)

Things worth preserving as the benchmark for the refactor.

## Modules that are already high-quality

- **`apps/server/src/services/email/*`** — the best-structured module in the repo.
  Pure builders (`emailAuth.ts`, `imapFolders.ts`), narrow testable seams (`imapClient.ts`
  `ImapSession`, `imapWatcher.ts` `WatchableClient`), never-throw action outcomes
  (`imapActions.ts`), heavy rationale documentation. Use as the service-design benchmark.

- **`apps/server/src/services/outputMimeTypes.ts`, `comfyuiPaths.ts`, `unslothPaths.ts`**
  — single-source-of-truth modules with clear ownership and documentation.

- **`apps/server/src/adapters/wav.ts`** — dependency-free, side-effect-free, fully
  documented pure functions. Model of a small pure module.

- **`apps/server/src/groupChat/judgeDecision.ts`** — pure, unit-testable decision
  logic; re-exports shared clamp helpers instead of duplicating them.

- **`apps/server/src/adapters/llamaCpp.ts`** — the best-documented adapter; watchdogs,
  serialization, reasoning-stream handling and lazy native import are excellent.

- **`apps/server/src/services/modelDownloadManager.ts`** — well-documented resume,
  throttling, IPv4/redirect workaround, ollama-pull parsing.

- **`apps/web/src/stores/shared/*`** — the `SliceCreator`/`SliceImplementation`
  composition pattern + `storageKeys.ts` registry + `testStorage.ts`. The cleanest
  part of the web app; use as the state-management benchmark.

- **`apps/web/src/lib/groupChat/roomConfig.ts`** — pure, single-source-of-truth room
  validation/payload building.

- **`apps/web/src/lib/services/*`** — thin, consistent I/O layer (stores stay I/O-free).

## Practices to keep

- **`createXxxRouter(deps)` + `createApiRouteHelpers`** route pattern (post-refactor
  routes) — consistent deps objects, `respond`/`fail` envelope, generic `createCrudRoutes`.

- **`createCrudRoutes<T>` generic factory** (`users.ts`, `agents.ts`, `skills.ts`,
  `integrations.ts`, `webhooks.ts`, `tasks.ts`, `projects.ts`, `workflows.ts`) — the
  minimal one-line router form.

- **`ApiResponse<T>` envelope** (`packages/shared/src/types/api.ts`) + `lib/api.ts`
  `ApiError` client.

- **Provider + model co-selection invariant** (`modelStore.selectModelForProvider`).

- **Path-traversal guards** in `routes/api/code.ts` (`safeCodePath`),
  `routes/api/storage.ts` (resolve+startsWith), `comfyWorkflowLibrary.ts` (`pathForId`).

- **Security**: `toPublicUser` whitelist stripping `passwordHash`; scrypt password
  hashing with timing-safe compare; token-hash-at-rest sessions; email OAuth tokens
  kept server-side.

- **`AbortController` wiring** on WebSocket close (chat/group) and llama.cpp generation.

- **`STORAGE_KEYS` registry** with the "never rename without migration" warning.

- **In-place adapter registry refresh** (`cloudProviderRegistry.replaceAll`,
  `refreshCloudAdapterRegistry`) so key changes need no restart.

- **The panel/feature split principles** (the underlying ideas of the old
  `docs/panel-refactor-pattern.md`, independent of its now-deprecated `/parts/` folder
  naming) — domain state in stores, ephemeral UI colocated, focused hooks, pure logic
  extracted + tested.
