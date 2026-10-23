# Jobs

How the Jobs panel stores a schedule, what each figure actually measures, why it reads **two**
run collections, and which parts of the design mock it deliberately does not do.

## Where it lives

| Concern | File |
| --- | --- |
| Panel root | `apps/web/src/components/panels/jobs/JobsPanel.tsx` |
| Panel-local types | `.../jobs/types.ts` |
| Trigger/event/status/frequency tables | `.../jobs/jobCatalog.ts` |
| Pure logic (kinds, runs, filters, KPIs, heatmap, reliability, timeline) | `.../jobs/jobHelpers.ts` |
| Pure logic (draft ↔ record, cron composition, problems) | `.../jobs/jobEditorHelpers.ts` |
| The one write surface | `.../jobs/hooks/useJobActions.ts` |
| Keyboard (`/` search, `n` new, Esc) | `.../jobs/hooks/useJobHotkeys.ts` |
| The minute clock the countdowns read | `.../jobs/hooks/useJobClock.ts` |
| View state (tab, history filters, open run) | `apps/web/src/stores/jobsStore.ts` |
| Parts (header, KPIs, cards, list, history, run drawer, rail) | `.../jobs/parts/**` |
| The editor lightbox | `.../jobs/parts/lightbox/JobLightbox.tsx` |
| Shared cron rule | `packages/shared/src/cron.ts` |
| Trigger union + normaliser | `packages/shared/src/jobTriggers.ts` |
| Event catalogue | `packages/shared/src/jobEvents.ts` |
| The cron tick's due rule | `apps/server/src/scheduler/dueSchedules.ts` |
| Scheduler | `apps/server/src/scheduler/index.ts` |
| CRUD + validator + the run endpoint | `apps/server/src/routes/api/taskSchedules.ts` |
| Route | `/jobs` (`routes/routePaths.ts`), nav group **Manage** |

The panel it is *not*: **Tasks** (`/tasks`, `panels/tasks/`) is the Kanban board and reads the
`tasks` collection. Both used to be one panel called "Tasks & Jobs" over one collection called
`tasks`; migration 0001 moved the schedules to `taskSchedules` and freed the name. See
`docs/tasks-board.md`.

## Data model

```ts
type TaskScheduleTrigger = 'schedule' | 'event' | 'manual';

interface TaskSchedule {
  id: string;
  name: string;
  /** A workflow to run. Exactly one of `workflowId`/`agentId` is set. */
  workflowId?: string;
  /** An agent to run. */
  agentId?: string;
  /** The cron expression. Absent for a manual or event-triggered job. */
  cron?: string;
  /** Absent means `'schedule'` — see below. */
  trigger?: TaskScheduleTrigger;
  /** The `JobEventType` this job listens for; only read when `trigger === 'event'`. */
  event?: JobEventType;
  enabled: boolean;
  nextRunAt?: string;
  lastRunAt?: string;
  lastStatus?: JobStatus;
  createdAt: string;
  updatedAt: string;
}
```

