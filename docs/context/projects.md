# Projects

How a project is stored, what a node may claim, and how one project scope narrows every panel. The Projects
page is the operational hub: it holds the graph, the scope picker lives in every other panel's header, and the
rules below are what keep the two honest.

Sprint record: `docs/refactor/15-projects-sprint.md` (phases 0–7, decisions D1–D9, issues P-1…P-4).

## Where it lives

| Concern | File |
| --- | --- |
| Panel (gallery) root | `apps/web/src/components/panels/projects/ProjectsPanel.tsx` |
| Editor route root (`/projects/:projectId`) | `.../projects/ProjectEditorPage.tsx` |
| Canvas stage (ReactFlow, picker, hotkeys) | `.../projects/parts/editor/ProjectCanvas.tsx` |
| Run bar (checkout, coverage, Run stack) | `.../projects/parts/editor/ProjectRunBar.tsx` |
| Inspector (name, type, env, live status, process) | `.../projects/parts/editor/ProjectInspectorPanel.tsx` |
| Node process panel (Start/Restart/Stop, log tail) | `.../projects/parts/editor/NodeLivePanel.tsx` |
| Node card + state chip | `.../projects/projectNodeCard.tsx` |
| Node → service rules (pure) | `.../projects/projectServiceActions.ts` |
| Graph helpers (flow ↔ project node, environments) | `.../projects/projectGraphHelpers.ts` |
| Node catalogue (icon, colour, label, environments) | `.../projects/projectCatalog.ts` |
| Shared types | `packages/shared/src/types/projects.ts` |
| Shared scope rules (`resolveProjectId`, `isVisibleInScope`, built-in ids) | `packages/shared/src/projects.ts` |
| CRUD + summary + status + git + stack run | `apps/server/src/routes/api/projects.ts` |
| Built-in project guarantee | `apps/server/src/services/projects/builtInProjects.ts` |
| Canvas measurement | `apps/server/src/services/projects/projectStatus.ts` |
| Server-side scope filter (observability) | `apps/server/src/services/projects/scopeFilter.ts` |
| Scope store (persisted, Studio-wide) | `apps/web/src/stores/projectScopeStore.ts` |
| Scope hook (joins scope + project list) | `.../components/panels/shared/useProjectScope.ts` |
| The one picker | `.../components/panels/shared/ProjectScopeSelect.tsx` |
| Route | `/projects` and `/projects/:projectId` (`routes/routePaths.ts`), nav group **Workspace** |

## The scope, and why it is not per-panel

One value — `projectScopeStore.scopeId`, `''` meaning **All projects** — read by every panel's picker and by
every create path that stamps a `projectId`. Choosing `LoFi AI Studio` on the Dashboard and then opening Agents
must show the same project's agents; a second, independent filter per panel is the failure this replaced.

Three rules:

1. **Persisted, and re-validated on read.** A scope naming a deleted project resolves to All projects
   (`useProjectScope().effectiveScopeId`) rather than rendering an empty panel whose cause is invisible.
2. **Unattributed rows are `Internal`, never invisible-by-accident.** `isVisibleInScope` resolves a row with no
   `projectId` (or a legacy free-text `project` name) to `Internal`, so pre-scoping data is still reachable
   under All projects and clearly labelled.
3. **`global` always shows.** A row may set `scope: 'global'` to appear under every project.

`ALL_PROJECTS` is `''`; `projectIdForCreate()` is the id a **new** record should carry (the scope, or
`Internal` under All projects). Every creator calls it: skills, workflows, jobs, chat sessions, calendar events,
mailboxes, social accounts, generated media, agent and skill runs.

## The project's colour

`Project.color` is an optional accent chosen in the **New project** modal (the gallery no longer
routes creation through the shared drawer) and drawn as the card's **3 px top border**. A project
without one falls back to the first palette colour, so older rows keep the same look. It is a
display field: nothing about a project's behaviour depends on it.

## What a node may claim

A project graph is largely a **plan**, so the default answer for a node is `declared` — the state the canvas was
drawn in. `GET /api/projects/:id/status` returns one row per node:

