# Skills

A skill is a **named, versioned ability** the Studio can execute: an HTTP call, a workflow trigger,
or an internal operation with no executor in this build. Skills are what the Skills panel manages,
what a workflow's `skill` node runs, and what an agent calls as a tool.

This is the reference for the domain and for the panel; `docs/panel-refactor-pattern.md` has the
account of the redesign itself.

## The five things a skill can be

| `executionType` | What runs | Recorded as |
| --- | --- | --- |
| `http` | `executeHttpSkillRequest` — a URL with `{placeholders}` filled from the run inputs, merged with `runInputDefaults` | completed / failed, with a measured duration and the HTTP status |
| `workflow` | The workflow named by `workflowId`, through the **one** runner | completed / failed, with **no duration** (see below) |
| `studio` | One operation from `STUDIO_OPERATIONS`, in-process (`services/skills/studioSkillExecutor.ts`) | completed / failed, with a measured duration |
| `internal` | Nothing. Neither the workflow runner nor the agent tool loop has an executor for one | **skipped** |
| *(absent)* | Same as `internal` — an old row that never declared a type | **skipped** |

The `internal` row is the honest half of the redesign. The panel this replaced answered an internal
skill call with `{ note: 'Skill executed' }`, toasted *"executed (logging only)"*, and the workflow
node's own output said the same thing. Nothing executed. The run log now records a **skip**, which is
neither a success nor a failure, and the editor's execution hint says so.

### `studio` — the kind that runs *this* app

A studio skill names one **operation** (`packages/shared/src/studioOperations.ts`): a completion, an
image render, a transcription, a board card, a calendar event, a channel post, a vector search, a
runtime status read, a workflow run. The table is the contract and has three readers — the server's
validator (a `studio` skill naming an operation outside it is refused at the write), the executor
registry (a total `Record`, so a new operation cannot be added without a handler), and the panel (the
picker, and the "what does this need" caption).

Three rules it keeps:

- **What an operation needs lives on the operation, not on the row.** `text.complete` needs a text
  model whatever the skill is called, so `Skill` carries `operation` and a second per-row copy of the
  requirement would be the kind of dual field this codebase keeps removing (`Skill.usedBy`,
  `TaskSchedule.agentId`).
- **A handler calls the service, never a copy of it.** The two validators it needs are the routes'
  own (`validateTask`, `validateEvent`), so a body the API refuses is refused here too.
- **`text.complete` takes an instruction separately.** Its input is `prompt` plus an optional `system`,
  and `system` is **prepended** because no adapter in this build has a real system channel
  (`TextGenerationParams` has no such field, and every `complete` takes one string). That is what lets a
  shipped skill carry *how to answer* without it landing in the user's input: every `text.*` default puts
  its instruction in `system` and leaves `prompt` for the text to act on.
- **It measures usage.** A generation driven by a skill is still a generation, so the handlers go
  through `measureUsage` with `source: 'skill'` — that is what stops the Dashboard undercounting
  skill-driven work. The **run** is recorded by the caller (panel, agent tool, workflow node),
  because the executor cannot know which surface asked.

`fs.read_file`, `fs.list_dir`, `fs.write_file` and `fs.move` are deliberately **not** in the table
yet: the workspace path resolution and its traversal guard live inside `routes/api/code.ts`, and a
second copy of the code that decides whether a path escapes the workspace is exactly the duplication
this repo keeps removing. They land with that extraction.

A studio operation also records a real duration, unlike a workflow trigger: the work happens inside
the call, so the number is this skill's own latency rather than a second clock.


## What the panel measures, and what it refuses to

Every figure in the panel comes from the `skillRuns` collection or from a real lookup. Nothing is
stored on the `Skill` row, and the four fields that used to be are gone:

| Retired field | What it was | What answers it now |
| --- | --- | --- |
| `usedBy` | `Math.max(usedBy, 1)`, written by the workflow runner — a 0/1 flag dressed as a count, and not a count of what references the skill | `skillAssociations` — the agents whose `skillIds` include it, plus the workflows whose graph has a `skill` node for it |
| `runs7d` | A *window* count stored on the row. Only workflow `skill` nodes ever bumped it, and nothing ever reset it | `GET /api/skillRuns`, filtered to the window |
| `avgLatency` | A hand-typed label the old panel sorted **lexicographically** | The mean of the runs that measured a duration |
| `cost` | Always `'Free'`, hand-typed | **Kept, as a declared note.** It is not a measurement, so it is never a column — the editor and the Overview tab label it "declared, not measured" |

