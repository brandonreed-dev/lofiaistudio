# Architecture Map — LoFi AI Studio

> Read-only audit. This file maps the project before any file-by-file review.
> The per-file checklist is maintained in `01-file-notes.md` (Phase 2) so it can
> be updated as files are reviewed.
>
> **Target direction (revised):** persistence moves from the JSON file to **SQLite via
> Drizzle** (corruption is a hard error, never a silent reset); data lives in **`env-paths`**
> dirs with a separate user-configurable models dir; cloud keys use a **`KeyProvider`**
> (env → OS keychain via `@napi-rs/keyring` → `0600` file) with versioned ciphertext;
> localhost security is **non-optional** (per-launch bearer token, Host/Origin allowlists,
> `127.0.0.1` bind, SSRF limits). SSR is **dropped** (no `/pages/` rename) in favor of a
> future **Electron wrapper**. The in-repo `.md` docs are historical (not authoritative).

## 1. What this is

LoFi AI Studio is a **local-first web dashboard** for running AI models across
text, image, video, audio, and 3D. It layers an orchestration surface (agents,
visual workflows, skills, scheduled tasks, group chat) on top of local runtimes
(Ollama, ComfyUI, llama.cpp, transformers.js, Unsloth, Qwen3 audio, A1111) and
optional cloud providers (OpenAI, Anthropic, DeepSeek, OpenRouter, etc.).

## 2. Repo layout (npm workspaces monorepo)

