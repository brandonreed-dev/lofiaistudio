# Activity

How the Activity panel reads the log, which figures are measured and which are
absent, and why the panel fetches one window and filters it in the browser.

## Where it lives

| Concern | File |
| --- | --- |
| Panel root | `apps/web/src/components/panels/activity/ActivityPanel.tsx` |
| Panel-local types | `.../activity/types.ts` |
| Type/status/preset catalogue | `.../activity/activityCatalog.ts` |
| Pure logic (windows, buckets, filters, facets, KPIs, percentiles, export rows) | `.../activity/activityHelpers.ts` |
| View state (range, density, live, filters, sort, zoom, selection) | `apps/web/src/stores/activityStore.ts` |
| Hotkeys (`/` `j` `k` `l` `1`–`4` `Esc`) | `.../activity/hooks/useActivityHotkeys.ts` |
| Sections (header, KPIs, presets, facets, chart, log, drawer, rail) | `.../activity/parts/**` |
| Query hook | `apps/web/src/lib/queries/orchestration.ts` (`useActivity`) |
| Export service | `apps/web/src/lib/services/activityExport.ts` |
| Shared KPI figures | `apps/web/src/components/ui/metrics.tsx` (`Sparkline`, `DeltaBadge`) |
| Shared type | `packages/shared/src/types/activity.ts` |
| API | `apps/server/src/routes/api/activity.ts` |
| Writer helper | `apps/server/src/routes/api/context.ts` (`addActivity`) |
| Usage → activity merge | `apps/server/src/services/activity/usageActivity.ts` |
| Route | `/activity` (`routes/routePaths.ts`), nav group **Workspace** |

## Two records, deliberately

The app keeps **two** observability records and they are not interchangeable:

| | `ActivityEvent` | `UsageEvent` |
| --- | --- | --- |
| Purpose | The human-facing log: “what happened”, with a title and a message | Structured measurement for the Dashboard |
| Written by | `addActivity` in each route | `measureUsage` / `recordUsage` |
| Fields | type, title, message, tone, status, duration, model, runtime, tokens, entity, trigger, error, cost | modality, operation, source, runtime, model, status, duration, tokens, units, cost |
| Read by | Activity panel (this log) | `GET /api/dashboard/metrics` |
| Retention | Not pruned | Pruned after `USAGE_RETENTION_DAYS` |

They share the same **measurement**, not the same row: `measureUsage` gained an
optional `onRecord` callback, and a generation route writes one activity event
from the row it just recorded. `durationMs`, `status`, `tokens`, `modelId`,
`runtime` and `error` therefore cannot disagree with the Dashboard — they are the
same numbers, recorded once.

There is **no correlation id** between the two collections, so the panel never
joins them by timestamp or model. A join would be a guess presented as a fact.

## What was wrong before

- `addActivity` rebuilt the event from an eight-field allow-list, silently
  dropping `cost`, `projectId`, `environment`, `attributes` and every field added
  here. That is why “Recorded cost” could never leave `$0.00` and the project /
  environment filters could never match.
- The panel sent `types` while the route reads `type`, then filtered chips
  (`text`, `image`, …) against event types (`runtime.text.completed`, …), so the
  chips matched nothing.
- The environment options were `environment.dev` while events store `dev`.
- A red icon was drawn for every tone except `green`, so a successful audio or
  video run looked like a failure.
- Two `useActivity` calls fetched the same data twice.

All five are fixed. The event types the server actually emits are pinned by
`activityCatalog.test.ts`, so a new event type renders with a derived label
instead of disappearing.

## Data model

`ActivityEvent` gained optional fields (`packages/shared/src/types/activity.ts`):

```ts
status?: 'success' | 'warning' | 'error' | 'info';
durationMs?: number;
modelId?: string;
runtime?: string;
tokens?: GenerationTokenUsage;   // prompt / completion / total, reported only
trigger?: WorkflowRun['trigger']; // 'manual' | 'schedule' | 'task'
error?: string;
```

**`tone` is not `status`.** Tone is a presentation colour; amber is used for a
*successful* 3D generation as well as a deletion. Status is explicit. Rows written
before this change have no status and the panel renders them as **unknown** —
never inferred from tone.

All fields are optional, so no migration is required. A legacy row shows `—` in
the duration, tokens and model columns and is counted separately in the status
facet.

## What each figure means

| Figure | Definition | Coverage rule |
| --- | --- | --- |
| Total events | Rows in the current window after filters | Always |
| Success rate | `status === 'success'` ÷ rows that carry a status | Caption “N of M report a status”; `—` when none do |
| Errors | `status === 'error'` | Of the filtered total |
| Duration p50 / p95 | Nearest-rank percentiles of `durationMs` | Caption “N of M measured”; `—` when none |
| Tokens processed | Σ reported completion tokens | Caption “N of M reported tokens”; `—` when none |
| Recorded cost | Σ `cost.amount` | `—` when no row recorded a cost (never `$0.00`) |