**Why the fields are optional.** `trigger` and `event` arrived after the collection existed, and
`cron` was declared required while the server had always accepted a cron-less row — there is a test
named *"allows a task with no cron at all"*. Optional fields on a JSON-blob collection need no
migration (the choice `ActivityEvent`'s later fields made, `docs/activity.md`), and the type now
matches what the validator actually permits.

**Why an absent trigger means `'schedule'`.** Every row written before the field existed is a cron
schedule. `scheduleTrigger()` normalises it, and it normalises a value the union does not know too
— a row whose trigger matched no tab would otherwise vanish from the panel entirely, which is the
"a partial row is a valid row" rule `docs/agents.md` sets out.

## Three triggers, and who fires each

| Trigger | Fired by | `nextRunAt` | On/off switch |
| --- | --- | --- | --- |
| `schedule` | the cron tick | computed | yes — gates the tick |
| `event` | the job-event dispatcher | none | yes — gates the dispatcher |
| `manual` | *Run* only | none | **no switch** |

The tick's rule is a pure function, `dueSchedules(tasks, now)`: a job is due when it is **enabled**,
carries a **cron expression**, names something to run, is a **cron** trigger, and its stored
`nextRunAt` has arrived. The trigger condition is load-bearing — a `manual` or `event` job must
never be fired by the timer, however due its timestamps look — and it is unit-tested rather than
inferred from a 60-second interval. It was an inline filter before, where the only way to check it
was to advance a timer and watch `fetch`.

A `nextRunAt` that cannot be parsed fails **closed**: `NaN <= now` is false, so a malformed
timestamp does not fire every tick.

## Two run collections, merged

A schedule names a workflow **or** an agent, and the two record their runs in different places:

| Kind | Collection | How the run is correlated with the job |
| --- | --- | --- |
| workflow | `workflowRuns` | `run.input.taskId` — the run route passes `{ taskId }` and the runner persists it |
| agent | `agentRuns` | `run.scheduleId` — set by `agentTaskRunner` |

`mergeJobRuns()` folds both into one `JobRun`, and **every** figure reads that list: the KPI row,
the heatmap, the reliability table and the history. Reading only `workflowRuns` — which the panel
used to do — made an agent-backed job invisible in all four.

The panel fetches only schedule-triggered agent runs (`useAgentRuns({ trigger: 'schedule' })`),
because `agentRuns` also holds chat, channel and group-room work that no job produced.

A run whose job has since been deleted keeps its place in history: `jobId` is `null` and the row
falls back to the run's own `workflowName` or label. It appears under *All jobs* and is not offered
in the job filter, because a filter that can match nothing is a dead end.

## What each figure means

| Figure | Definition | Coverage rule |
| --- | --- | --- |
| Active jobs | `enabled` ÷ all jobs | always — a count of rows, so `0 / 0` is a real zero |
| Runs · 7 days | runs in the window | always; delta against the previous 7 days |
| Success rate | `completed ÷ (completed + failed)` | `—` when nothing finished; caption "N of M finished" |
| Avg duration | mean of the runs that reported one | caption "measured N of M" |
| Next run in | the soonest next run across jobs the tick will fire | `—` when nothing is scheduled |
| Failed · 7 days | `status === 'failed'` | delta against the previous window |

Three rules the figures keep:

- **A cancellation is not a failure.** It is excluded from the success rate's denominator, so
  pressing Stop cannot flatter a quality figure — and it stays in the total, so it cannot be hidden
  either (`docs/agents.md` sets the same rule for agent runs).
- **A figure with no measurement is not zero.** A run that reported no duration is left out of the
  average and counted in the caption; a rate with nothing finished is `—`, not `0%`.
- **A delta needs a non-zero baseline.** The previous window is the equal-length span immediately
  before the current one, and the shared `DeltaBadge` renders `null` as `—` rather than `∞`.

## The next run comes from the expression

`jobNextRun(schedule, now)` derives the next run with the shared `computeNextRunAt` rather than
reading the stored `nextRunAt`. The stored value is only as fresh as the scheduler's last tick, and
a job created through the old quick-create drawer was handed a flat "+30 minutes" guess. The
upcoming-runs timeline expands the same expression with the same `nextRuns`, so the card, the
timeline and the editor's preview cannot disagree with each other or with the tick.

`nextRunAt` is the fallback for a job whose expression the parser rejects — it is the scheduler's
own answer, and the card is not blank for a job the tick has not disabled yet.

A lane on the timeline that reached its per-job cap (200 runs) is flagged `truncated`, and the
header count reads `N+`: a minute-by-minute job has 1,440 runs in a day, and a band that simply
stopped after three hours would read as though the job had.

## The cron rule is shared

`packages/shared/src/cron.ts` is the one implementation, read by the scheduler's tick, the
`taskSchedules` validator and the panel. The design mock hand-rolled a third one (`cronOK`,
`nextCron`, `human`), which is exactly how a panel's idea of "every 30 minutes" drifts from the
server's.

Two findings that shaped it, both verified against `cron-parser` rather than assumed:

- **`*/240 * * * *` is *accepted*.** The parser does not refuse a minute step above the field's
  range, and what it produces is not "every 240 minutes". So `describeCron` answers
  `Custom schedule` for a step wider than the field, and the builder clamps to
  `CRON_FIELD_LIMITS` itself. This is the rule the mock had to encode by hand — and the reason it
  needed a separate `every` field at all.
- **The parser rejects a duplicated or mixed day list** (`MON,1`, `1,1`). So the describer sorts
  and does not de-duplicate; there is nothing to de-duplicate.

`describeCron` is deliberately a *closed* set: `Every 15 minutes`, `Every 4 hours at :30`,
`Every day at 6:00 AM`, `Every weekday at 9:00 AM`, `Every Monday, Friday at 9:00 AM`,
`Monthly on day 1 at 6:00 AM` — and `Custom schedule` for anything else. The raw expression is
always rendered beside the label, because a label a reader cannot check is worse than no label.

## The editor is this panel's own lightbox

The panel owns its editor, for the same reason the Agents and Integrations panels own theirs: the
draft is the only writable state, and a live preview, an unsaved marker, `Ctrl+S` and a discard
guard all need it in hand — a `FormData`-driven form can provide none of them.

`QuickDrawer` delegates the `'job'` kind to `JobLightbox`, so `openDrawer('job')` and
`openDrawer('job', id)` keep working from every entry point without any of them knowing which shell
they get. **The delegation also fixed a real bug**: the form the drawer used to render wrote only
`{ name, cron, enabled, nextRunAt }`. With no `workflowId` or `agentId` the scheduler's due-filter
could never fire it, so a job created from the drawer was inert.

The payload rules are pure and unit-tested, and two of them exist because a `PUT` **merges**
(`{ ...existing, ...patch }`):

- **Both target fields are named.** The kind decides which holds the id and the other is emptied —
  omitting it would keep a stale id from a previous kind, leaving a job that points at two things.
- **`cron` is written only for a scheduled job, `event` only for an event-driven one.** A field the
  payload never writes cannot go unread.

`jobDraftDirty` compares two *payloads* rather than two drafts, so a field the payload never writes
cannot make a job look edited when saving it would change nothing. A new job's baseline is
`defaultJobDraft()`, so the unsaved marker works before the row exists.

The schedule builder clamps every numeric input to `CRON_FIELD_LIMITS` and keeps at least one
weekday selected — `composeCron` falls back to Monday for an empty list, and a silent fallback is
worse than a button that will not switch off.

## The sections

| Section | What it shows |
| --- | --- |
| Header | Title, subtitle, **New job**, and the four-tab strip with real per-tab counts |
| KPI row | The six measured figures, each with a sparkline and a delta where one exists |
| Scheduled | The upcoming-runs timeline, the job cards, and the heatmap + reliability rail |
| Event-driven | The jobs waiting on an event (none can exist yet — see below) |
| Manual | The on-demand jobs, same cards, no switch |
| History | Status chips with counts, search, a job filter, day groups, 30-row paging |
| Run drawer | The run's own metadata, its node output, Retry / Copy run ID / Open in … |
| Editor | The lightbox: What to run · When · Enabled, with the next-five-runs preview rail |

Each job card shows the cadence *and* the raw expression, what it runs, its last run with a status
and duration, its last fourteen runs as dots, and its next run as a countdown. The dots are
`aria-hidden` — fourteen dots announced one by one is noise, and the line beside them states the
last run's status and when it was.

The run drawer shows what the run recorded and says so where that is less than a reader might
expect: node output for a workflow run (**not** a timed trace — the run has one total duration), and
no steps at all for an agent run, which records only its duration, tokens and round count. *Retry*
appears only while the job still exists; a run outlives the job that made it.

## API

`GET/POST /api/taskSchedules`, `GET/PUT/DELETE /api/taskSchedules/:id`, and
`POST /api/taskSchedules/:id/run` — the generic CRUD surface plus a validator that refuses what the
scheduler could not act on: a cron expression that does not parse, a `trigger` outside the union, or
an event-triggered job with no event. On update the stored row is merged in first, so a partial
patch is judged against the record it would produce.

The event/trigger pairing is enforced in **one direction only**. Requiring a non-event job to carry
*no* event would make flipping the trigger impossible with a partial write, because a PUT merges and
cannot delete a field. A leftover event is inert — the panel reads `event` only when the trigger is
`'event'` — and a test pins the flip.

`POST /:id/run` answers with **two shapes**: a `WorkflowRun` for a workflow job, and an
`AgentTaskResult` (`{ run: AgentRun, reply, toolsEnabled }`) for an agent job. `runJob()` in
`lib/queries/collections.ts` normalises both and invalidates the `agentRuns` query as well — it used
to assume the first, so running an agent job toasted "undefined undefined" and never refreshed the
list its run appeared in.

## Not implemented (deliberate)

- **Event triggers, until a source emits one.** `IMPLEMENTED_JOB_EVENTS` is empty, so the editor
  does not offer the Event trigger and the rule holds: a control that cannot act is not rendered.
  The catalogue (`packages/shared/src/jobEvents.ts`) names all ten events with an `implemented` flag
  that is true only while something emits it, and the scheduler already refuses to fire a non-cron
  trigger — so the field cannot become a setting with no effect.
- **Skill targets.** `TaskSchedule` has no `skillId`, and the run route runs a workflow or an agent.
  The kind picker offers two, not the mock's three.
- **Tags, project, retries, timeout, notify, catch-up and overlap.** No such fields. Each would be a
  setting nothing reads, which is the failure `docs/agents.md` documents for `agentId`.
- **A progress bar on a running run.** There is no progress channel; a run in flight shows its status
  and, once finished, its duration.
- **Per-step timings and a log.** Node output is recorded per node, not as a span trace, and the
  drawer says so rather than drawing a timeline.
- **A cost figure.** Local inference records no cost, so the mock's "≈ $X saved" has no source
  (`docs/dashboard.md` makes the same call).
- **The mock's pill `.seg` tab strip and hand-rolled ⋯ popover.** The strip is the shared `SubTab`,
  the menu is a Radix dropdown, and the toggle is the shared `Switch`.

## Tests

| Area | File |
| --- | --- |
| Parse / validate / describe / next-N / the two documented regressions | `packages/shared/src/cron.test.ts` |
| The trigger union and `scheduleTrigger`'s fallback | `packages/shared/src/jobTriggers.test.ts` |
| The event catalogue, and that a flag is only true with a source | `packages/shared/src/jobEvents.test.ts` |
| The tick's due rule: trigger, cron, target, fail-closed timestamp | `apps/server/src/scheduler/dueSchedules.test.ts` |
| The route validator (cron, trigger, event) and the run endpoint | `apps/server/src/routes/api/taskSchedules.test.ts` |
| Kinds, run merging, filters, KPIs, heatmap, reliability, timeline, tabs | `.../jobs/jobHelpers.test.ts` |
| Status/kind/tab tables, rate tone, window constants | `.../jobs/jobCatalog.test.ts` |
| Draft ↔ record, cron composition and round-trip, dirty, problems | `.../jobs/jobEditorHelpers.test.ts` |
| Panel wiring: reads `taskSchedules` not `tasks`, Run, both run sources, the switch, the drawer | `.../jobs/JobsPanel.test.tsx` |
| The drawer's `'job'` delegation contract | `apps/web/src/components/layout/QuickDrawer.test.tsx` |

```sh
npm test -w @lofiaistudio/shared -- src/cron.test.ts src/jobTriggers.test.ts src/jobEvents.test.ts
npm test -w @lofiaistudio/server -- src/scheduler src/routes/api/taskSchedules.test.ts
npm test -w @lofiaistudio/web -- src/components/panels/jobs
npm test -w @lofiaistudio/web -- src/components/layout/QuickDrawer.test.tsx
```