Three rules the derivations follow, carried over from `usageEvents` and `agentRuns`:

1. **A figure with no measurement is not a zero.** A skill that has not run shows `—` for its rate
   and its latency, with a caption saying so. `skillRunStats` returns `null`, never `0`.
2. **A count of links is a real zero.** "0 agents" means nothing references the skill — that is a
   fact, not a missing measurement.
3. **A skip is neither success nor failure.** It stays in the run total and is excluded from the
   success-rate denominator, so a disabled skill can neither flatter nor depress a rate.

### Why a workflow trigger records no duration

A `workflow` skill's run records **that it fired** and no `durationMs`, in all three execution paths.
The nested run carries its own duration in `workflowRuns`, and the trigger's own latency is not what
a reader means by *this skill's* latency. The alternative — the workflow node measuring the whole
nested run — is impossible anyway (the runner does not await it), and mixing the two clocks in one
average would be worse than having no average. The latency card says `measured N of M runs`, so the
coverage is visible rather than implied.

## `skillRuns` — the measurement

Written by `services/skills/skillRunRecorder.ts`, never by a client:

```ts
recordSkillRun({ skillId, skillName, trigger, status, startedAt?, durationMs?, …provenance })
measureSkillRun(meta, fn)   // times `fn`, records completed/failed, re-throws
```

- `skillName` is **copied**, not joined: a run outlives the skill it names.
- A duration is stored only when one was measured. A negative or non-finite one is dropped rather
  than clamped to `0` — a clock that moved backwards is not an instant run.
- A failure is recorded with its duration: the attempt happened, and a success *rate* needs both
  halves.
- The **Activity row is written by the recorder**, not by each caller, so the panel's `skill.*`
  filter cannot be quietly incomplete. A logging failure never fails the run.
- Pruned by `services/skills/skillRunRetention.ts` at **90 days** (`SKILL_RUN_RETENTION_DAYS`).
  There is no orphan sweep, unlike `agentRuns`: a skill run row is written when the work finishes, so
  no row can be left open.

`GET /api/skillRuns` filters by `skillId`, `status`, `trigger`, `from`/`to` and `limit` (capped at
1000), newest first. Read-only: a run is a record, not a resource, and there is deliberately no
cancel — a skill call is short and nothing observes it mid-flight.

## The three callers

| Caller | `trigger` | Where |
| --- | --- | --- |
| The panel's Test tab, or the Overview tab's Test run | `panel` | `POST /api/skills/:id/execute` |
| An agent calling the skill as a tool | `agent` | `agentTools/skillTools.ts` (with `agentId` and, for a chat run, `sessionId`) |
| A workflow's `skill` node | `workflow` | `routes/api/workflowRunner.ts` (with `workflowId`, `workflowRunId`, `nodeId`) |

The recorder is called **at the callers, not inside `executeHttpSkillRequest`**, because that function
is pure and has no idea what asked for the call. `POST /api/skills/:id/execute` dispatches on the
skill's own `executionType` and answers `{ kind, status, result }` — the panel's Test tab renders per
kind, and a skill that cannot run (an HTTP skill with no endpoint, a workflow skill naming a workflow
that does not exist) is refused **before** anything is recorded, so a misconfigured row cannot leave a
phantom run in the log.

## Versions

`SkillVersion` mirrors `WorkflowVersion`: one monotonic `versionNumber` per skill, starting at 1. It is
the **only** version counter — nothing stores a version on the `Skill` row, so the badge in the list
cannot disagree with the Versions tab.

- `POST /api/skills/:id/versions` — publish the current body. `GET /api/skills/:id/versions` — newest
  first. `POST /api/skills/:id/versions/:versionId/restore` — put one back.
- `GET /api/skillVersions` — **every** version, grouped by skill. One request serves both the badge in
  the list and the Versions tab; a per-row request would be an N+1 over a collection that stays small
  because publishing is deliberate.
