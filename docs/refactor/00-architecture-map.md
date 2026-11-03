# Architecture Map — LoFi AI Studio (v0.2.0)

> Read-only map of the codebase at the start of the v0.2.0 foundation pass.
> The per-file checklist lives in `01-file-notes.md`; the phased work is `07-refactor-plan.md`.
> This supersedes `docs/refactor_old/00-architecture-map.md`, which described the
> pre-SQLite JSON store.

## 1. What this is

A **local-first web dashboard** for running models across text, image, video, audio and 3D,
with an orchestration layer (agents, visual workflows, skills, jobs, projects, group chat)
and a management surface (servers, models, storage, integrations, users, license).

Everything binds to `127.0.0.1`. Outbound traffic goes only to services the user configured
(runtimes, mail, cloud providers) or asked the app to reach.

## 2. Repository shape

```
lofiaistudio/
├── apps/
│   ├── server/                # Express + ws + native inference (Node >= 22.13, ESM)
│   │   └── src/
│   │       ├── adapters/          # runtime adapters + cloud/
│   │       ├── agentTools/        # tool definitions + the multi-round tool loop
│   │       ├── db/                # SQLite schema, migrations, dbOperations facade
│   │       ├── groupChat/         # judge/jury decision logic (pure)
│   │       ├── integration/       # supertest suites (excluded from coverage)
│   │       ├── routes/api/        # one router per resource
│   │       ├── scheduler/         # cron tick + email send-later tick
│   │       ├── seed/             # the reference project + JAYNE agent
│   │       ├── services/          # auth, email, channels, runtimes, vectors, jobs, usage
│   │       ├── test-utils/        # isolated store, transport auth, log capture, fakes
│   │       ├── websocket/         # /ws streaming, chat + group chat dispatch
│   │       ├── app.ts / index.ts  # app factory / process entrypoint
│   │       └── responses.ts       # the Studio dispatch surface (modality routing)
│   ├── desktop/               # Electron shell (main + preload) wrapping server + web
│   └── web/                   # React 18 + Vite + Zustand + TanStack Query + Tailwind
│       └── src/
│           ├── components/        # panels/, layout/, ui/ primitives
│           ├── lib/               # api client, services/, queries/, editor/, groupChat/
│           ├── routes/            # routePaths / router / viewTypes
│           ├── stores/            # Zustand (client/UI state) + shared slice factories
│           └── test/              # setup, MSW handlers, axe harness
├── packages/
│   └── shared/                # types, zod schemas, pure rules (cron, roles, ranges, …)
├── scripts/                   # dev launcher, per-workspace test runner (Windows shim)
└── docs/
    ├── context/               # how each subsystem works today (22 files)
    ├── redesign/              # the design mocks the panels were built from
    └── refactor/              # this plan and its record
```

## 3. Entry points

| Concern | File |
| --- | --- |
| Web bootstrap | `apps/web/src/app.tsx` |
| Router (lazy panels, `RequireAuth`) | `apps/web/src/routes/router.tsx` |
| URL ↔ view table | `apps/web/src/routes/routePaths.ts` |
| Server bootstrap (HTTP + WS + schedulers + shutdown) | `apps/server/src/index.ts` |
| App factory (helmet, transport guard, routes) | `apps/server/src/app.ts` |
| API composition | `apps/server/src/routes/api.ts` + `registerApiRoutes.ts` |
| Shared surface | `packages/shared/src/index.ts` |
| Dev launcher | `scripts/dev.mjs` (generates the per-launch token) |
| Test runner | `scripts/test-all.mjs` / `scripts/vitest.mjs` |

## 4. Persistence

**SQLite, not JSON.** `apps/server/src/db/index.ts` opens a `DatabaseSync` from `node:sqlite`
and queries it through `drizzle-orm/node-sqlite`.

| Concern | Where |
| --- | --- |
| Schema (collections as JSON rows + keyed settings) | `db/schema.ts` |
| Hand-written migrations (code, not `.sql` assets) | `db/migrations.ts` — `0000_init`, `0001_task_schedules`, `0002_vector_index` |
| Legacy import (one-time, pre-SQLite JSON) | `services/storeMigration.ts` |
| Repository layer | `services/repositories/*` |
| File locations | `services/paths.ts` (env-paths + `LOFIAISTUDIO_DATA_DIR` overrides) |

Consequences that shape everything else:

- **Node 22.13+ is a hard floor** (`node:sqlite` is unavailable before it without
  `--experimental-sqlite`). Enforced by `engines`, `.nvmrc` and the CI matrix.
- A store that cannot be opened is a **hard error**; the file is left untouched. The old
  store silently reset to empty.
- `dbOperations` still hands back whole collections, so callers filter in memory. That is
  deliberate at this scale and documented in `db/schema.ts`.
- Two tables are relational rather than JSON: `vector_collections` / `vector_chunks`
  (`0002_vector_index`).

## 5. Transport & security

| Concern | File |
| --- | --- |
| Per-launch bearer token, Host/Origin allowlists | `services/transportSecurity.ts` |
| Loopback bind + LAN opt-in | `index.ts` (`LOFIAISTUDIO_LAN`) |
| SSRF guard for outbound skills | `services/ssrfGuard.ts` |
| Cloud key encryption (AES-256-GCM, versioned) | `services/keyProvider.ts`, `services/cloudKeys.ts` |
| Session tokens (hashed at rest), passwords (scrypt) | `services/auth/{sessions,password}.ts` |
| Write guards for accounts | `routes/api/userWriteGuards.ts` |
| Rate limits | `services/rateLimit.ts` |
| Logging (pino, redaction) | `services/logger.ts` |

## 6. How a request flows

```
route (zod-validated body)
  └─ services/*            # domain rules; never HTTP-aware
       └─ adapters/*       # one runtime protocol each, or db/repositories
            └─ usage recorder (one UsageEvent per generation)
                 └─ activity row (the human-facing log) + job events
```

Three records, none interchangeable (`docs/context/{dashboard,activity,agents}.md`):

| Record | Measures | Written by |
| --- | --- | --- |
| `usageEvents` | a generation request | `measureUsage` |
| `activity` | what happened, for humans | `addActivity` / the recorders |
| `agentRuns` / `skillRuns` | an agent or skill doing work | their recorders |

`workflowRuns` and `runtimeEvents` complete the set. All are pruned except `activity`.

## 7. Scale snapshot (measured at `641b77d`)

| Area | Non-test files | Tests |
| --- | --- | --- |
| `apps/server/src` | 176 | 157 files / 2 589 tests |
| `apps/web/src` | 719 | 186 files / 2 378 tests |
| `packages/shared/src` | 62 | 18 files |
| **total** | **957** | **367 files** |

## 8. Gates

`.github/workflows/ci.yml` runs, on push/PR to `main`:

1. `npm run format:check` (Prettier)
2. `npm run lint` (ESLint flat config, `--max-warnings 0`)
3. `npm run typecheck` (all workspaces, `tsc --noEmit`)
4. `npm run build`
5. `npm run test:coverage` (per-workspace floors; blocking)

Node matrix: **22** (the floor) and **24** (active LTS). Lint, typecheck, formatting and
coverage are all blocking — the pre-0.1 workflow masked them with `|| true`.

## 9. Documentation set

`docs/context/*.md` is the authoritative description of each subsystem **as it behaves
today**, including a `Not implemented (deliberate)` section per domain. `docs/redesign/*.html`
holds the mocks the panels were built against. `docs/refactor_old/` is the completed v0.1
refactor record and is historical; `docs/refactor/` is this pass.

