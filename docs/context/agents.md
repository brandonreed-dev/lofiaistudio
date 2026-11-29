# Agents

How the Agents panel reports what agents actually did, why the figures come from a
recorded run log rather than from a counter, and which parts of the design are
deliberately absent.

## Where it lives

| Concern | File |
| --- | --- |
| Panel root | `apps/web/src/components/panels/agents/AgentsPanel.tsx` |
| Panel-local types | `.../agents/types.ts` |
| Status / sort / template catalogue | `.../agents/agentCatalog.ts` |
| Pure logic (counts, filters, sort, run stats, associations, KPIs) | `.../agents/agentHelpers.ts` |
| Editor draft ↔ payload, dirty compare, templates, scroll-spy | `.../agents/agentEditorHelpers.ts` |
| Runs window (one read, both windows) | `.../agents/hooks/useAgentRunsWindow.ts` |
| "Wired to" lookups | `.../agents/hooks/useAgentAssociations.ts` |
| The one write surface | `.../agents/hooks/useAgentActions.ts` |
| The editor's draft state (save, dirty, discard) | `.../agents/hooks/useAgentEditorDraft.ts` |
| Editor model options + "Improve with local model" | `.../agents/hooks/useAgentEditor{Models,PromptImprove}.ts` |
| The editor lightbox (Overview · Configure · Runs) | `.../agents/parts/lightbox/AgentLightbox.tsx` |
| Keyboard (`/` search, `n` new, Esc) | `.../agents/hooks/useAgentHotkeys.ts` |
| View state (layout + filters) | `apps/web/src/stores/agentsStore.ts` |
| Run query | `apps/web/src/lib/queries/agentRuns.ts` |
| Run service (the manual run) | `apps/web/src/lib/services/agentService.ts` |
| Craft app catalogue (shared with Integrations) | `apps/web/src/lib/queries/craft.ts` |
| Shared types | `packages/shared/src/types/{agents,agentRuns}.ts` |
| The recorder | `apps/server/src/services/agents/agentRunRecorder.ts` |
| Retention + orphan sweep | `apps/server/src/services/agents/agentRunRetention.ts` |
| One agent task | `apps/server/src/services/agents/agentTaskRunner.ts` |
| Activity row from a run | `apps/server/src/services/activity/agentRunActivity.ts` |
| Dashboard aggregation | `apps/server/src/services/agents/aggregateAgentRuns.ts` |
| Routes | `apps/server/src/routes/api/{agents,agentRuns}.ts` |
| Route | `/agents` (`routes/routePaths.ts`), nav group **Manage** |

## Two records again, and why

The panel used to have no measurement at all. Every figure in the redesign —
tasks completed, success rate, average time, tokens, a per-agent series, a run
history — was read from `Agent.runCount`, which **nothing ever maintained**: the
seed set it to `0` and only the old panel's own optimistic `PUT` moved it.
`docs/dashboard.md` said so in as many words.

So the app now keeps a second measurement alongside `ActivityEvent` and
`UsageEvent`:

| | `UsageEvent` | `AgentRun` |
| --- | --- | --- |
| Measures | a **generation request** | an **agent doing work** |
| Written by | `measureUsage` in a generation route | `services/agents/agentRunRecorder` |
| One row per | request | run (which may be several model rounds plus tool calls) |
| Read by | the Dashboard's usage metrics | the Agents panel, the Dashboard's agent block |
| Retention | `USAGE_RETENTION_DAYS` (180) | `AGENT_RUN_RETENTION_DAYS` (90) |

They are not interchangeable, and the run record is **not** derived from the
usage record: a channel reply writes one usage row and one run row *from the same
measurement* (the run's `durationMs`/`tokens` are the usage row's numbers), but a
run that never reached a model — an agent with no model, a cancelled start — is a
run with no usage row at all.

`Agent.runCount` is left in place and unused. The run collection is the single
source of truth, so no counter can drift.

## Data model

