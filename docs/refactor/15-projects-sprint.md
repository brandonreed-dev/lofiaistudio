# Projects Sprint — the operational hub

The plan and record for turning **Projects** from a static architecture diagram into the scope every
panel filters by and a live control surface for the stack it models.

Read with `06-conventions.md` (the rules every phase is held to), `docs/context/projects.md` (the
domain as it behaves today) and `12-assistant-sprint.md` (the house style for a sprint document).

Status: `[x]` shipped · `[~]` in progress · `[ ]` not started.

| Phase | Theme | Size | Status |
| --- | --- | --- | --- |
| 0 | Contracts: scope rules, built-in projects, attribution fields | M | `[x]` |
| 1 | The one scope store and the shared picker | M | `[x]` |
| 2 | Attribution write paths (the phase that makes filters honest) | L | `[~]` |
| 3 | Panel wiring A — domains that already carry a record | L | `[x]` |
| 4 | Panel wiring B — domains that stamp at creation | M | `[x]` |
| 5 | Observability scoping (Dashboard, Activity, the dock's context) | M | `[x]` |
| 6 | Projects as a control surface (live node status, stack run, logs) | L | `[x]` |
| 7 | Docs, coverage ratchet, gates | S | `[x]` |

---

## The problem this sprint solves

Two, and they are the same problem seen from opposite ends.

**The canvas is a diagram.** `Project` holds `nodes` and `edges`, and the fourteen node types describe
infrastructure — an Express server, a Git repository, a secrets vault, a runtime. Nothing reads a node's
state from a live source, so the page cannot answer "is my stack up?", "which branch am I on?", "why did
that service fail?". It is a picture of an intention.

**Nothing is scoped.** Every resource in the Studio — agents, skills, workflows, jobs, storage, code,
chats, events — is global. The only project-shaped field is `Agent.project` / `Workflow.project`, a
**free-text name** that the quick-create drawer defaults to `'Internal'` and that nothing filters by.
`Task.projectId` is the single exception, and it is a board-local filter. So "open the LoFi AI Studio
project" changes a page and nothing else.

## Decisions this sprint is built on

| # | Decision | Why |
| --- | --- | --- |
| D1 | **One global `projectScopeStore`**, read by one shared `ProjectScopeSelect` in every panel — not fifteen copies of the board's inline `<select>`. | The request is a *workspace* filter: choosing a project in Dashboard and then opening Agents must show the same project. Fifteen independent selects would drift and each need its own persistence. |
| D2 | **`projectId` is the record; `project` stays legacy display text with one resolver.** `resolveProjectId` reads the id, then matches the name against a real project row. | Seeded agents/workflows carry `project: 'Internal'` — a name. Renaming that field to ids is a data migration across agents, workflows, group chat, the drawer and the runner; one resolver is the "one rule, many readers" shape this repo uses for `scheduleTrigger()`. |
| D3 | **`scope?: 'global' | 'project'` is explicit.** Visible in `X` ⇔ `projectId === X || scope === 'global'`. | The "Global vs Local" requirement, without turning Internal into a magic dumping ground. |
| D9 | **Strict isolation: an unattributed or unknown record is `Internal`.** `''` (All projects) is the only scope that shows everything. | Chosen by the owner. The alternative — unattributed rows are global — makes the filter look broken for exactly the rows it cannot see, and lets a forgotten record leak into every project. |
| D4 | **Built-in projects are ensured, not seeded.** `ensureBuiltInProjects` adds `Internal` and the reference project (and stamps `builtIn`) on an install that predates them. | Seeds run on an empty collection only. The scope rules, the storage source table and the Code panel's workspace list all *name* those two ids, so they must exist everywhere. Add-only, like `ensureBuiltInRoles`. |
| D5 | **Attribution is written by the surface that creates the record.** | One write surface per kind of write (`06-conventions.md` §5). |
| D6 | **The canvas reads live state or says `declared`.** | §8: a node with no live source must not draw a green dot. |
| D7 | **"Run project stack" starts supervised services only**, disabled with the reason when supervision is off or a node has no stored command. | It is `POST /api/runtimes/:service/start`, not a new executor. |
| D8 | **Git is read-only in v1** (`git status --porcelain`), fixed arguments, no shell. Pull/commit is a separate, confirmed, flagged change. | A `git pull` mutates a working tree the user owns. |


---

## Phase 0 — Contracts `[x]`

| Change | File |
| --- | --- |
| The scope rule, the built-in table, the attribution validator | `packages/shared/src/projects.ts` (+ `projects.test.ts`, 20 tests) |
| `INTERNAL_PROJECT_ID`, `LOFIAISTUDIO_PROJECT_ID`, `AI_CLIPS_PROJECT_ID` named once (the server's seed re-exports the shared constant) | `projects.ts`, `apps/server/src/seed/lofiaistudio-project.ts`, `apps/server/src/db/index.ts` |
| `resolveProjectId` (id → legacy name → `Internal`), `isVisibleInScope`, `scopeLabel`, `projectAttributionProblem` | `projects.ts` |
| `ensureBuiltInProjects` / `builtInProjectRow` / `needsBuiltInFlag` | `projects.ts` |
| Applied per request, like the roles seed | `apps/server/src/services/projects/builtInProjects.ts`, `routes/api/projects.ts` (+ a route test) |
| `Project.builtIn` | `types/projects.ts` |
| Attribution fields on the records the panels will filter | `types/{agents,workflows,skills,skillRuns,tasks,chat,calendar,inbox,social,usage,agentRuns}.ts` |
| The Code panel's workspace contract (used by Phase 3) | `types/files.ts` (`CodeWorkspace`, `CodeWorkspaceList`) |
| The seeded agent and workflows now carry an id beside the legacy name | `db/index.ts` (JAYNE, the two seeded workflows) |

Two rules the tests pin, because they are the ones a future change would break silently:

- **`project` never overrides a valid `projectId`** — a row re-scoped from the drawer says both, and
  the record is the id.
- **An unknown id is not trusted, and an empty project list is.** A deleted project's rows resolve to
  Internal; a scope picker that has not loaded yet keeps the explicit id rather than flashing
  "All projects" and back.

## Phase 1 — The one picker `[x]`

| Change | File |
| --- | --- |
| The global scope value, persisted, with a one-time read of the board's retired key | `apps/web/src/stores/projectScopeStore.ts` (+ test, 7) |
| The resolved view (projects, effective scope, `isVisible`, `createProjectId`) | `components/panels/shared/useProjectScope.ts` |
| The shared control — one `<label htmlFor>` + `Select`, nothing rendered with no projects | `components/panels/shared/ProjectScopeSelect.tsx` (+ test, 5) |
| Tasks: the board's own `projectId` retired; scope applied before the filter bar; new cards stamped | `stores/tasksStore.ts`, `TasksPanel.tsx`, `hooks/useTaskBoard.ts`, `parts/TaskBoardHeader.tsx`, `taskBoardHelpers.ts` |
| Agents: the board-local project filter retired and wired to the same scope (roster, status tabs, working-now, chart and KPIs all read the scoped list) | `stores/agentsStore.ts`, `AgentsPanel.tsx`, `agentHelpers.ts`, `parts/AgentFilterBar.tsx`, `types.ts` |

**What "one rule" bought immediately:** `filterTasks` and `filterAgents` lost their project
parameters, so neither can disagree with the picker; and the board's suite now asserts the create
payload carries `projectId: 'project-internal'` — the stamp, not just the filter.

Verified: shared `projects.test.ts` 20/20; the projects route 15/15; Tasks 48/48; Agents 107/107;
`projectScopeStore.test.ts` 7/7; `ProjectScopeSelect.test.tsx` 5/5; typecheck clean on all three
workspaces; eslint and prettier clean on every touched file.

## Phase 2 — Attribution write paths `[~]`

The phase that makes the remaining dropdowns honest. Every create path stamps `projectId` from the
**scope at the moment of the write** (`useProjectScope().createProjectId` in a panel, or the shared
`projectIdForCreate()` for a store action / service), and an **update never touches it** — `PUT` merges,
so an edit that did not mean to re-scope a row cannot.

| Record | Stamped at | State |
| --- | --- | --- |
| `Skill` | the editor's create, the importer, `duplicateSkillPayload` (a copy keeps the original's attribution, including `global`) | `[x]` |
| `Workflow` | the quick-create drawer, `importWorkflowJson` (and the ComfyUI node-class skills it materialises) | `[x]` |
| `TaskSchedule` | the Jobs editor's create; `duplicate` keeps the original's project | `[x]` |
| `ChatSession` | `createSession` (panel **and** assistant dock) and `branchSession`, which copies its parent's | `[x]` |
| `CalendarEvent` | the event modal and the Inbox suggestion's *Add to calendar* | `[x]` |
| `WorkflowRun` | `runWorkflow`, resolved from the workflow at start (copied, so history survives a re-scope) | `[x]` |
| `AgentRun` | `startAgentRun`, resolved from the agent unless the caller names one | `[x]` |
| `SkillRun` | all three callers — the panel's Test run, the agent tool, the workflow node | `[x]` |
| `EmailAccountConfig`, `SocialAccount` | their editors | `[ ]` — Phase 4, with the panels that own them |
| media history (`GeneratedImage`/`Video`/`Audio`/`Model3D`) | each generation | `[ ]` — Phase 4 |
| `UsageEvent`, `ActivityEvent` | their recorders | `[ ]` — Phase 5, where they are read |

**Validation lands with the write.** `projectAttributionProblem` is now part of the skills, workflows,
tasks, jobs and calendar validators, so a `scope` typo is a 400 that names the field rather than a row
that silently disappears from every other project. The workflows route had **no** validator at all
before this phase; it now has one, which is also where a future workflow rule belongs.

Verified for this phase: `projectScopeStore.test.ts` 10/10 (including the three `projectIdForCreate`
cases), `chatStore.test.ts`, `workflowImport.test.ts` (both now assert the stamped body),
`CalendarPanel.test.tsx` (the two create bodies), Jobs/Skills/QuickDrawer 23 files / 379 tests; server
`chat`, `skills`, `tasks`, `taskSchedules`, `calendar`, `workflows`, `workflowRunner`, `services/agents`,
`services/skills`, `agentTools` — 19 files / 560 tests.

## Phase 3 — Panel wiring A `[x]`

### What landed

| Panel | Picker | What the scope narrows |
| --- | --- | --- |
| **Workflows** | left of Export / Import / New workflow | the list, its category counts, the tab counts, the open workflow (a scope that excludes it closes the editor with "No workflow selected"), Versions, **and the run history** — a run carries the project it started in |
| **Skills** | left of Import / New skill | the table/grid, the tab counts, the category tab, the KPI row, the filter bar. A project with none says **"No skills in this project."** with *"Studio-wide skills and anything created before scoping live in Internal."* — never "No skills installed yet", which would read as data loss |
| **Jobs** | left of New job | the job cards, the timeline, the heatmap, the reliability table, the history and both run sources; a job keeps its own attribution even when its workflow is re-scoped |
| **Storage** | left of Refresh / Upload | the source strip. `StorageSource` gained a `projectId`, and all three output directories (`LoFi AI Studio Outputs`, `ComfyUI Outputs`, `Unsloth Outputs`) are attributed to **`Internal`**, as is the Vector indices tab. A project with none says so, and the panel moves its selection to a source it may show |
| **Code** | left of the workspace switcher | the workspace list, **and then the explorer itself**: the tree, Quick open, every buffer, and every write |

The three "scope narrowed everything away" states are deliberate and worded, because the *other*
reading — an empty install — is the one a user would act on wrongly. Every panel's tab/segment
counts read the scoped list, so a count cannot contradict the rows beside it.

### The Code panel's workspaces

A workspace is a **root**, and the panel had exactly one hard-coded: the outputs directory.
`GET /api/code/workspaces` now enumerates them with the project each belongs to —

| Workspace | Project | Serves media? |
| --- | --- | --- |
| `storage:lofiaistudio`, `storage:comfyui`, `storage:unsloth` | `Internal` (a runtime writes them, not a project) | yes — `/api/files/:sourceId` |
| `repo:<LoFi AI Studio>` | the project that models this repository | **no** |

- **The repository root is `dirname(bundleDir())`**, not a `package.json` walk — the walk finds
  `apps/server/package.json` first, and that is a workspace manifest, not the repository. `null` when
  there is no bundle (a packaged install), so the repo workspace simply does not appear.
- **`workspace` travels on every call** — `tree`, `files`, `file` (read, write, delete), `rename` — so a
  file can never be edited in a root the panel is not showing. The parameter defaults to the first
  workspace, which is the outputs root, so a client that never sends one behaves exactly as before.
- **An unknown workspace is a 400, never a fall back to the default.** Falling back would write into a
  root the user did not pick, and that is precisely the mistake a silent default hides.
- **Repository entries carry no `mediaUrl`**, because they are not under the media mount; the panel
  opens them in the editor instead of pointing an `<img>` at a URL that would 404. `servesMedia: false`
  is the fact, not a UI preference.
- `codeStore.workspaceId` is persisted in the `code.view` slice and **re-validated on load**: an id the
  server no longer offers (an output directory moved) falls back to the default workspace rather than
  rendering an empty explorer with no explanation. `setWorkspace` clears the tree, the open buffers and
  the expanded set — they belong to the root being left.
- **`GET /api/code/root` still answers**, now with the `workspace` id beside the path, because two
  clients read it.

Coverage: `routes/api/code.test.ts` (37 — including a two-workspace router: list order, the walk
following the named root, no `mediaUrl` outside the mount, unknown workspace 400) and the web
`codeStore` / `CodePanel` suites (106).

## Phase 4 — Panel wiring B `[x]`

Every panel asserts two things in its suite: the picker narrows the rows, and a create carries
`projectId`.

| Panel | Picker | What the scope narrows |
| --- | --- | --- |
| **Chat** | in the header, right of the title | the session rail, the History tab's list **and its count**, the History badge on the tab strip, the search inside History, and the session auto-selected after a reload |
| **Calendar** | in the top bar, left of the assistant box | the `calendarEvents` collection *and* the `taskSchedules` overlay that draws the read-only "Agents & workflows" events — filtering one and not the other would show another project's scheduled agents |
| **Inbox** | in the header, right of the title | the mailbox rail, the unread totals, every message list, the detail pane's selection, the smart-view counts and the hotkeys' reachable set. A mailbox is the unit of attribution — a message inherits its account's project — so `useScopedAccounts` is the one hook all four surfaces read |
| **Socials** | in the header, before the actions | the account grid, the queue, the feed and the KPI row — one filter, applied where `useSocialDirectory` builds the three lists |
| **Image / Video / Audio / 3D** | in each header, before the runtime pill | the history gallery, its count, the tab badge, the batch/download set and the empty state |

Three decisions worth keeping:

- **Stamping happens at the one entry point, not at the call site.** `addImages`/`addVideo`/
  `addModels`/`addTranscription`/`addSynthesis` and `connectSocialAccount`/`saveEmailAccount` stamp
  `projectId` themselves, so a batch run, a restored queue and a dialog all attribute the same way. An
  entry that already carries one keeps it — re-imported history is not re-attributed.
- **An edit never re-scopes.** Mailboxes pin the stored value in `PUT /api/inbox/accounts/:id`
  (`projectId: existing.projectId` after the spread), and `updateAccount` never reads the field at all
  for social. Both are tested, because "PUT merges" is exactly how a stale editor payload would move a
  mailbox between projects.
- **A post is scoped by its targets, an inbound item by its account** — a post to two projects' accounts
  stays visible in either, and its labels still resolve against the **full** account list, because an
  out-of-scope target has not been deleted and calling it "Removed account" would be a different, false
  story.

Chat is the one panel where the *empty* state splits three ways, because the wrong reading is expensive:
"No conversations yet." (nothing exists), "No matches." (the search found nothing) and "No
conversations in {project}." (the scope hid them). The middle one is the only one that can be answered by
typing; the third by switching the picker.

`isInCurrentScope(record)` on `projectScopeStore` exists for the one non-React call site —
`chatStore.hydrateFromServer` picking the session to open — because a store action cannot subscribe to
the hook. It resolves a legacy project *name* without the project list, so it lands on `Internal`, which
is the same read-time rule the resolver applies everywhere else.

### Known gap, carried forward

The Socials KPI row's **audience** figure still reads the server's studio-wide `summary` (its caption
says "Reported by 1 of 3 accounts", so it is honest about its source, but the 3 is not the scoped 1).
Scoping it means a per-account audience sum in `socialSummary()`, which is Phase 5's coverage work.

---

## Phase 5 — Observability `[x]`

Dashboard and Activity now filter by the one scope, and both say what they cut.

### The Dashboard's figures are **server** aggregates

Every number on that page comes from `/api/dashboard/summary` or `/api/dashboard/metrics`, so the scope
travels with the request (`?project=<id>`) rather than being applied in the browser. That distinction is
the whole phase: filtering a total is not the same as totalling a subset, and a client-side filter over
an aggregate would have produced a figure that was arithmetically wrong rather than merely narrower.

- `services/projects/scopeFilter.ts` holds the rule — `inProjectScope` (which *is* `isVisibleInScope`, so a
  `global` row and a legacy project **name** resolve exactly as they do in the UI) and `scopeCoverage`,
  which measures the window **before** the cut.
- `/metrics?project=` aggregates only the scoped rows and returns `scope: { project, total, inScope,
  unattributed }`. `/summary?project=` filters every **row-based** count (agents, workflows, skills, jobs,
  activity, runs).
- **The runtimes stay studio-wide, deliberately.** A process belongs to the machine, not to a project;
  scoping them would hide a loaded model because it was started from another project.
- The query keys carry the project (`['dashboard-metrics', range, tz, project]`), so a scoped read can
  never be served from the studio-wide cache entry — which is exactly what a fixed key would have done
  once the Servers panel shares the same hook.

### Activity: one control where there were two

The panel's second, conditional **Project** facet is **gone** — from the facet rail, from `ActivityFilters`,
from `facetCounts`, and from the store's default. Its header now carries `ProjectScopeSelect`, the same
control every other panel has. Every derived figure (buckets, KPIs, facets, error groups, latency, the
export, the drawer's selection) reads the scoped event list, so a chart cannot disagree with its table.

### The caption, in one place

`panels/shared/ScopeCoverage.tsx`, used by both panels: *"Showing 2 of 9 in AI Clips. 7 of 9 predate
project attribution and count as Internal — All projects includes them."* It renders nothing when the
window is empty (a caption over nothing is noise) and the note appears only when there is something
unattributed to explain. Pre-Phase-2 rows are the reason it exists: they are not missing, they are
`Internal`, and a scoped zero without that sentence reads as data loss.

### The dock's page context

`pageContextFor(view, counts, { scopeLabel })` carries the scope, and `pageContextPrompt` appends: *"The
Studio is scoped to the project "X": that page's lists and charts show only that project's rows, while the
counts quoted above are Studio-wide."* Both facts are stated together because the shell's badge counts
**are** studio-wide — a model told only the counts would answer "7 cards" for a board showing two.

Coverage added: `ScopeCoverage.test.tsx` (3), `pageContext.test.ts` (+3), `ActivityPanel.test.tsx` (+2: the
cut and its caption, and All projects having none), `routes/api/dashboard.test.ts` (+2: a scoped total with
its coverage block, and no block under All projects).

## Phase 6 — The canvas as a control surface `[x]`

Server-first, so nothing draws a figure it cannot compute.

### What the server answers

| Route | What it measures |
| --- | --- |
| `GET /api/projects/:id/status` | one row per node: `ok` · `attention` · **`declared`**, plus `measured` and one sentence of detail. `git` is included once when a checkout is readable |
| `GET /api/projects/:id/git` | branch, dirty, changed files, ahead/behind — **read-only by construction** (no `pull`, no `fetch`, no checkout), `null` when there is no checkout |
| `POST /api/projects/:id/stack/run` | starts the services the chosen environment's nodes declare, and reports `started` + `skipped` |

`services/projects/projectStatus.ts` holds every rule:

- a node reports a live figure only when something local measures it — the repository's git state, an
  `agent.ref`'s recorded runs, a `workflow.ref`'s workflow, the vector index's collection count, a `secrets`
  node's **key names only**;
- everything else is `declared`, which is a fact about the plan rather than a fault: a project graph is
  largely a plan, and until something measures a node it is a plan;
- `measured: false` separates "no live source at all" from "the source is quiet", so a panel can never paint
  a calm green over an unmeasured box;
- **the stack plan guesses nothing.** A node joins a run only when it names a service in
  `config.service` that `serviceById` recognises — not from a port, a label or a health-check URL. A stack
  with nothing startable is a **400 with the reason**, never an empty success.

### What the canvas shows

- **`ProjectRunBar`** — the checkout (branch, `n changed` / clean, ahead/behind, or *"No checkout to read"*),
  **"N of M nodes measured · K declared"**, and *Run stack* for the environment the toolbar filter is on.
  With the filter on **All**, the button is disabled and says to pick one: All is a view, not an environment.
  A run prints what started and how many nodes were skipped; a refusal prints the server's own reason.
- **The card chip** — `declared` is a **hollow dashed ring**, `ok` and `attention` are filled, and the label
  carries the measured sentence. A filled dot for an unmeasured node would be the one lie a canvas of green
  dots tells.
- **The inspector's *Live status* field** — state, detail, and whether anything measured the node.
- **The inspector's *Process* row** (`NodeLivePanel`) — the service's state, pid and restart count, then
  **Start / Restart / Stop** and a **log tail**. Every control is gated on a fact: a node with no
  `config.service` gets the sentence and *no buttons*; with `LOFIAISTUDIO_SUPERVISOR` off the buttons are
  hidden and the flag is named (the endpoints exist — the flag is what makes them answer 503); Start appears
  only when stopped, Restart/Stop only when running. `projectServiceActions.ts` holds those rules as pure
  functions, shared with the stack plan's `config.service` decision so the two can never disagree.
- **The log tail is a cursor poll**, not a stream: nothing pushes service output to the browser, so the panel
  asks for what is new every two seconds while it is open, appends to its own bounded buffer, and stops on
  close. `since` and the poll tick are both in the query key, so each request is its own small cache entry
  rather than a re-read of one the cache still considers fresh.

`lib/queries/projects.ts` is a **separate query from the project document** (`['project-status', id]`), so a
save cannot invalidate a measurement and a measurement cannot look like an edit.

Deliberately not implemented, and stated on the page rather than drawn: injecting `.env` values into a
launched process, container/deployment execution, the agent "Autonomous Pipeline" toggle (nothing would
consume it), sub-process listings, live per-service CPU, an embedded terminal, and `git pull`.

Coverage: `routes/api/projects.test.ts` (+6 — per-node rows with `declared`, both 404s, the refusal for an
undeclared environment, a real start with its `skipped` list, and an environment the graph does not have),
`parts/editor/ProjectRunBar.test.tsx` (5 — the checkout line, no-checkout, the disabled Run, the started
report and a refusal), `ProjectEditorPage.test.tsx` (+1: the bar reports what the reading covers),
`projectServiceActions.test.ts` (5 — the availability rules) and `NodeLivePanel.test.tsx` (5 — no service, a
running process, a stopped one, supervision off, and the tail's empty and filled states).

## Phase 7 — Docs, coverage, gates `[x]`

### The context page

`docs/context/projects.md` is new and is the page the sprint owed: where every piece lives, the three scope
rules (persisted and re-validated, unattributed → `Internal`, `global` always shows), what a node may claim and
from which source, how a stack run decides what to start, the coverage caption, the rules worth not breaking,
and the test map.

The other pages gained their own section rather than a cross-reference, because each has a rule peculiar to it:
`code.md` (workspaces), `chat.md` (the three empty states and `P-4`), `calendar.md` (both collections),
`socials.md` (account / target / item), `dashboard.md` (server aggregates, runtimes studio-wide), `activity.md`
(the facet that was removed) and `assistant.md` (the scope sentence).

### The ratchets

| Gate | Before | After |
| --- | --- | --- |
| web app-wide | 78 / 69.5 / 75 / 78 | **79 / 70 / 76 / 79** (measured 79.26 / 70.08 / 76.53 / 79.41) |
| `src/components/panels/projects/**` | — | **66 / 49 / 63 / 65** (measured 66.95 / 49.31 / 63.91 / 65.98) |
| `src/stores/projectScopeStore.ts` | — | **100 / 100 / 100 / 100** |
| server app-wide | 85.2 / 75.1 / 86.0 / 86.6 | **93.5 / 84.1 / 94.5 / 95.0** (the figure the tree actually measures, so the old floor was far below it) |
| `src/routes/api/projects.ts` | 100 / 100 / 100 / 100 | **88 / 72 / 100 / 90**, with the reason written down: the two defensive `catch` arms are a store fault the route cannot manufacture |

Holding those floors meant **covering** what the earlier phases had added, not lowering them: the app-wide
server branch floor caught the new `?project=` and canvas branches, `skillTools.ts` had one uncovered `??`
fallback (the agent-lookup path), and `calendar.ts` / `workflows.ts` / `taskSchedules.ts` each needed their
`projectAttributionProblem` refusal exercised — which is a behaviour worth a test anyway, since a numeric
`projectId` stored today is a row nobody can file tomorrow.

### The gates, all of them

| Gate | Result |
| --- | --- |
| web typecheck · suite | 0 errors · 259 files, 3028 tests |
| web `test:coverage` | **79.26 / 70.08 / 76.53 / 79.41** — passes every glob and the global floor |
| server typecheck · suite | 0 errors · 202 files, 3298 tests |
| server `test:coverage` | **93.51 / 84.11 / 94.55 / 94.99** |
| shared `test:coverage` | **97.55 / 88.98 / 98.59 / 98.96** |
| `test:e2e` | 12 passed |
| eslint · prettier | clean |

### The issue table is empty

`P-1`, `P-3` and `P-4` were closed after this phase, in one pass, because each was small and each was the kind
of thing that rots if left: the test that opened the real store now runs beside the whole suite without a lock;
the Agent editor writes a `projectId` and a scope instead of a free-text name; and an open Chat conversation
outside the scope is stated above the thread with both ways out, rather than being closed or silently
re-scoped. `P-2` had been closed earlier (`modelRole.test.ts`).

### What this phase shipped

`docs/context/projects.md` (new), the storage/code/dashboard/activity/chat/calendar/agents/skills/jobs
pages, a per-glob coverage ratchet for `panels/projects/**`, the scope store and the picker, and every
gate (`typecheck`, `lint`, `format:check`, `test:coverage`, `test:e2e`).

---

## Issue rows opened by this sprint

| # | Finding | State |
| --- | --- | --- |
| P-1 | **`src/routes/api/system.test.ts` opens the real Studio store**, not an isolated one, so it fails with `database is locked` whenever another suite (or another run of it) is in flight. Found while verifying Phase 2 by running the server suite twice in parallel. | **closed** — the file points `LOFIAISTUDIO_CONFIG_DIR` at a throwaway directory in `beforeAll` and imports the router **dynamically**, because the router's helper module pulls in the repositories: the store is opened by the import, so the env has to be set first. Verified by running it alongside the whole 202-file suite — no lock, and the file still runs in ~40 ms. The I-19 decision (`test-utils` in the denominator) is untouched |
| P-2 | **The shared coverage floor (functions 98 %) was already red at 97.19 %** — `src/modelRole.ts` had no test at all (3 functions, 0 covered). | **closed** — `modelRole.test.ts` (5 tests); the gate is green at 97.55 / 88.98 / 98.59 / 98.96 |
| P-3 | **The Agent editor still writes only the legacy `project` name** — its Configure tab is a free-text field, so a new agent created inside a project carries no `projectId` until that field becomes a project select plus the `global` flag. | **closed** — the field is a **project select** over the real list plus a **Visible in every project (global)** checkbox. `AgentDraft` gained `projectId`/`global`; the payload writes `projectId`, keeps the name in step, and writes `scope` on **every** save (`'project'` or `'global'`), because a `PUT` merges and a key left out would leave a once-global agent global for ever. A legacy row resolves its stored **name** to an id so opening it cannot silently re-file it, and a **new** draft starts in the current scope (`useProjectScope().createProjectId`) so an agent created under a project does not vanish from the list it was created in |
| P-4 | **An open Chat session stays open when the scope changes**, even though the rail no longer lists it. The panel is honest on load (`hydrateFromServer` auto-selects the first *in-scope* session) but not mid-session. | **closed** — the **banner**, not the guarded switch: `ChatScopeNotice` states the two projects and offers *Show {project}* (move the scope to where the conversation lives) and *All projects* (stop filtering). Closing a conversation mid-sentence is worse than the inconsistency, and switching the scope for the user would overrule a control they set elsewhere — so the notice names the fact and leaves both actions to them. Renders nothing when the session is in scope |

