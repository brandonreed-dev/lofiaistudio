# Dashboard

How the Dashboard measures usage, what each figure actually covers, and which
parts of the mock are deliberately absent.

## Where it lives

| Concern | File |
| --- | --- |
| Panel root | `apps/web/src/components/panels/dashboard/DashboardPanel.tsx` |
| View state (range, metric, compare, filters, drawer) | `apps/web/src/stores/dashboardStore.ts` |
| Pure derivations (KPIs, runs, reliability, insights, CSV) | `.../dashboard/dashboardHelpers.ts` |
| Palette / metric / range catalogs | `.../dashboard/dashboardCatalog.ts` |
| Sections (header, resources/today/activity row, KPI grid, chart, leaderboard, health, heatmap, reliability, agents, runs, drawer) | `.../dashboard/parts/**` |
| Refresh + hotkeys | `.../dashboard/hooks/{useDashboardRefresh,useDashboardHotkeys}.ts` |
| Summary + metrics queries | `apps/web/src/lib/queries/orchestration.ts` |
| Inbox counts / storage sources | `.../lib/queries/{inbox,storage}.ts` |
| Usage recorder + aggregation | `apps/server/src/services/usage/{usageRecorder,aggregateUsage}.ts` |
| Metrics route + summary | `apps/server/src/routes/api/dashboard.ts` |
| Range/window rule (shared) | `packages/shared/src/dashboardRange.ts` |
| Types | `packages/shared/src/types/{dashboard,usage}.ts` |
| Route | `/dashboard` (`routes/routePaths.ts`) |

## The project scope

The page's figures are **server aggregates**, so the scope is a request parameter
(`/api/dashboard/summary?project=<id>`, `/api/dashboard/metrics?project=<id>`) rather than a client-side
filter: totalling a subset is not the same as filtering a total, and only the server can do the former.

| Scoped | Studio-wide |
| --- | --- |
| every `usageEvents` aggregate (KPI grid, chart, heatmap, model leaderboard, token coverage) | the runtimes: a process belongs to the machine, not to a project |
| every row-based count in `/summary` (agents, workflows, skills, jobs, activity, recent runs) | — |

`/metrics` answers a `scope` block beside the figures — `{ project, total, inScope, unattributed }` — which
is what `ScopeCoverage` renders as *"Showing 12 of 40 in LoFi AI Studio. 3 of 40 predate project
attribution and count as Internal."* Rows written before scoping existed are not missing; they are
`Internal`, and All projects still shows them.

The query keys include the project, so a scoped read is never served from the studio-wide cache entry (the
Servers panel calls the same `useDashboardMetrics` hook without a scope).

## What is measured

Every generation request writes one `UsageEvent` to the `usageEvents` collection
(see *Instrumentation* below). The event records the modality, operation,
source, runtime, model, status, wall-clock duration and produced units; token
counts are recorded **only when the runtime reports them**. The Dashboard never
estimates a missing count and never renders it as zero.

| Figure | Definition |
| --- | --- |
| Requests | One per usage event, completed or failed |
| Errors | The failed subset |
| Generation time | Σ `durationMs` (wall-clock time inside the call) |
| Assets | Σ produced units (images, audio clips, video clips, 3D files); text responses are not assets |
| Tokens | Σ **reported** completion tokens |
| Throughput | Σ reported completion tokens ÷ Σ the same events' generation seconds |
| Workflow runs | Runs whose `startedAt` falls in the window |
| Workflow success % | Completed ÷ (completed + failed) |
| Active agents | `Agent.status` is `active` or `busy` |
| Agent tasks | Recorded agent runs (`agentRuns`) whose `startedAt` falls in the window; success rate divides by completed + failed only, so a cancellation neither flatters nor hides (`docs/agents.md`) |

**Cloud spend is not in the row.** The card summed `WorkflowRun.costEstimate`,
which is `$0.00` on a local-first install — a figure with no information in it — so
it was retired. The sums are still derivable from the run records, so the card can
return the day a cloud node is priced; `dashboardHelpers.test.ts` pins the eight
cards that are there.

### Token coverage is part of the number

Runtimes differ in what they expose:

| Runtime | Prompt tokens | Completion tokens |
| --- | --- | --- |
| Ollama | `prompt_eval_count` | `eval_count` |
| llama.cpp (built-in) | — (chat-template tokens make a tokenize count approximate) | exact, counted from `chunk.tokens` |
| Unsloth | `usage`/`timings` when returned | same |
| OpenAI-compatible cloud | `usage` | `usage` (streaming asks for `include_usage`) |
| Anthropic | `message_start.usage` | `message_delta.usage` |