```
lofiaistudio/
├── apps/
│   ├── server/            # Express + ws + native inference backend (Node >= 20, ESM)
│   │   └── src/
│   │       ├── adapters/          # runtime + cloud adapters (BaseRuntimeAdapter)
│   │       ├── agentTools/        # agent tool implementations + runner
│   │       ├── groupChat/         # judge/jury decision logic
│   │       ├── integration/       # supertest integration tests
│   │       ├── routes/api/        # Express routers (one file per resource)
│   │       ├── scheduler/         # task cron + email send-later scheduler
│   │       ├── seed/              # seed project data
│   │       ├── services/          # auth, email, cloud, output/dirs, downloads
│   │       ├── test-utils/        # shared test loaders
│   │       ├── websocket/         # /ws streaming + group chat
│   │       ├── agentChatTools.ts  # (single file at src root — see notes)
│   │       ├── app.ts / index.ts  # app factory / server bootstrap
│   │       ├── costEstimates.ts, httpSkillExecutor.ts, groupChatOrchestrator.ts
│   │       ├── responses.ts       # response helpers
│   │       └── db/index.ts        # JSON-file-backed "database"
│   └── web/               # React 18 + Vite + Zustand + Tailwind SPA
│       └── src/
│           ├── components/        # chat, layout, panels/*, shared, ui

## 3. Entry points

| Concern | File | Notes |
|---|---|---|
| Web bootstrap | `apps/web/src/app.tsx` | `ReactDOM.createRoot` → `RouterProvider` |
| Web router | `apps/web/src/routes/router.tsx` | pathless `Layout` route + lazy pages; `RequireAuth` gate |
| Route table | `apps/web/src/routes/routePaths.ts` | `APP_ROUTES` single source of truth for URL ↔ view |
| Server bootstrap | `apps/server/src/index.ts` | HTTP + WS + schedulers + graceful shutdown |
| Server app factory | `apps/server/src/app.ts` | `createApp()` builds Express, wires registry + routes |
| API composition | `apps/server/src/routes/api.ts` | `createApiRouter(adapterRegistry)` |
| Route registration | `apps/server/src/routes/api/registerApiRoutes.ts` | mounts `createXxxRouter()` factories |
| Shared package | `packages/shared/src/index.ts` | re-exports types + converters + constants |
| Dev launcher | `scripts/dev.mjs` | spawns server + web (not `concurrently`) |
| Test launcher | `scripts/test-all.mjs` / `scripts/vitest.mjs` | per-workspace vitest, Windows drive-letter shim |

## 4. Tech stack & dependencies

- **Runtime**: Node >= 20, TypeScript 5.3, ESM (`"type": "module"` everywhere).
- **Server**: `express` 4, `ws` 8, `cors`, `multer`, `uuid`, `nodemailer` 9,
  `imapflow` 2, `mailparser` 3, `node-llama-cpp` 3, `@huggingface/transformers` 4.
- **Web**: React 18, `react-router-dom` 7, `zustand` 4, Tailwind 3 + `tailwind-merge`
  + `clsx` + `class-variance-authority`, Radix UI primitives (dialog, select,
  slider, switch, tabs, tooltip, dropdown), CodeMirror 6, `shiki` 4, `recharts` 3,
  `@xyflow/react` 12 (graph editors), `lucide-react`, `@google/model-viewer`.
- **Shared**: pure TS, no runtime deps.
- **Testing**: `vitest` 4 (per-workspace configs: web=jsdom, server=node,
  shared=node), `@testing-library/react`/`jest-dom`, `supertest` (server
  integration), `playwright-core` (web smoke). Root `vitest.config.ts` is an
  aggregator `projects` list only.
- **Lint**: ESLint 8 (`@typescript-eslint/recommended` + `react-hooks`). No
  Prettier config found.

## 5. TypeScript / build config

| File | Key options |
|---|---|
| root `tsconfig.json` | `strict`, `NodeNext`, project `references` to the 3 workspaces; `paths` maps `@lofiaistudio/shared` → `packages/shared/src` |
| `apps/server/tsconfig.json` | `NodeNext`, `rootDir ./src`, `outDir ./dist` |
| `apps/web/tsconfig.json` | `bundler` resolution, `jsx: react-jsx`, `noEmit`, `@/*` alias |
| `packages/shared/tsconfig.json` | `NodeNext`, emits `dist/` + `.d.ts` |
| `apps/web/vite.config.ts` | React plugin, `@` + shared aliases, jsdom tests, coverage thresholds for chat only, dev proxy `/api`→3001, `/ws`→3001 |

Note the mixed module-resolution schemes: server/shared use `NodeNext` (so all
relative imports carry explicit `.js` extensions), web uses `bundler` (no
extensions).

## 6. Data & persistence

- Server "database" is **JSON files** under a config dir (default
  `~/.lofiaistudio`), accessed through `apps/server/src/db/index.ts`
  (`dbOperations`, `initializeDatabase`, `CONFIG_DIR`).
- Generated media lives under `~/.lofiaistudio/outputs`, plus static mounts for
  ComfyUI and Unsloth outputs (`/files/*`).
- Web persists UI prefs to `localStorage` with keys registered in
  `apps/web/src/stores/shared/storageKeys.ts` (namespaced `localai-<domain>-<key>`).
- Cloud provider API keys are encrypted at rest (`services/cloudKeys.ts`).
- Auth sessions (`services/auth/sessions.ts`) + passwords (`services/auth/password.ts`).

## 7. Conventions already documented in-repo

- **Store conventions**: `apps/web/src/stores/README.md` — zustand store naming,
  slice composition from `stores/shared/`, no inline `fetch` (use
  `lib/services/*Service.ts`), registered storage keys.
- **Panel refactor pattern**: `docs/panel-refactor-pattern.md` — domain state in
  stores, ephemeral UI state colocated, focused `hooks/` + `parts/`, pure logic
  unit-tested. Already applied to audio/text/image/video/model3d/inbox.
- **Routing**: `docs` + code comments — URL is source of truth; `View` type in
  `routes/viewTypes.ts`.
- **Email auth policy**: `docs/email-auth.md` — single source of truth in
  `packages/shared/src/emailProviders.ts`.

## 8. Scale snapshot

| Area | Total files |
|---|---|
| `apps/server/src` | ~146 (mix src + test) |
| `apps/web/src` | ~305 (mix src + test) |
| `packages/shared/src` | 32 |
| `scripts/` | 9 |

(Exact per-file checklist follows in `01-file-notes.md`.)

## 9. CI

`.github/workflows/ci.yml` runs on push/PR to `main`: install → lint (`|| true`,
so lint failures don't block) → typecheck (`|| true`) → build → test. Lint and
typecheck are currently **non-blocking**.

│           ├── lib/               # api client, services/*, editor/*, groupChat/*
│           ├── routes/            # routePaths, router, viewTypes
│           ├── stores/            # zustand stores + shared slice factories
│           └── test/              # setup + smoke (playwright)
├── packages/
│   └── shared/            # @lofiaistudio/shared: types + converters + constants
│       └── src/types/             # one file per domain
├── scripts/               # dev/test/vitest/setup (Windows path shims)
├── docs/                  # design notes (email-auth, panel-refactor-pattern)
└── screenshots/           # README images
```

There is a **second git worktree** at `.kilo/worktrees/popular-cobra`
(detached HEAD, commit `81a85f3`). It is a full duplicate checkout maintained by
an external tool ("kilo") and is **out of scope** for this audit — the main tree
at repo root (`46e7684`, branch `main`) is authoritative.