- The snapshot is a `Pick` of `Skill` (`packages/shared/src/types/skillVersions.ts`), so a field added
  to the editable surface cannot silently stop being versioned. `source` is excluded on purpose:
  provenance is how the skill got here, not part of the body a restore rewrites.
- **A restore clears what the version never had.** `skillRestorePatch` returns a `Patch<Skill>` — the
  type that can say "explicitly `undefined`" — and the repository's merge drops the key, so restoring
  v1 of a skill that had no endpoint removes the endpoint it gained since.
- Versions are never pruned (a row exists only because somebody published one), and they are **not**
  created by saving. Saving edits; publishing snapshots.

## The editor, and why the wire clears fields with empty values

The editor is this panel's own lightbox — Overview / Definition / Test / Versions — and the shared
`QuickDrawer` delegates the `skill` kind to it, the fourth kind to do so (after Agents, Integrations
and Jobs).

`draftToPayload` has one rule worth knowing, because it is a wire constraint rather than a
preference:

> **A cleared field is sent as an empty value, never omitted.** `JSON.stringify` drops `undefined`, so
> `{ endpoint: undefined }` reaches the server as `{}` and the stored value survives. That is why the
> quick-create drawer's skill form could never clear an endpoint — the patch it built was silently
> empty. An empty string is a real value that the validator, `skillAvailability` and the executor all
> read as "not set", and a cleared JSON field is sent as `{}` rather than dropped.

The same function is **total**: an unparseable JSON blob becomes `{}` and is reported by
`draftProblem` instead of throwing, because the dirty marker calls it during render (the
`integrationPatch` lesson).

### Inputs

`inputsFromSkill` derives the input rows from `configSchema.properties`, and from the **keys of
`runInputDefaults`** when there is no schema — exactly the fallback the server's `buildToolParameters`
uses, so the form a user tests with and the tool schema an agent is handed cannot disagree about what
a skill takes. The Definition tab's table edits those rows and writes the schema back as JSON, which
stays the single source of truth; a schema that nests or uses `enum`/`anyOf` is shown raw instead,
because the table cannot round-trip it and silently discarding half a schema on save is worse than a
textarea.

## What the panel does not draw

- **No re-import button.** The Skills panel shows a **Defaults from the Studio** card when a bundle is
  present (`panels/skills/parts/DefaultsCard.tsx`): counts by outcome, the rows the bundle is managing,
  any file it refused to load, and the directory it read. It is a **read** of `GET /api/seed` — the
  reconciling pass is a boot step, so a "run it now" button would need a write endpoint and a decision
  about panels that are already open. With no bundle the card renders nothing at all.
- **No Marketplace tab.** There is no registry, no catalogue endpoint and no install source in this
  build. The old panel's tab held a hard-coded array of three skills whose "Install" button created
  *duplicates* of the seeded rows (including a duplicate `reddit.subreddit_top`). Import is the honest
  version of that idea, and it lives in the header.
- **No timeout, retry count or "confirm before running" switch.** `Skill` has none of those fields and
  the executor reads none of them; a control that writes nothing is the failure `docs/agents.md`
  documents for `TaskSchedule.agentId`.
- **No `Ctrl+Enter` "run".** The old panel bound it to "run the first enabled skill in the visible
  list", which fired a network call at whichever row happened to sort first. Running is the Test tab's
  button, where the inputs and the target are both visible.
- **No per-row delete on the row.** A row's checkbox, star and `⋯` menu are siblings of the name
  button, which is the only control on the row — nothing interactive nests inside a clickable row.

## History

The panel's **History** tab lists every recorded `SkillRun` newest first, with the skill name,
trigger, status, measured duration and when it ran. It is the evidence behind the KPI row, and it
pages **10 at a time**. The read is `GET /api/skillRuns` (limit 1000); there is no cancel, because
a skill call is short and nothing observes it mid-flight. A run whose skill has since been deleted
still renders: `skillName` is copied at run time.

## Categories

A category is not an entity: it exists because a skill uses it, so the Categories tab is a grouping
over the real rows with real counts and the runs recorded in the window. There is no "New category"
button, for the reason the Marketplace tab is absent. `categoryColour` hashes the name into a
six-colour palette rather than mapping known names, so a category the user invents gets a stable
colour with no table to maintain.
