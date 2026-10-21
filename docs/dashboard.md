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
| Sections (banner, header, KPI grid, chart, leaderboard, health, heatmap, reliability, resources, agents, today, activity, runs, drawer) | `.../dashboard/parts/**` |
| Refresh + hotkeys | `.../dashboard/hooks/{useDashboardRefresh,useDashboardHotkeys}.ts` |
| Summary + metrics queries | `apps/web/src/lib/queries/orchestration.ts` |
| Inbox counts / storage sources | `.../lib/queries/{inbox,storage}.ts` |
| Usage recorder + aggregation | `apps/server/src/services/usage/{usageRecorder,aggregateUsage}.ts` |
| Metrics route + summary | `apps/server/src/routes/api/dashboard.ts` |
| Range/window rule (shared) | `packages/shared/src/dashboardRange.ts` |
| Types | `packages/shared/src/types/{dashboard,usage}.ts` |
| Route | `/dashboard` (`routes/routePaths.ts`) |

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
| Cloud spend (est.) | Σ `WorkflowRun.costEstimate` in the window; local inference is `$0.00` |
| Workflow runs | Runs whose `startedAt` falls in the window |
| Workflow success % | Completed ÷ (completed + failed) |
| Active agents | `Agent.status` is `active` or `busy` |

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
| Banner | `executionMode` + real connected/total runtimes; action opens Servers |
| Header | Greeting, real counts, “vs previous period” switch, range pills, Refresh, Export CSV |
| KPI grid | Requests · Tokens · Throughput · Generation time · Workflow runs · Assets · Cloud spend · Active agents. Series-backed cards switch the chart metric; count cards navigate |
| Usage chart | Requests / Tokens / Compute / Assets stacked by modality, legend toggles, dashed previous line, accessible data table |
| Analyst insights | Deterministic signals (offline runtimes, failing workflow, overdue cards, failed requests, nothing loaded) with an optional on-device explanation |
| Model leaderboard | Requests, Tok/s, average latency, error rate and share per model; the name opens the drawer |
| Model drawer | The same figures plus “Open in Models” / “Chat with this model” (provider and model set together) |
| Runtime health | Current `/api/runtimes` status, endpoint, model count and VRAM when reported |
| Usage heatmap | Requests by local weekday × hour, with the real peak window |
| Workflow reliability | Success rate, runs and average duration per workflow |
| Resources & storage | Runtime VRAM, loaded models, existing storage sources, models per modality |
| Agents | Real status, model and skill count per agent |
| Today across your studio | Inbox unread, next calendar event, board deadlines, jobs, running workflows |
| Live activity | Newest activity rows, tone-coloured, 30-second polling |
| Recent runs | Filterable table with real durations (elapsed for in-flight runs) |

## Instrumentation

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
rounds report tokens only where the adapter exposes them.

## API

| Route | Purpose |
| --- | --- |
| `GET /api/dashboard/summary` | Counts, latest activity and recent runs; `runtimes.loaded` and `runtimes.byModality` were added for this panel |
| `GET /api/dashboard/metrics?range=7d&tzOffset=-300` | The analytics payload (`DashboardMetrics`) |

The metrics route validates the range (400 for anything else) and returns zeroed
series for a fresh install, with `usageSince` absent — which is what drives the
chart's “No usage recorded yet” state instead of a flat zero line.

## Not implemented (deliberate)

- **Token totals when a runtime does not report them.** The coverage caption is
  the honest alternative; no character-based estimate is used.
- **Runtime uptime history.** Only the current `/api/runtimes` state exists, so
  the health card shows that and says history is not recorded.
- **Machine-wide RAM / CPU / disk categories.** The server exposes none; the
  Resources card shows runtime VRAM, loaded models and storage sources only.
- **Agent task and success counts.** `Agent.runCount` is not maintained anywhere.
- **“Cloud cost avoided”.** Replaced by the real estimated cloud spend from run
  records; local inference is stated as `$0.00`.
- **WebSocket activity frames.** The activity feed polls every 30 seconds; there
  is no server push for it.
- **Historical usage before this build.** `usageSince` and the chart's empty
  state make that explicit.

## Tests

| Area | File |
| --- | --- |
| Range windows, labels, previous windows, bucket indices | `packages/shared/src/dashboardRange.test.ts` |
| Recorder, token mapping, failure recording | `apps/server/src/services/usage/usageRecorder.test.ts` |
| Aggregation (series, totals, previous, models, coverage, heatmap) | `apps/server/src/services/usage/aggregateUsage.test.ts` |
| Summary fields + metrics route | `apps/server/src/routes/api/dashboard.test.ts` |
| Adapter token reporting | `apps/server/src/adapters/{ollama,llamaCpp.load,unsloth,cloud/openai,cloud/anthropic}.test.ts` |
| KPI/chart/run/insight/CSV derivations | `apps/web/src/components/panels/dashboard/dashboardHelpers.test.ts` |
| Store persistence and filters | `apps/web/src/stores/dashboardStore.test.ts` |
| Panel wiring: banner, KPIs, chart, drawer, runs filter, insights, CSV, refresh, axe | `apps/web/src/components/panels/dashboard/DashboardPanel.test.tsx` |

```sh
npm test -w @lofiaistudio/shared -- src/dashboardRange.test.ts
npm test -w @lofiaistudio/server -- src/services/usage src/routes/api/dashboard.test.ts
npm test -w @lofiaistudio/web -- src/components/panels/dashboard src/stores/dashboardStore.test.ts
```