The previous window is the equal-length span immediately before the current one.
A delta needs a non-zero baseline: the badge shows `—`, not `∞`, when the
previous window had none.

The mock's “cloud cost avoided ≈ $X” is not carried over — it multiplied tokens by
a made-up $5/M. Local inference has no recorded cost, so the card says `—`.

## Ranges and buckets

| Range | Window | Buckets | Chart labels |
| --- | --- | --- | --- |
| 1h | last 60 min | 12 × 5 min | `HH:MM` |
| 24h | last 24 h | 24 × 1 h | `HH:MM` |
| 7d | last 7 days | 28 × 6 h | `M/D` |
| 30d | last 30 days | 30 × 1 day | `M/D` |

The window **start** is anchored when the range changes, when Refresh is pressed,
or when Live tail is toggled. The chart's end is the last successful fetch
(`query.dataUpdatedAt`), so polling extends the window without changing the cache
key. Zooming a bucket replaces the window with that bucket and shows a
`Window: … ✕` chip; Escape or the chip clears it.

## Filtering is client-side, over one window

The panel issues **one activity request** per range:

```
GET /api/activity?from=<anchor - range>&limit=1000
```

Search, presets, facets, sorting and paging all run over those rows. That is what
makes the facet counts, the chart and the log agree — three separate server
queries filtered three ways was the old panel's failure mode. A filter click
therefore costs no request, and the export is exactly what is on screen.

## The project scope replaces the old Project facet

The panel used to grow a **Project** facet once events started carrying attribution — a second, conditional
project filter beside the Studio-wide one. It is gone (from the rail, from `ActivityFilters`, from the
facet counts): the header's `ProjectScopeSelect` is the only project control, and the scoped event list is
what every derived figure reads.

Because the scope can hide rows that *exist*, the panel states the fraction: `ScopeCoverage` renders
*"Showing 8 of 20 in AI Clips. 12 of 20 predate project attribution and count as Internal — All projects
includes them."* — measured on the window before the cut, and only when a project is selected.

When the response is the 1,000-row cap, the log header says **“Showing the most
recent 1,000 of this window”**, so a truncated window cannot look complete.

Search grammar (all client-side):

| Token | Effect |
| --- | --- |
| `type:image` | Substring match on the event type |
| `status:error` | Exact status (`success`, `warning`, `error`, `info`) |
| `model:gemma` | Substring match on `modelId` |
| `>5s` | `durationMs >= 5000` |
| anything else | Free text over title, message, type, entity, model, runtime and error |

An unrecognised `status:` value stays in the free-text terms rather than silently
matching nothing.

Facets are counted **with their own facet skipped**: ticking “Text” does not
reduce every other type's count to zero, so the user can see what else is
available. Status includes an **Unknown** bucket for legacy rows.

## Sections

| Section | What it shows |
| --- | --- |
| Header | Range, search, Live tail, Export CSV/JSON; project/environment selects only when tagged rows exist |
| KPI grid | The six figures above, each with a coverage caption and a sparkline |
| Presets | All · Errors · Slow (>5 s, hidden without durations) · Workflows · Agents · Generative media |
| Facets | Type · Status · Model · Entity · Project · Environment, with counts and Clear all |
| Chart | Stacked bars by status or type, legend toggles, click-to-zoom, accessible data table |
| Event log | Sortable table, detailed/compact density, **10-row pages**, truncation and empty states |
| Detail drawer | Every recorded field, a measured-duration bar, raw JSON, Copy JSON, Open in …, Create task |
| Side rail | Latency histogram with p50/p90/p99, events by type, top errors, top models |

The log row's **Event cell is the button** that opens the drawer. The `<tr>` has
no click handler and is not a tab stop: a clickable row would announce the whole
grid as one control and swallow the cell semantics.

The type ring in the side rail is decorative (`aria-hidden`); the adjacent list
carries the labels and percentages.

## Live tail

