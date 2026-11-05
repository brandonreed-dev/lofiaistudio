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
| 5 | Observability scoping (Dashboard, Activity, the dock's context) | M | `[ ]` |
| 6 | Projects as a control surface (live node status, stack run, logs) | L | `[ ]` |
| 7 | Docs, coverage ratchet, gates | S | `[ ]` |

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

## Phase 5 — Observability `[ ]`

Dashboard and Activity filter by project **with coverage captions** — pre-Phase-2 rows are Internal, and
a silent zero would misreport them. The Activity panel's second, conditional project facet is replaced
by the one scope control. The assistant dock's page context gains the scope sentence.

## Phase 6 — The canvas as a control surface `[ ]`

Server-first, so nothing draws a figure it cannot compute:

1. `GET /api/projects/:id/status` — per-node facts from real sources: runtime adapter health and
   supervisor state (port, models, VRAM when reported), git branch/dirty/ahead-behind for a `repo`
   node, real run/task counts for `agent.ref`, a collection count for `vector.store`, the store file
   for `database`, **key names only** for `secrets`. Everything else reports `declared`.
2. `POST /api/projects/:id/stack/run` `{ environment }` — start the supervised services bound to the
   nodes in that environment, with the supervisor's own refusals mapped.
3. `GET /api/projects/:id/git` and the existing `GET /api/runtimes/:service/logs` cursor tail.
4. Web: `ProjectRunBar` (Run project stack + Dev/Staging/Prod), live chips and inline actions on the node
   card (Logs / Restart / Stop), and a node status panel with the log tail, git status and the
   **effective bindings** derived from the wires.

Deliberately not implemented, and stated on the page rather than drawn: injecting `.env` values into a
launched process, container/deployment execution, the agent "Autonomous Pipeline" toggle (nothing would
consume it), sub-process listings, live per-service CPU, an embedded terminal, and `git pull`.

## Phase 7 — Docs, coverage, gates `[ ]`

`docs/context/projects.md` (new), the storage/code/dashboard/activity/chat/calendar/agents/skills/jobs
pages, a per-glob coverage ratchet for `panels/projects/**`, the scope store and the picker, and every
gate (`typecheck`, `lint`, `format:check`, `test:coverage`, `test:e2e`).

---

## Issue rows opened by this sprint

| # | Finding | State |
| --- | --- | --- |
| P-1 | **`src/routes/api/system.test.ts` opens the real Studio store**, not an isolated one, so it fails with `database is locked` whenever another suite (or another run of it) is in flight. Found while verifying Phase 2 by running the server suite twice in parallel. | **open, pinned** — the file passes on its own and the failure names the lock; isolating it is a one-line `LOFIAISTUDIO_CONFIG_DIR` in its `beforeAll`, worth doing alongside the I-19 (`test-utils` in the denominator) decision rather than inside a feature change |
| P-2 | **The shared coverage floor (functions 98 %) was already red at 97.19 %** — `src/modelRole.ts` had no test at all (3 functions, 0 covered). | **closed** — `modelRole.test.ts` (5 tests); the gate is green at 97.55 / 88.98 / 98.59 / 98.96 |
| P-3 | **The Agent editor still writes only the legacy `project` name** — its Configure tab is a free-text field, so a new agent created inside a project carries no `projectId` until that field becomes a project select plus the `global` flag. | **open** — deliberately not stamped from the scope here: an agent's project is a first-class edit, and a silent scope-stamp would re-label an existing agent on an unrelated save. Moved out of Phase 3 into Phase 4's remaining work: it is an editor change, not a list filter |
| P-4 | **An open Chat session stays open when the scope changes**, even though the rail no longer lists it. The panel is honest on load (`hydrateFromServer` auto-selects the first *in-scope* session) but not mid-session. | **open** — closing a conversation under someone mid-sentence is worse than the inconsistency, and there is no "current session is out of scope" banner yet. Decide between a banner and a guarded switch when the Chat rail gets its next pass |

