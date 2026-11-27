# Tasks (the Kanban board)

How the Tasks panel stores work, why it is a different collection from the Jobs panel,
and which parts of the mock it deliberately does not do.

## Where it lives

| Concern | File |
| --- | --- |
| Panel root | `apps/web/src/components/panels/tasks/TasksPanel.tsx` |
| Pure logic (filter, columns, drop planning, keys, overdue, progress) | `.../tasks/taskBoardHelpers.ts` |
| Columns, priorities, labels, tracker list | `.../tasks/taskCatalog.ts` |
| UI state (layout, project, filters, open card, quick-add column) | `apps/web/src/stores/tasksStore.ts` |
| Write surface (create / move / patch / subtask / comment) | `.../tasks/hooks/useTaskBoard.ts` |
| Keyboard (`/` search, `c` new, Esc) | `.../tasks/hooks/useTaskHotkeys.ts` |
| Shared type + the status/priority unions | `packages/shared/src/types/tasks.ts` |
| Server CRUD + validator | `apps/server/src/routes/api/tasks.ts` |
| Route | `/tasks` (`routes/routePaths.ts`), nav group **Tools** |

The panel it is *not*: **Jobs** (`/jobs`, `panels/jobs/JobsPanel.tsx`) is the cron
scheduler, and it reads the `taskSchedules` collection. Both used to be one panel called
"Tasks & Jobs" over one collection called `tasks`.

In the sidebar, **Tasks** sits in the **Tools** group, directly under Calendar and above
Chat. Its badge counts cards that are not `done` — in-flight work, not the whole backlog —
while the **Jobs** badge counts cron schedules. See `docs/navigation.md`.

## Two domains, two collections

| | Tasks (this panel) | Jobs |
| --- | --- | --- |
| Collection | `tasks` | `taskSchedules` |
| Type | `Task` | `TaskSchedule` |
| Identity | `id` (plus a display `key`, `LFS-101`) | `id` |
| The interesting field | `status` — a column | `cron` — when it fires |
| API | `/api/tasks` | `/api/taskSchedules` (+ `POST /:id/run`) |

The schedules were renamed by **migration 0001** (`db/migrations.ts`), which is a pure row
move — the entity JSON is untouched. Two things had to be handled for it:

- **A pre-SQLite JSON store** never sees that migration, because the import runs *after*
  migrations and files rows under their old keys. `LEGACY_COLLECTION_ALIASES` in
  `db/index.ts` maps `tasks → taskSchedules` at import time, which is what stops an old
  schedule array from landing in the board's collection.
- **The name `jobs` was not available** for the schedules: `dbOperations.getJobs()` is a
  legacy pseudo-collection holding model-download jobs, and `Job` is the generation-job
  union in `packages/shared/src/types/jobs.ts`.

## Data model

```ts
interface Task {
  id: string;
  name: string;             // the title — see "Why the field is `name`"
  key?: string;             // 'LFS-101', display only
  description?: string;
  status: 'backlog' | 'todo' | 'in_progress' | 'review' | 'done';
  priority: 'urgent' | 'high' | 'medium' | 'low';
  assigneeId?: string;      // an Agent id or a User id — the kind is derived
  labels: string[];
  dueDate?: string;         // 'YYYY-MM-DD', a local calendar day
  subtasks: { id: string; title: string; done: boolean }[];
  comments: { id: string; authorId?: string; authorName: string; kind: 'user' | 'agent'; body: string; createdAt: string }[];
  projectId?: string;       // a real `projects` row
  source?: string;          // the integration that imported it
  externalUrl?: string;
  linkedWorkflowId?: string;
  order: number;            // position inside its column
  createdAt: string;
  updatedAt: string;
}
```

**Why the field is `name`, not `title`.** Cards ride the same generic CRUD surface as every
other collection (`createCrudRoutes`), which requires `name` on create and uses it in the
activity message (`<name> was created`). The board labels it "Title". `calendarEvents` has
the same convention.

**Why `order` is a midpoint.** A drop writes the *midpoint* between the two cards it lands
between (`planDrop`), so moving a card is one PUT rather than a renumber of the column. A
column with no room — dropped above a card already at `0`, or between two cards that share
an order — is renumbered in the same pass, and `planDrop` reports which cards moved so the
caller writes exactly those.

**Why the key is client-assigned.** `nextTaskKey` reads the highest `LFS-<n>` on the board
and adds one. It is a display label, not an identity (`id` is), so a collision across two
browsers costs nothing and deleting a card may reuse its number. The alternative — a
server-side sequence — would have meant widening the shared `createCrudRoutes` for a
cosmetic field.