`Live tail` sets `refetchInterval: 10_000` on the same query key. There is no
server push for activity (the Dashboard's feed makes the same trade at 30 s), and
the control says “polls every 10 s” rather than implying a stream. It is off by
default.

## Keyboard

| Key | Action |
| --- | --- |
| `/` | Focus search |
| `j` / `k` | Next / previous event in the visible list |
| `l` | Toggle Live tail |
| `1`–`4` | Range (1h · 24h · 7d · 30d) |
| `Esc` | Close the drawer, else clear the zoomed window |

Escape runs before the editable-target guard so it closes the drawer from the
search box; `/` is skipped while a field has focus.


## Server instrumentation

`measureUsage` gained `onRecord(event, result?)`, called once for a completed
**or** failed call. Generation routes write their activity row from it through
`withUsageFields`, so the fields stay consistent:

| Route | Status | Duration | Model/runtime | Tokens | Error |
| --- | --- | --- | --- | --- | --- |
| `POST /api/text/*` | ✓ | ✓ | ✓ | ✓ | ✓ |
| `POST /api/image/*` | ✓ | ✓ | ✓ | — | ✓ |
| `POST /api/video/*` | ✓ | ✓ | ✓ | — | ✓ |
| `POST /api/audio/*` (measured + legacy) | ✓ | ✓ | ✓ | — | ✓ |
| `POST /api/3d/*` | ✓ | ✓ | ✓ | — | ✓ |
| Workflow runs | ✓ | ✓ (completed/failed) | — | — | ✓ |
| Agent runs (chat, channel, room, schedule, manual) | ✓ | ✓ | ✓ | ✓ | ✓ |
| CRUD collections | ✓ (success/info/warning) | — | — | — | — |
| Downloads, imports, webhooks, seed | ✓ | — | — | — | — |

A generation failure now writes an **error** activity row. Before this, a 500 wrote
nothing, so “Errors” and “Top errors” could only ever show workflow failures.

**Agent work logs too.** `services/agents/agentRunRecorder` writes one row per
finished run (`agent.run.completed` / `.failed` / `.cancelled`) from the run's own
measurement — `durationMs`, `tokens`, `modelId`, `runtime` and `error` are the run
row's numbers, not a second clock. The row carries `entityType: 'agents'` and the
agent id, so the **Agents** preset (which matched nothing but workflow failures
before) now matches real agent work, and the drawer's “Open in Agents” works
through the existing entity map. See `docs/agents.md`.

Cloud-audio branches record `status` and `durationMs` from their own clock; a
failure *before* `recordUsage` runs is still unlogged. That gap is stated here
rather than papered over.

Project and environment tags are persisted correctly now, but **no route sets
them yet** — so the header selects and those facets stay hidden until an event
carries one.

## API

`GET /api/activity` — the log, newest first.

| Param | Meaning |
| --- | --- |
| `q` | Substring over title, message, type, entityType |
| `type` | Comma-separated exact types |
| `status` | Comma-separated statuses (matches only rows that carry one) |
| `modelId` | Substring match |
| `minDurationMs` | Minimum measured duration |
| `projectId`, `workspaceId`, `repoId`, `userId`, `environment` | Exact scope filters |
| `from`, `to` | Inclusive ISO bounds |
| `limit` | 1–1000, default 200 |

The panel sends only `from` and `limit`; the rest exist for API consumers and are
covered by the route tests.

## Not implemented (deliberate)

- **Trace / span breakdown.** No span data is recorded. With a measurement the
  drawer shows one “Measured duration” bar and says that no breakdown exists.
- **Prompt & response.** Never persisted (size and privacy).
- **Replay.** There is no replay endpoint; the button is absent rather than a
  toast that claims one.
- **Drag-to-brush zoom.** Pointer-only and unreachable by keyboard; clicking a
  bucket (or the data table's Zoom button) is the equivalent.
- **Server push for new events.** Live tail polls, and says so.
- **Cost when none was recorded.** The card shows `—`, not `$0.00`.
- **Inferring a status from tone.** Legacy rows are “unknown”.
- **Project/environment controls before any row is tagged.**

## Tests

| Area | File |
| --- | --- |
| Windows, buckets, search grammar, filters, skip-own facet counts, percentiles, KPIs, histogram, error/model grouping, sort, coverage, entity mapping | `apps/web/src/components/panels/activity/activityHelpers.test.ts` |
| Event-type catalogue, unknown fallback, entity → panel mapping, media set | `.../activity/activityCatalog.test.ts` |
| Panel wiring: KPIs, loading/error, search, facets, presets, sorting, drawer, create task, export, zoom, axe | `.../activity/ActivityPanel.test.tsx` |
| CSV quoting, JSON round-trip, download mime/filename | `apps/web/src/lib/services/activityExport.test.ts` |
| Route filters (including status/model/minDuration) | `apps/server/src/routes/api/activity.test.ts` |
| `addActivity` persists the whole record | `apps/server/src/routes/api/context.test.ts` |
| `onRecord` success/failure semantics | `apps/server/src/services/usage/usageRecorder.test.ts` |
| The usage → activity merge: the copied telemetry, an absent field staying absent, the measured value winning over the caller's | `apps/server/src/services/activity/usageActivity.test.ts` |
| The agent-run mapper: the outcome table, the trigger vocabulary, the blank-label fallback | `apps/server/src/services/activity/agentRunActivity.test.ts` |
| The skill-run mapper: the outcome table, the origin sentence, the trigger vocabulary | `apps/server/src/services/activity/skillRunActivity.test.ts` |

```sh
npm test -w @lofiaistudio/web -- src/components/panels/activity
npm test -w @lofiaistudio/web -- src/lib/services/activityExport.test.ts
npm test -w @lofiaistudio/server -- src/routes/api/activity.test.ts src/routes/api/context.test.ts
npm test -w @lofiaistudio/server -- src/services/usage/usageRecorder.test.ts
```