```ts
type AgentRunTrigger = 'chat' | 'channel' | 'room' | 'schedule' | 'manual' | 'workflow';
type AgentRunStatus = 'running' | 'completed' | 'failed' | 'cancelled';

interface AgentRun {
  id: string;
  agentId: string;
  label: string;            // what it was asked — the message, the task name
  trigger: AgentRunTrigger;
  status: AgentRunStatus;
  modelId: string;
  runtime?: string;
  toolsEnabled?: boolean;   // whether the turn's runtime could answer a tool round; see below
  sessionId? / channelId? / roomId? / scheduleId?: string;
  // `trigger: 'workflow'` — the `agent.ref` node that asked, so the two records point at each other
  workflowId? / workflowRunId? / nodeId?: string;
  startedAt: string;
  completedAt?: string;
  durationMs?: number;
  rounds?: number;          // model rounds completed — a real step count
  tokens?: GenerationTokenUsage; // summed over rounds; absent means "not reported"
  error?: string;           // why it failed, or why it was cancelled
}
```

`Agent` gained two optional fields, stamped by the recorder: `lastRunAt` and
`lastRunStatus`. They are a *convenience index* over the run collection (the
card's "Active …" line, the "recently active" sort) — not a second source of
truth, and a failure to stamp them never fails a run.

## Where runs come from

Every surface that already did agent work now records one run. Nothing new was
invented for the panel:

| Surface | Trigger | What is recorded |
| --- | --- | --- |
| Chat with an agent (`websocket/chatHandler`) | `chat` | rounds, summed tokens, session id; a client Stop records `cancelled` |
| Channel reply (`services/channels/channelAgentRunner`) | `channel` | closed from the **same** `measureUsage` row, so the two agree exactly |
| Group-chat turn (`groupChatOrchestrator`) | `room` | one run per agent turn, with the room id and the runtime that turn actually used |
| `POST /api/agents/:id/run` | `manual` | the panel's ▶ Run |
| A cron schedule that names an agent | `schedule` | `TaskSchedule.agentId` — see below |

**A schedule now runs its agent.** `TaskSchedule.agentId` was stored, editable in
the Jobs drawer, and *never consulted*: the scheduler required a `workflowId` and
ignored the agent field entirely, so "an agent on a schedule" was a setting with
no effect. The tick's due-filter now accepts a task with **either** a workflow or
an agent, and `POST /api/taskSchedules/:id/run` runs whichever it names.

**Tools need a runtime that can answer a tool round.** The loop (`runAgentToolChat`) depends on
`ToolCapableAdapter` (`adapters/base.ts`), and a target gets tools when `asToolCapable(adapter)` returns
something: a capability probe, exactly like `asChatCapable` and `asEmbedCapable`. There is no
`allowTools` flag any more — the flag could claim a capability the object beside it did not have, and a
resolver (the room's) could say yes about a runtime that says no.

The table, and `adapters/toolCapability.test.ts` pins it:

| Adapter | Tools |
| --- | --- |
| `OllamaAdapter` | yes |
| `OpenAICompatibleAdapter` (LM Studio, `llama.cpp --server`, vLLM) | yes |
| `UnslothAdapter` | yes (its surface is OpenAI-shaped, with its own sampling knobs kept) |
| `openai`, `deepseek`, `openrouter`, `cline`, `opencode`, `together` | yes — inherited from the shared cloud base |
| `AnthropicAdapter` | **yes**: translates `tool_use` / `tool_result` blocks and merges consecutive results |
| `LlamaCppAdapter` (in-process) | **yes**: its function grammar captures the call and aborts before the engine runs it |

An agent whose model lives on a runtime in the last two rows answers *without* its skills and workflows,
recorded as `toolsEnabled: false` so the panel says so rather than implying the tools ran.

The loop speaks `ToolRoundMessage` (camelCase `toolCalls` / `name`), not a provider's spelling: each
adapter translates to and from its own wire format (`toOllamaMessage`, `openAiToolMessages`), which is
what lets seven runtimes share one loop.

**A cloud tool round carries more than the conversation.** The provider receives the agent's skill and
workflow *definitions* — names, descriptions and argument schemas — on every round, because that is what
a function-calling request is. The dock's context strip already names the provider it sends to
("Sent to OpenAI"); this is the part of that disclosure the agents domain adds.

**Every tool call is reported.** `runAgentToolChat` gained an `onTool` seam — `started` before a call
runs, `completed`/`failed` with a measured duration after — which the socket forwards as
`tool_call` / `tool_result` frames and the web persists onto the message. It carries **no arguments**: a
skill input can be a mailbox body, and these are stored. A listener that throws cannot fail the reply.

**A write is held until a human says so — and an unattended run cannot write at all.** `toolPolicy.ts`
decides what needs asking (management mutations, `STUDIO_OPERATIONS[op].writes`, `method !== 'GET'`,
every workflow); the socket answers through `websocket/toolApprovals.ts`, and a missing approver, a
refusal, a timeout, a closed socket or a Stop is a **no**. That covers the natural-language interceptor
too: `managementIntentToolName` is a dry run of `handleUserMgmtIntent`, so "create skill X" cannot write
behind the loop's back.

The consequence for this domain: a **room turn, a schedule or a task** supplies no approver, so its
held calls are skipped ("This run has nothing to ask") and only reads run. That is the gate working, not
a regression — an unattended mutation is exactly what it exists to prevent. The turn still records
`toolsEnabled: true` (the tools were available) and the skip lands in the Activity log as
`agent.approval.skipped`, because a completed run with an `error` would read as a failure.

**A room is not tied to one runtime.** Each turn resolves its own agent's model
through the same registry a chat turn uses, so a group conversation can mix
llama.cpp, Unsloth and a cloud provider. `toolsEnabled` is decided per turn: only a
turn whose runtime can answer the tool round gets the tools, and the rest record
`false` — the rule above, applied one turn at a time. A turn whose model cannot be
resolved at all still records a **failed** run (with no runtime to name), so the
attempt appears in the panel instead of vanishing. An empty room is refused before
it starts.

## What each figure means

| Figure | Definition | Coverage rule |
| --- | --- | --- |
| Agents online | `status !== 'disabled'` | always |
| Agent tasks | runs in the window | always |
| Success rate | `completed ÷ (completed + failed)` | `—` when nothing finished |
| Average time | mean `durationMs` | caption "measured N of M"; `—` when none |
| Tokens used | Σ **reported** completion tokens | caption "reported by N of M runs"; `—` when none |
| Scheduled runs | enabled schedules that name an agent | a count of links, so `0` is real |
| Card counts | board cards / schedules / channels | real zeros — nothing references the agent |

Three rules the panel keeps:

- **A cancellation is not a failure.** It is excluded from the success rate's
  denominator so pressing Stop cannot flatter a quality figure — and it stays in
  the total so it cannot be hidden either.
- **A figure with no measurement is not zero.** A run that reported no duration
  does not drag an average toward zero; it is left out and counted in the caption.
- **A count of links is a real zero.** "0 schedules" means nothing names this
  agent, which is a fact. The two kinds of zero are different, and the panel
  renders them differently.
- **A partial row is a valid row.** Rows are written by several paths and predate
  some fields: a project created by the quick-create drawer has **no `nodes`**
  (the Projects panel already reads it as `project.nodes ?? []`), a group room
  persisted by an older build may have no `agentIds`, an agent imported from JSON
  may have no `skillIds`, and a row's `status` can be outside the union. Every
  read of a list or a table entry tolerates an absent value — the panel shows a
  zero, or the raw value, rather than taking the whole view down. This is not
  hypothetical: reading `project.nodes.some(…)` crashed the panel with
  *"Cannot read properties of undefined (reading 'some')"*.

The mock's `≈ $X saved` multiplier is not carried over: local inference records no
cost, so it could only be invented (`docs/dashboard.md` made the same call).

## The roster

- **Status tabs** are the five stored statuses with live counts — active and busy
  are *not* merged, because "busy" is a stored flag a user set, not a measurement.
- **Sort** offers only real fields (name, recently active, status, model). The
  mock's "most tasks" and "success rate" sorts are absent: a run count is a
  per-window measurement, not a stored field to sort a roster by.
- **Search** covers name, role, model, system prompt and tags; **starred** filters as the mock's did.
- **The project is not a roster filter any more.** It is the Studio-wide scope
  (`projectScopeStore`, rendered by the shared `ProjectScopeSelect`), so choosing a project here
  narrows the roster, its status tabs, the working-now list, the chart and the KPIs — and switches the
  same project for every other panel. An agent with no project attribution resolves to **Internal**
  (strict isolation), which is where JAYNE and anything the quick-create drawer made appear.
- **Cards** show the model, project, voice models and one chip per attached skill
  category — the tool set the runner will actually expose. The mock's 🧠 *memory*
  chip is gone: an agent has no memory field, so the chip would have been a claim.
- **Card menu**: Duplicate (a real copy, starting `idle`), Enable/Disable (a real
  write), Export JSON (the agent's own record) and Delete — whose confirmation
  spells out that nothing cascades, instead of the mock's claim that "its memory,
  triggers and run history will be removed".
- **The name is the button** that opens the editor on Overview; the card itself is
  not a click target, so no control nests inside another (the Models/Tasks rule).
  The card's **Edit** button opens the same lightbox on Configure. The card, list
  and Overview no longer carry a **Run** button: the manual run endpoint remains
  for schedules and API callers, but the UI's work paths are Chat and a board card.
  **Status is a label**, not a four-way setting: the editor offers only
  *Available* (stored `active`) and *Disabled*, and a running run is shown as
  **Busy** by the working-now row. Legacy `idle`/`busy` rows still render their
  label but are never written by the editor. The voice pickers list every installed
  TTS/STT model (Qwen3, transformers.js and llama.cpp), not Qwen3 alone.

## Working now, and Stop

"Working now" lists rows with `status: 'running'` — written when the work started
and closed when it ended — so the list is a fact rather than a stored flag.

Progress is the tool loop's **real round count** where the run reports one, and
absent otherwise: a single-shot run has no steps, so no percentage is invented for
it. The row shows a live elapsed clock instead, which is the one thing that is
genuinely observable.

**Stop is a real abort.** The recorder holds an `AbortController` per running run;
`POST /api/agentRuns/:id/cancel` aborts it, which rejects the adapter's in-flight
request, and the run is recorded `cancelled`. The abort reaches `fetch` because the
Ollama adapter's `postInit` now attaches the signal — the `ChatCapableAdapter.chat`
interface had declared an optional `signal` for a while, but nothing consumed it,
so a Stop used to cancel a promise nobody was listening to while the runtime kept
generating.

A run this process is no longer holding is closed at boot as `failed` ("the server
restarted while this run was in flight"), so a `running` row cannot sit open for
ever.

## Editor: the panel's own lightbox

Configure is the mock's **1080×760 lightbox**, owned by this panel — the one
redesign that deliberately does *not* go through the shared quick-create drawer.
The drawer still serves the other five kinds (`openDrawer('workflow'|'skill'|
'job'|'project'|'integration')`), and `QuickDrawer` delegates the `'agent'` kind to
`parts/lightbox/AgentLightbox.tsx`, so every existing entry point keeps working
without knowing which shell it gets.

Three tabs, because the mock's three tabs are all real now that runs are recorded:

| Tab | Content |
| --- | --- |
| **Overview** | The four measured figures, the 7-day sparkline, the five most recent runs, and Chat / Run a task / Configure |
| **Configure** | Seven sections — Identity · Brain · Voice · Skills & workflows · Integrations · Permissions · Triggers — with a section nav, a live preview of the draft, and the footer's Duplicate / Delete / Unsaved / Cancel / Save. Identity's avatar is chosen with `AgentAvatarPicker`: browse the Storage sources' images (including subfolders), upload into an `avatars` folder, paste a URL, or clear it. The picker uses the server's `mediaUrl`, so it never points at a file the static mount cannot serve |
| **Runs** | Every run in the window as a table (status, trigger, duration, when), with Stop on a running one |

**The draft is the only writable state.** The shared drawer submitted a `FormData`
and read it back in a payload builder; the editor keeps the form in
`useAgentEditorDraft` instead, because the live preview, the `● Unsaved changes`
marker, `Ctrl+S` and the discard guard all need it in hand. The conversions are pure
functions in `agentEditorHelpers.ts`, so the payload is unit-tested rather than
implied by the markup.

**Brain's Context length** slider sets `Agent.contextLength` (4,096–262,144 tokens, or Auto). The chat
handler writes it into `params.contextLength` for that agent's turns — overriding the Chat panel's
Parameters value — and the bundled llama-cpp engine resizes its context window in place to honour it,
clamped to the model's declared `<arch>.context_length`. `null`/Auto is written explicitly so an
update can clear a previously configured window rather than keeping it for ever.

**Two fields the drawer got wrong are fixed here:**

- **`projectRead` / `projectWrite` survive a save.** The drawer's payload builder
  returned four of the six `AgentCapabilities` flags, and an update merges
  `{ ...existing, ...patch }` — so the patch's `capabilities` object *replaced* the
  stored one and silently erased an agent's project access the moment anyone edited
  it. The runner reads those flags (`agentTools/projectTools.ts`), so this was a real
  loss of function, not a cosmetic one. All six are now written, and the Permissions
  section offers all six.
- **`skillIds` is read defensively.** The old form called `agent?.skillIds.includes(…)`,
  the same unguarded-array shape that crashed the roster; the picker reads `?? []`.

**The agent's project is a select, plus a global flag** (`P-3`). The field used to be free text, so an agent
created inside a project carried only a *name* and no `projectId` — invisible to every scope filter. It is now:

| Control | Writes |
| --- | --- |
| **Project** (`<Select>` over the real `projects` list) | `projectId` **and** the name, so the card, the search and every legacy reader keep working |
| **Visible in every project (global)** | `scope: 'global'` — and `scope: 'project'` when unchecked, on **every** save |

That last point is the subtle one: a `PUT` merges, so a key left out would leave a once-global agent global
for ever — a setting that cannot be turned off. A row stored before scoping has its **name resolved** to an id
when the select renders, so opening it cannot silently re-file it on the next save; a **new** draft starts in
the current scope (`useProjectScope().createProjectId`), so an agent created under a project does not vanish
from the list it was created in.

**Subagents are a per-agent allow-list too.** `Agent.subagentIds` is written by the Configure →
Integrations section, and the chat handler passes the enabled ones to the tool loop. The
`_subagent_run` call requires approval and dispatches through the normal agent-run route, so a
delegated task records its own run and uses its own model/skills.

**Generic MCP servers are a separate host.** Enabled rows in `mcpServers` are spawned by
`services/mcp/mcpHost.ts` and offered to the tool loop as `mcp_<server>_<tool>`; approval follows
the same annotation rules as Craft (an unannotated MCP tool is a write). `Agent.mcpServerIds` is
the per-agent grant; absent keeps the legacy "every enabled server", `[]` means none. The host now
carries a failed server's reason back to the turn instead of only logging it, and
`GET /api/mcp/servers/status` is the editor's live status read. The chat handler loads the host
lazily, so a chat with no MCP servers never touches it.

**ArtCraft/MCP access is a per-agent allow-list.** `Agent.craftAppIds` and `Agent.mcpServerIds`
are written by the Configure tab's **Integrations** section, which reads the same `useCraftApps`
and `useMcpServers` queries as the Integrations panel. The checkbox is disabled when the app or
server is not installed/enabled, and the row says why. The chat runner intersects the Craft grant
with `craftRegistry.agentApps()` through `craftAppsForAgent`; an absent list keeps the legacy
behaviour (every ready app), while `[]` means none. An **explicit** Craft grant is opened on the
agent's first turn (`craftAccessForAgent(..., { ensure: true })`), so a session that idle-closed
does not make the app disappear; a legacy absent list is never auto-spawned. A read-only app
contributes only its reading tools. The capability prompt names both ready and unavailable
integrations, so the agent can say *why* WordCraft is not usable instead of denying it exists.
`AgentDraft` carries `craftAppIdsUnset` / `mcpServerIdsUnset`, so an untouched legacy row omits the
field on save rather than writing `[]` and silently revoking access.

**What stays read-only, and says so.** An agent has no stored trigger or tool
fields, so **Triggers** reports the real wiring (board cards, schedules, channels,
group rooms, `agent.ref` references) rather than drawing switches that would write
nothing, and **Studio tools** shows the categories of the skills the draft selects —
which is exactly what the runner turns into tools. Email and webhook triggers are
named as not implemented. **Brain** has no "persistent memory" toggle for the same
reason: there is no memory field. **Voice** has no preview button, because a sample
would need an installed TTS runtime.

**"✦ Improve with local model" is real.** It rewrites the system prompt through
`completeText` against the shared text model (`modelStore.selectedModel.text` +
`chatStore.parameters`), the same request the Image panel's Enhance uses, and the
button is disabled with a reason when no text model is selected.

**The starter personas live in the lightbox's picker.** Picking one fills the draft
and drops into Configure — a template is a starting point, not a committed record —
so a new agent is no longer created before you have seen it. The roster's empty state
points at the same picker rather than keeping a second copy of the six cards.

**One tab, one agent.** Which agent and which tab are open live in the orchestration
slice (`drawerKind` / `drawerEntityId` / `drawerTab`), so a card click
(`openDrawer('agent', id, 'overview')`), the Edit button
(`openDrawer('agent', id, 'configure')`), the header's *Add new agent*
(`openDrawer('agent')` → the picker) and the command palette all open the same
surface. The panel itself holds no editor state.

## Keyboard

| Key | Action |
| --- | --- |
| `/` | focus the roster search |
| `n` | open the create lightbox (on the template picker) |
| `Ctrl/Cmd+S` | save the open editor (works while typing in the form) |
| `Esc` | close the editor — asking before it discards unsaved edits |


## API

| Route | Purpose |
| --- | --- |
| `GET/POST /api/agents`, `GET/PUT/DELETE /api/agents/:id` | generic CRUD, plus a validator |
| `POST /api/agents/:id/run` | run one agent task now (`{ prompt, trigger?, scheduleId? }`) |
| `GET /api/agentRuns?agentId=&status=&trigger=&from=&to=&limit=` | the run log, newest first |
| `POST /api/agentRuns/:id/cancel` | stop a run (404 unknown, 409 already finished) |

The agent validator refuses what the panel could not draw: a `status` outside the
union, a non-boolean capability (`"false"` reads as *checked* to a human and as
truthy to a capability check), or `skillIds`/`workflowIds` that are not lists of
strings.

Runs are written by the recorder, never by a client — the only write a client may
make is *stopping* one, which is why cancel lives on the runs route.

## Cross-panel

- **Dashboard.** `DashboardSummary.agents` gained `running`, `runs24h` and
  `recentRuns`; `DashboardMetrics.agents` is the windowed block
  (`aggregateAgentRuns`), and the **Agent tasks** KPI card exists again — it was
  replaced by "Active agents" precisely because `runCount` was unmaintained, and
  it is a real measurement now. The Agents card shows each agent's newest run.
- **Activity.** The recorder writes one row per finished run
  (`agent.run.completed` / `.failed` / `.cancelled`) with `entityType: 'agents'`
  and the run's own `durationMs`/`tokens`/`modelId`/`runtime`. The Activity
  panel's **Agents** preset used to match nothing but workflow failures; it now
  matches real agent work, and "Open in Agents" works through the existing entity
  map.

## Not implemented (deliberate)

- **A per-agent cost figure.** Local inference records no cost; the mock's
  `≈ $X saved` was a made-up $5/M.
- **A live percentage for a single-shot run.** Only the tool loop reports steps.
- **Agent memory.** There is no field to store it in, so the mock's memory chip is
  absent rather than decorative.
- **Email and webhook triggers.** Channels are the inbound path; nothing routes
  mail or a webhook to an agent, so the Triggers section names them rather than
  offering a switch.
- **Cancelling work the server is not holding.** Cancel targets a run in this
  process; an orphaned row is closed as failed by the boot sweep instead.

## Tests

| Area | File |
| --- | --- |
| Counts, filters, sort, run stats, working rows, formatting | `apps/web/src/components/panels/agents/agentHelpers.test.ts` |
| Associations, scheduled days, KPIs, duplicate/delete payloads | `.../agents/agentAssociations.test.ts` |
| Panel wiring: KPIs, roster, filters, opening the editor, run, stop, layout, axe | `.../agents/AgentsPanel.test.tsx` |
| The editor: draft, payload, dirty compare, templates, scroll-spy | `.../agents/agentEditorHelpers.test.ts` |
| The lightbox: three tabs, live preview, `Ctrl+S`, discard guard, create, axe | `.../agents/parts/lightbox/AgentLightbox.test.tsx` |
| Recorder: start/finish/fail/cancel, coverage, progress, orphan sweep | `apps/server/src/services/agents/agentRunRecorder.test.ts` |
| Retention split, prune, boot/day timer | `apps/server/src/services/agents/agentRunRetention.test.ts` |
| Route filters, cancel semantics | `apps/server/src/routes/api/agentRuns.test.ts` |
| Validator, run endpoint, failure recording, activity row | `apps/server/src/routes/api/agents.test.ts` |
| Run recording for a channel turn | `apps/server/src/services/channels/channelAgentRunner.test.ts` |
| Run recording for a chat, and cancellation | `apps/server/src/websocket/chatHandler.test.ts` |
| The socket router itself: resolution refusals, both guards (process token, session), the broadcasts, the malformed-frame catch, the abort a close triggers | `apps/server/src/websocket/index.test.ts` |
| Cancellation and progress in the tool loop | `apps/server/src/agentTools/runner.test.ts` |
| Per-agent Craft app grant | `apps/server/src/services/craft/agentCraftAccess.test.ts` |
| Craft availability: explicit grant auto-open, flag/disabled/error reasons, legacy no-spawn | `apps/server/src/services/craft/index.test.ts` |
| The capability prompt: ready/unavailable integrations, read-only tool filtering, truncation | `apps/server/src/agentTools/agentCapabilities.test.ts` |
| Subagent tool + dispatch | `apps/server/src/agentTools/subagentTools.test.ts`, `runner.test.ts` |
| Generic MCP host + tool dispatch | `apps/server/src/services/mcp/mcpHost.test.ts`, `runner.test.ts` |
| MCP status route ordering | `apps/server/src/routes/api/mcp.test.ts` |
| Approval labels for Craft/MCP | `apps/web/src/components/chat/ApprovalCard.test.tsx` |
| Integrations section | `apps/web/src/components/panels/agents/parts/lightbox/AgentIntegrationsSection.test.tsx` |
| The signal reaching `fetch` | `apps/server/src/adapters/ollama.test.ts` |
| The agent-schedule path | `apps/server/src/routes/api/taskSchedules.test.ts` |

```sh
npm test -w @lofiaistudio/web -- src/components/panels/agents
npm test -w @lofiaistudio/server -- src/services/agents src/routes/api/agentRuns.test.ts src/routes/api/agents.test.ts
```

The panel test drives the wire with MSW (`@/test/msw`); the recorder tests use an
in-memory repository, like `usageRecorder`'s. Timezone-sensitive expectations are
built from `windowDayKeys()` rather than from fixed `…Z` instants, because a UTC
timestamp lands on a different local day depending on where the suite runs.