## What is real, and what is not

| Mock | Here |
| --- | --- |
| Project switcher with three literal options | The real **`projects`** collection, plus "All projects" — rendered by the **shared scope picker**, which is the same control every panel uses. Choosing a project here filters every other panel too (`docs/refactor/15-projects-sprint.md`), and a new card is stamped with the selected project (under All projects that is **Internal**, so a card can never be created with no project at all). A card whose `projectId` resolves to another project is not on this board. |
| Assignees `Brandon / JAYNE / Qwen / LFM` with hard-coded colours | The real **`agents`** (+ **`users`** when accounts exist); an agent's colour is its own `colorA`, a person's is derived from their id. Agent vs person is **derived** from which collection holds the id, never stored twice |
| "Connect Linear, Jira…" and a *Connect & import* that invents three issues | The dialog lists the real **`integrations`** collection: a tracker reads as connected only when a row says `status: 'connected'`, *Connect* goes to the Integrations panel, and *Disconnect* is a real write. There is no importer |
| "▶ Run agent" → a 2.2 s timer appends two canned comments and moves the card to *In review* | **"Ask @JAYNE"** — prefills the Chat composer with the card's brief and an `@name` mention, which is what routes a Chat message to that agent's model and prompt (`useChatStream`). Nothing is sent, and the card's status stays the user's to change |
| "Link email / Link event / Link workflow" (demo toasts) | **Link workflow** is real (a select over `workflows` + *Run* through `POST /api/workflows/:id/run`). Email and event linking is not offered, and the drawer says why: the Inbox/Calendar pickers it would need do not exist |
| Twelve seeded cards, synthetic avatars, days-relative due dates | No seeded cards. An empty board says so |
| Board and list as two datasets | One dataset, two renderings — both read the same `tasksByColumn` |
| Cards moved only by dragging | Dragging is native HTML5 DnD (no new dependency); the **drawer's Status select** is the keyboard path, so the move is reachable without a pointer |

## Inbox → Create task

The Inbox's *Create task* (and the summary card's *Extract tasks*) now really creates a
card: `createEntity('tasks', …)` with the message subject as the title, the sender in the
description, and the next key, appended to Todo. It uses the board's two pure helpers
(`nextTaskKey`, `tasksByColumn`) rather than a second implementation of either. Before this
it was a toast that claimed a task had been created.

## AI Assist and the shared model

The card drawer's Description has an **AI Assist** action (shared `AiAssist`): clarify, break into
steps, acceptance criteria, estimate, shorten and professional tone. It uses the same text model as
Chat, and the header now carries the shared **Model & parameters** pill so the selection is visible
without leaving Tasks. The column cards use their circle colour as a 3 px top border, matching the
other panels' KPI styling.

## Keyboard

| Key | Action |
| --- | --- |
| `/` | focus the search box |
| `c` | open the quick-add input on the first working column |
| `Esc` | close the integrations dialog, else the open card |

## API

`GET/POST /api/tasks`, `GET/PUT/DELETE /api/tasks/:id` — the generic CRUD surface plus a
validator that refuses a card the board could not place: a `status` outside `TASK_STATUSES`,
a `priority` outside `TASK_PRIORITIES`, non-string labels, a negative or non-numeric
`order`, a malformed `dueDate`, or subtasks/comments whose shape the drawer could not
render. On update the stored row is merged in first, so a partial patch is judged against
the record it would produce.

## Tests

| Area | File |
| --- | --- |
| Filter, columns, drop planning, keys, overdue, progress, assignees | `apps/web/src/components/panels/tasks/taskBoardHelpers.test.ts` |
| Column/priority tables vs the shared unions, label and tracker tables | `apps/web/src/components/panels/tasks/taskCatalog.test.ts` |
| Panel wiring: columns, quick-add, drawer writes, drop, filters, list view, delete, integrations, agent hand-off, a11y | `apps/web/src/components/panels/tasks/TasksPanel.test.tsx` |
| CRUD + validator + "a schedule is not a card" | `apps/server/src/routes/api/tasks.test.ts` |
| The renamed Jobs panel reads `taskSchedules`, never `tasks` | `apps/web/src/components/panels/jobs/JobsPanel.test.tsx` |
| The rename migration (row move, idempotence) | `apps/server/src/db/migrations.test.ts` |
| The legacy-import alias | `apps/server/src/db/legacyImport.test.ts` |

```sh
npm test -w @lofiaistudio/web -- src/components/panels/tasks
npm test -w @lofiaistudio/server -- src/routes/api/tasks.test.ts
npm test -w @lofiaistudio/server -- src/db
```