The token KPI and the Tokens chart tab therefore carry
*“Reported by N of M text runtimes · X% of requests”*. A model whose runtime
reported nothing shows `—` in the leaderboard's Tok/s column and sorts last.

## Ranges and buckets

`packages/shared/src/dashboardRange.ts` is the single rule used by both the
server aggregation and the web panel:

| Range | Buckets | Previous window |
| --- | --- | --- |
| Today | 24 hourly buckets from local midnight | yesterday's same elapsed span |
| 7d | 7 local days | the 7 days before |
| 30d | 30 local days | the 30 days before |
| 90d | 30 three-day buckets | the 90 days before |

The browser sends its `tzOffset`; local-day boundaries are derived from shifted
UTC date parts, so a DST change cannot silently move an event into the previous
day. The comparison line and every KPI delta use the previous window.

## The sections

| Section | What it shows |
| --- | --- |
| Top row | Resources & storage · Today across your studio · Live activity — the three cards the UX pass moved above the KPI grid. **The local-first banner is not mounted**: this row replaced it, so the execution-mode claim is no longer rendered here (`parts/DashboardBanner.tsx` is kept for the layout it draws) |
| Header | Greeting, real counts, “vs previous period” switch, range pills, Refresh, Export CSV |
| KPI grid | Requests · Tokens · Throughput · Generation time · Workflow runs · Assets · Active agents · Agent tasks. Series-backed cards switch the chart metric; count cards navigate |
| Usage chart | Requests / Tokens / Compute / Assets stacked by modality, legend toggles, dashed previous line, accessible data table |
| Analyst insights | Deterministic signals (offline runtimes, failing workflow, overdue cards, failed requests, nothing loaded) with an optional on-device explanation |
| Model leaderboard | Requests, Tok/s, average latency, error rate and share per model; the name opens the drawer |
| Model drawer | The same figures plus “Open in Models” / “Chat with this model” (provider and model set together) |
| Runtime health | Current `/api/runtimes` status, endpoint, model count and VRAM when reported |
| Usage heatmap | Requests by local weekday × hour, with the real peak window |
| Workflow reliability | Success rate, runs and average duration per workflow |
| Resources & storage | Machine RAM/CPU/data-drive space and **System VRAM** from `/api/system/resources`; loaded models, storage sources, models per modality |
| Agents | Real status, model and skill count per agent, plus its newest recorded run (`agentRuns`); the header reads “N running now” when a run is in flight |
| Today across your studio | Inbox unread (the shared 30-second summary query the sidebar's Inbox badge also reads), next calendar event, board deadlines, jobs, running workflows |
| Live activity | Newest activity rows, tone-coloured, 30-second polling |
| Recent runs | Filterable table with real durations (elapsed for in-flight runs) |

## Instrumentation

The same measurement also feeds the Activity log: `measureUsage`'s optional
`onRecord` callback lets the generation route write one `ActivityEvent` from the
row it just recorded, so the log's `durationMs`, `status`, `tokens`, `modelId` and
`runtime` are the Dashboard's numbers rather than a second clock. See
`docs/activity.md`. The activity log itself is **not** aggregated here — it has no
pruning and no per-model rollups.

| Entry point | `source` | Tokens |
| --- | --- | --- |
| `POST /api/text/*` | `api` | via `StudioResponse.usage` |
| `POST /api/responses` | `api` | via `StudioResponse.usage` |
| `POST /api/image/*` | `api` | — (units = images) |
| `POST /api/audio/*` (current + legacy) | `api` | — (units = 1) |
| `POST /api/video/*` | `api` | — (units = 1) |
| `POST /api/3d/*` | `api` | — (units = meshes) |
| Workflow model nodes | `workflow` | text node listener |
| WebSocket chat | `chat` | listener |
| Group chat turns | `chat` | listener |
| Channel replies | `channel` | listener |
| Inbox AI (summarize/classify/replies/style/translate) | `inbox` | listener |
| Chat session summarize | `api` | listener |

A failed attempt is recorded too, with its duration and error, so the error rate
and the compute figure include work that did not finish. Tool-calling agent
rounds sum the counts Ollama reports across every round, because one reply can
be several model calls; a runtime that reports nothing leaves the field absent.

## API

| Route | Purpose |
| --- | --- |
| `GET /api/dashboard/summary` | Counts, latest activity and recent runs; `runtimes.loaded` and `runtimes.byModality` were added for this panel, and `agents.running`/`runs24h`/`recentRuns` for the Agents card |
| `GET /api/dashboard/metrics?range=7d&tzOffset=-300` | The analytics payload (`DashboardMetrics`), including the `agents` block from `aggregateAgentRuns` |
| `GET /api/system/resources` | Host RAM, CPU (cores, model, busy share), and free/used space on the data drive |

The metrics route validates the range (400 for anything else) and returns zeroed
series for a fresh install, with `usageSince` absent — which is what drives the
chart's “No usage recorded yet” state instead of a flat zero line.

The system route samples CPU counters 100 ms apart, so its `usagePercent` is the
busy share of that window, not an average since boot. `disk` is omitted when
`statfs` cannot answer (the media directory itself is resolved to its nearest
existing parent), and `cpu.usagePercent` is omitted when the counters did not
move — the card then leaves those rows out instead of drawing a 0%.

## Retention

`usageEvents` grows with every request and nothing else deletes from it, so it is
pruned at boot and once a day afterwards: rows older than
`USAGE_RETENTION_DAYS` (default **180**) are dropped. Six months covers the
longest Dashboard range (90 days) and its comparison window while keeping the
local store bounded. The retention path keeps a row whose timestamp cannot be
parsed, and the prune does not rewrite the collection when nothing is old enough.

## Not implemented (deliberate)

- **Token totals when a runtime does not report them.** The coverage caption is
  the honest alternative; no character-based estimate is used.
- **Runtime uptime history.** Only the current `/api/runtimes` state exists, so
  the health card shows that and says history is not recorded.
- **Agent task and success counts from `Agent.runCount`.** That field is still
  not maintained — but agent work is now *measured*, in the `agentRuns`
  collection (see `docs/agents.md`), which is where the **Agent tasks** card and
  the Agents card's run figures come from.
- **“Cloud cost avoided”, and the cloud-spend card that replaced it.** The mock
  multiplied tokens by a made-up $5/M. The card that replaced it summed the real
  `WorkflowRun.costEstimate` and read `$0.00` on a local-first install, so it was
  retired from the row as well; the sums remain derivable from the run records.
- **WebSocket activity frames.** The activity feed polls every 30 seconds; there
  is no server push for it.
- **Historical usage before this build.** `usageSince` and the chart's empty
  state make that explicit.

## Tests

| Area | File |
| --- | --- |
| Range windows, labels, previous windows, bucket indices | `packages/shared/src/dashboardRange.test.ts` |
| Recorder, token mapping, failure recording | `apps/server/src/services/usage/usageRecorder.test.ts` |
| Tool-round token summation | `apps/server/src/agentTools/runner.test.ts` |
| Retention split, prune, boot/day timer | `apps/server/src/services/usage/usageRetention.test.ts` |
| Aggregation (series, totals, previous, models, coverage, heatmap) | `apps/server/src/services/usage/aggregateUsage.test.ts` |
| Summary fields + metrics route | `apps/server/src/routes/api/dashboard.test.ts` |
| System readings (CPU/memory/disk) + route | `apps/server/src/services/systemResources.test.ts`, `apps/server/src/routes/api/system.test.ts`, `apps/server/src/app.test.ts` |
| Adapter token reporting | `apps/server/src/adapters/{ollama,llamaCpp.load,unsloth,cloud/openai,cloud/anthropic}.test.ts` |
| KPI/chart/run/insight/CSV derivations | `apps/web/src/components/panels/dashboard/dashboardHelpers.test.ts` |
| Store persistence and filters | `apps/web/src/stores/dashboardStore.test.ts` |
| System-resource query hook | `apps/web/src/lib/queries/system.test.tsx` |
| Panel wiring: banner, KPIs, chart, drawer, runs filter, insights, CSV, refresh, axe | `apps/web/src/components/panels/dashboard/DashboardPanel.test.tsx` |

```sh
npm test -w @lofiaistudio/shared -- src/dashboardRange.test.ts
npm test -w @lofiaistudio/server -- src/services/usage src/services/systemResources.test.ts src/routes/api/dashboard.test.ts src/routes/api/system.test.ts src/agentTools/runner.test.ts
npm test -w @lofiaistudio/web -- src/components/panels/dashboard src/stores/dashboardStore.test.ts src/lib/queries/system.test.tsx
```