| Field | Meaning |
| --- | --- |
| `state` | `ok` · `attention` · `declared` |
| `measured` | `false` when nothing on this machine measures this node type at all — distinct from a quiet source |
| `detail` | one sentence derived from the measurement, never a restatement of the label |

What is actually measured, and from where:

| Node | Source |
| --- | --- |
| `repo` | `git` against the repository root: branch, dirty, changed files, ahead/behind (`gitStatus`) |
| `agent.ref` | the `agents` record and its recorded runs in `agentRuns` |
| `workflow.ref` | the `workflows` record |
| `vector.store` | the vector index's collection count |
| `secrets` | **key names only** — the route never reads a value |
| everything else | `declared`, always |

`GET /api/projects/:id/git` answers the same checkout facts on their own, and is **read-only by
construction**: there is no `pull`, `fetch` or checkout endpoint, because Studio is not the tool that owns the
repository.

## Running a stack

`POST /api/projects/:id/stack/run { environment }` starts the supervised services a node **declares**:

- a node joins the run only when `config.service` names an id `serviceById` recognises — never inferred from a
  port, a label or a health-check URL;
- a stack with nothing startable is a **400 with the reason**, never an empty success;
- the response names what started and what was skipped, per node.

The inspector's *Process* row is the same rule per node: no `config.service` means no buttons and a sentence
saying so; with `LOFIAISTUDIO_SUPERVISOR` off the buttons are hidden and the flag is named (the endpoints
exist — the flag is what makes them answer 503); Start appears only when stopped, Restart/Stop only when
running. The log tail is a **cursor poll** of `GET /api/runtimes/:service/logs`, not a stream.

Deliberately absent, and stated rather than drawn: `.env` injection into a launched process, container or
deployment execution, sub-process listings, live per-service CPU, an embedded terminal, and `git pull`.

## The scope's coverage caption

A scoped figure is a claim about a **subset**, and `ScopeCoverage` states the fraction: *"Showing 8 of 20 in AI
Clips. 12 of 20 predate project attribution and count as Internal — All projects includes them."* It is used by
the Dashboard (from the `scope` block in `/api/dashboard/metrics`) and by Activity (computed from the loaded
window). It renders nothing when the window is empty, because a caption over nothing is noise.

Dashboard figures are **server aggregates**, so their scope travels as `?project=<id>`; filtering a total in the
browser would be a different, wrong number. The runtimes are the exception and stay studio-wide: a process
belongs to the machine, not to a project.

## Rules worth not breaking

- **Updates never write `projectId`.** `PUT` merges, so an edit cannot silently re-scope a row; the two
  hand-written update paths pin it explicitly (`PUT /api/inbox/accounts/:id`) or ignore the field
  (`updateAccount` for social).
- **No control that cannot act.** A stack with nothing startable refuses with its reason; a node with no
  service offers no buttons; Start/Restart/Stop are gated on the supervisor's flag *and* the process state.
- **A figure without a source is not drawn.** `declared` is drawn as a hollow ring; a measured node is filled.
- **One project control per panel.** Activity's old conditional *Project* facet was removed in favour of the
  one scope control.
- **`packages/shared` is consumed from `dist/`** — `npm run build -w @lofiaistudio/shared` before server
  typecheck or tests.

## Tests

| Suite | Covers |
| --- | --- |
| `packages/shared/src/projects.test.ts` | the resolver, the scope rules, `projectAttributionProblem`, built-in rows |
| `apps/server/src/routes/api/projects.test.ts` | CRUD via `createCrudRoutes`, the summary, per-node status, both 404s, git, the stack run and its refusals |
| `apps/server/src/services/projects/*.test.ts` | the built-in guarantee, the scope filter and its coverage counts |
| `apps/web/src/stores/projectScopeStore.test.ts` | persistence, the legacy key migration, `projectIdForCreate` |
| `.../panels/shared/ProjectScopeSelect.test.tsx` | the picker: options, selection, hidden with no projects |
| `.../panels/shared/ScopeCoverage.test.tsx` | the caption's three cases |
| `.../panels/projects/**/*.test.ts*` | the gallery, the editor page, the run bar, the inspector, the node process panel, the node → service rules |
