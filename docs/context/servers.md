# Servers (runtime services & process supervision)

How the Studio decides which URL a runtime lives at, what it may launch and stop, and why
"service" is not the same thing as "runtime".

This is the server side of the Servers panel, and the panel's own record: the panel rebuild
against `docs/LoFi AI Studio · Servers redesign.html` landed on top of the API documented here,
and the *The panel* section below describes it. Everything in this document is what the API can
honestly do today — the mock's figures that had no source are listed, with the reason, in
*What the panel does not claim*.

## Where it lives

| Concern | File |
| --- | --- |
| The service table (service → adapters, endpoint key, default port, command hint) | `packages/shared/src/runtimeServices.ts` |
| Endpoint resolution (env → stored → default) | `apps/server/src/services/runtimes/endpoints.ts` |
| The supervisor (spawn, stop, restart, logs, crash guard) | `apps/server/src/services/runtimes/processSupervisor.ts` |
| The wiring (real deps, boot, teardown) | `apps/server/src/services/runtimes/index.ts` |
| Routes | `apps/server/src/routes/api/runtimes.ts` |
| Settings validator for `runtimeProcesses` | `apps/server/src/routes/api/settings.ts` |
| Adapter endpoint setter | `apps/server/src/adapters/base.ts` (`setEndpoint`) |
| Boot + shutdown | `apps/server/src/index.ts` |

## A service is not a runtime

`RuntimeType` is the *adapter* union (seven members). A **service** is a process that owns a
port and serves one or more adapters, and the two are not one-to-one:

| Service | Adapters | Kind | Default port |
| --- | --- | --- | --- |
| `llama-cpp` | `llama-cpp` | built-in | — |
| `transformers` | `transformers` | built-in | — |
| `ollama` | `ollama` | external | 11434 |
| `comfyui` | `comfyui` | external | 8188 |
| `qwen3-audio` | `qwen3-asr`, `qwen3-tts` | external | 8001 |
| `unsloth` | `unsloth` | external | 8888 |

Two consequences, both load-bearing:

- **`qwen3-asr` and `qwen3-tts` share one endpoint by design.** A table keyed by adapter
  would report a port conflict for a pair that is *supposed* to share a port, and would let
  Studio try to launch the same process twice.
- **`built-in` is what makes supervision meaningless.** `llama-cpp` and `transformers`
  execute inside this server process, so they have no command to run and the supervisor
  refuses them (`built-in`) rather than pretending.

`SERVICE_FOR_RUNTIME` is total over `RuntimeType`, pinned by `runtimeServices.test.ts`: a new
adapter without a service entry fails the test rather than rendering as a runtime the panel can
say nothing about.

## Endpoints: environment → stored settings → default

Before this module existed, the stored endpoints were **read by nothing**: `app.ts` built the
adapter registry from `config.runtimeEndpoints` (environment variables) alone, so editing a
runtime endpoint in Settings wrote a field no reader consumed — the same "stored intention"
failure `docs/settings.md` documents for the retired `defaultParams` block. One rule now feeds
both the adapters and the supervisor:

```
environment variable  →  AppSettings['runtimes']  →  the shared default
```

An environment variable wins, matching the storage-paths rule: it is an operator pinning a
value, and a UI field must not silently override it. A blank value counts as unset. The
`unslothApiKey` key is left **absent** when unset rather than set to `''` — a keyless install is
not an install with an empty key (the `defined()` rule).

`applyRuntimeEndpoints` re-points the adapters, and the runtimes route calls it before every
status read and every reconnect, so a Settings edit takes effect on the next refresh instead of
needing a server restart to be believed. It reaches the adapters through a narrow structural
type rather than by widening the `RuntimeAdapter` interface, because five test doubles
implement that interface and none of them needs a setter.

## Process supervision

**What it is, and what it is not.** It launches, stops and relaunches the external runtimes you
configure, capturing their output — so Start/Stop/Restart/Logs are facts rather than buttons
that toast. It is **not** a sandbox: a stored command runs with the server's privileges, the
same trade `docs/code.md` refuses for `▶ Run` and this feature accepts deliberately. Five rules
keep that honest:

| Rule | Why |
| --- | --- |
| **Off by default** (`LOFIAISTUDIO_SUPERVISOR=1`) | An install that wants none of this behaves exactly as it did before |
| **Nothing is spawned without a stored command** — `no-command` is a refusal, not a guess from `commandHint` | Studio cannot know how you installed ComfyUI |
| **Built-ins are refused** | They run in this process; there is no command to run |
| **Studio only stops what Studio started** | A service already listening that we have no pid for is reported as running and cannot be stopped here |
| **Every transition is emitted** (`started` / `stopped` / `crashed` / `restarted`) | The lifecycle seam is what makes the panel's Events list and incidents real (see *Not implemented*) |

### States

`stopped → starting → running → stopping → stopped`, plus `crashed` and `restarting`.

`starting` ends when the **readiness probe answers**, which is what makes the panel's
"Starting…" chip a fact rather than a spinner drawn over a `spawn()` that already returned. A
launch that never answers is torn down at the start timeout (60 s default) and recorded as
`crashed` with the reason — leaving it alive would leak an orphan holding the port, which would
then make the *next* start fail for a reason that has nothing to do with the real one.

### Crash handling

An unexpected exit is `crashed` with its exit code. `restartOnCrash` relaunches it with
exponential backoff (1 s → 30 s), guarded by a **crash-loop limit**: more than three crashes
inside five minutes stops the retries and says so. `restartOnCrash` on a runtime that fails to
start is a loop, and that is the `eventLedger` cooldown reasoning applied to a process.

A user-requested restart goes through the exit handler (`pendingRestart`) rather than firing
immediately, because the port has to be released before the new process can bind it.

### Stop, and teardown

A stop is graceful first (SIGTERM) and force-kills the **tree** after the grace period
(`taskkill /T /F` on Windows, because a shell-launched `python main.py` spawns children; a plain
pid kill on POSIX — deliberately not `process.kill(-pid)`, since the child shares this server's
process group and a negative pid would take the server down with it).

`stopSupervisedRuntimes()` runs inside `shutdown()` **before** `server.close()`: a surviving
child keeps its port and the event loop alive, which is the same reason the IMAP sockets are
torn down there.

### Logs

Output is captured per line into a bounded ring buffer (500 lines) and classified by
**vocabulary, not by stream**: an error word promotes a line, `warn`/`deprecated` marks it, and
stderr otherwise defaults to `warn` — because ComfyUI writes its progress to stderr, and
treating stderr as an error would make the Logs tab's "Errors only" filter useless on exactly
the runtime that needs it most.

The buffer is **in memory only**: it is not written to disk, it is cleared by a server restart,
and the panel must say so. `GET /api/runtimes/:service/logs?since=<seq>` returns
`{ lines, nextSince }`; the cursor is monotonic per service, so a poller can tail without
duplicates, and a page is capped at 200 lines (older lines are dropped, which the cursor
acknowledges by always advancing to the newest line returned).

## Recorded transitions

Every process transition the supervisor makes, and every connectivity change the runtime
watchdog observes, is written twice from one call — so the two can never disagree:

1. a **`runtimeEvents` row** (the durable record the panel reads, and the only thing an uptime
   strip could honestly be derived from);
2. an **Activity row** (`entityType: 'runtimes'`, `type: 'runtime.started'` …), which is what puts
   a runtime's history in the app's one observability log and makes *Open in Servers* work.

```ts
type RuntimeEventType = 'started' | 'stopped' | 'crashed' | 'restarted' | 'online' | 'offline';
interface RuntimeEvent { id; service; type; at; detail?; source: 'supervisor' | 'watchdog'; runtime? }
```

Four rules carry it:

- **Two observers, one vocabulary, two meanings.** `source: 'supervisor'` is a *process*
  transition (Studio launched it, stopped it, or it died); `source: 'watchdog'` is a
  *connectivity* transition (the probe's answer changed). A service can be `running` and
  `offline` at once — it started and never answered — so they are not the same event and are
  never collapsed into one row.
- **The sibling adapter's duplicate is dropped.** `qwen3-asr` and `qwen3-tts` are one service, so
  a probe change arrives twice. The second is skipped when the newest connectivity row for that
  service already says the same thing; otherwise one outage would appear twice and inflate the
  incidents figure.
- **Retention is 30 days** (`RUNTIME_EVENT_RETENTION_DAYS`), pruned at boot and daily, with the
  `agentRunRetention` rules kept exactly: the boundary row survives ("older than 30 days" means
  strictly older), and a row whose clock cannot be parsed is kept rather than deleted.
- **A failed Activity write does not lose the event.** The event row is the record the panel
  reads; the log line is the fallback.

The panel's **incidents** figure is the count of `crashed`/`offline` rows in the last 48 hours —
a measurement, not an estimate.

## Discovery, and the generic adapter

*Auto-discover* asks a **fixed candidate table** whether anything answers
(`RUNTIME_DISCOVERY_CANDIDATES` in the shared package: Ollama 11434, ComfyUI 8188, Qwen3 Audio
8001, Unsloth 8888, and LM Studio 1234 / `llama.cpp server` 8080 / vLLM 8000 / any
(`llama.cpp server`'s hint includes the `--mmproj` projector flag)
OpenAI-compatible server 5000). It is deliberately **not** a port scan: this app talks to servers
it knows how to speak to, and 65,535 probes would be both slow and a port-scanning tool. Each row
says whether something answered, what it answered with, whether the service is *already* pointed
there, and — where Studio knows one — the command that would start it.

Four candidates share one service, which is what makes the generic runtime worth having:

- **`openai-compatible` is a runtime now.** LM Studio, `llama.cpp --server` and vLLM are one
  protocol with different names, so one adapter with a configurable endpoint covers them
  (`apps/server/src/adapters/openaiCompatible.ts`). Its chat/streaming/models code is the *same*
  module the cloud providers use — `adapters/openaiChat.ts`, extracted from
  `cloud/openaiCompatible.ts` — so the local adapter did not become a fourth copy of the
  streaming loop.
- **No default endpoint.** Absent means "not configured", and the adapter then makes **no network
  call at all**: `GET /api/runtimes` reports it offline with an empty endpoint and the panel
  renders *Not configured* rather than probing an address nobody named.
- **One at a time.** The adapter registry is keyed by runtime type, so pointing this at a second
  server replaces the first. The dialog says so instead of implying a list.
- **No API key.** A local server that requires one is not supported yet; there is no field that
  goes nowhere.
- **Its models are never `loaded`.** The server reports availability, not residency, so a model's
  status is `unloaded` — and `loadSemantics` classifies the runtime as *bookkeeping*, so the
  Models panel offers no load control for it.

## Running a newer llama.cpp: the server route

The in-process engine (`llama-cpp`, node-llama-cpp) ships its own llama.cpp build, so a GGUF whose
architecture landed upstream afterwards cannot load there — `docs/context/models.md` covers what the panel
says. A standalone `llama-server` built from current llama.cpp runs those files today, and Studio reaches it
through the `openai-compatible` runtime, which is **tool-capable** (`chatCompleteRound`), so an agent on it
runs its skills and the approval gate applies as usual.

**One server at a time.** The registry keys this runtime by type, so switching models means stopping one
server and starting the other on the same port; the stored endpoint never has to change.

```bat
:: A model the bundled engine cannot load (LFM3-1.7B), for chat, agents and code.
:: --jinja makes llama-server use the model's own chat template, which is what turns its
::         <tool_call><function=…><parameter=…> output into structured tool_calls.
:: --alias is the model id Studio shows; without it the id is the file path.
llama-server -m LFM3-1.7B-Q8_0.gguf --jinja -c 32768 --alias lfm3-1.7b --host 127.0.0.1 --port 8080

:: A multimodal model with its projector (vision/audio input), LFM3-Omni-2B.
:: The mmproj-*.gguf beside the weights is the projector — Studio lists it as an attachment, never as a model.
llama-server -m LFM3-Omni-2B-Q4_K_M.gguf --mmproj mmproj-LFM3-Omni-2B-Q8_0.gguf ^
  --jinja -c 16384 --alias lfm3-omni-2b --host 127.0.0.1 --port 8080

:: An embedding model, for the vector index (one model per server, so this takes the slot).
llama-server -m embeddinggemma-2-Q8_0.gguf --embeddings --host 127.0.0.1 --port 8080
```

Then **Servers → Add server** → `http://127.0.0.1:8080`, and select the model. Two things worth knowing
before trusting it:

- **Check tool calls first.** One request with a `tools` array should come back with
  `choices[0].message.tool_calls` — not the same markup inside `content`. If it is text, the template/parser
  pair does not agree on the dialect and agents should stay on the in-process engine.
- **A projector is per-request input, not a model.** Studio lists `mmproj-*.gguf` under the model it belongs
  to; sending an image or audio clip to it is not wired yet (`docs/refactor/13-llamacpp-lfm3.md`).

## API

| Route | Purpose |
| --- | --- |
| `GET /api/runtimes` | Adapter statuses (unchanged). Applies the resolved endpoints first. |
| `POST /api/runtimes/connect` | Re-probe every adapter (unchanged). Never launches anything. |
| `GET /api/runtimes/supervisor` | `{ enabled, services }` — process state per **service**, built-ins included |
| `POST /api/runtimes/probe` | `{ url }` → `{ reachable, status?, latencyMs, error? }` |
| `POST /api/runtimes/:service/start` · `/stop` · `/restart` | Launch/stop/restart a service Studio owns |
| `GET /api/runtimes/:service/logs?since=` | The captured output, as a cursor-based tail |
| `GET /api/runtimes/events?service=&limit=` | Recorded transitions, newest first (server-written only) |
| `POST /api/runtimes/discover` | Probe every known local address; `{ port, label, service, url, reachable, status?, latencyMs, configured, commandHint, error? }[]` |

`process` is deliberately **not** folded into `RuntimeStatus`: five panels read that payload
and none of them has an opinion about processes, and `connected` (a health probe) is a different
question from `state` (a process this server may or may not own). Keeping them apart also means
a supervised service that is `running` but not answering stays visible as exactly that.

### Refusals map to answerable statuses

A refusal is never a 500 — every one of these is something the user can act on:

| Code | HTTP | Meaning |
| --- | --- | --- |
| `unknown-service` | 404 | Not a service in the table |
| `built-in` | 400 | Runs inside the server; nothing to manage |
| `no-command` | 400 | No launch command stored — set one in Configure |
| `already-running` / `not-running` | 409 | The action does not apply to the current state |
| `unavailable` | 503 | `LOFIAISTUDIO_SUPERVISOR` is off |

`POST /probe` is server-side rather than from the browser for two reasons: a `fetch` from the
web app to `localhost:11434` is cross-origin and only works where the runtime happens to send
CORS headers, and `lib/api` would attach this app's session and launch tokens to a third-party
origin. The URL is user-supplied and this server binds to loopback, so there is no allowlist to
enforce — the caller is the operator, and a probe is a GET with no body. `reachable` means **the
endpoint answered at all**: a 401 or a 404 is a running server, and only a transport failure is
unreachable.

## Stored, or only reported

| Value | Where it comes from | Writable? |
| --- | --- | --- |
| `runtimes.{ollama,comfyui,unsloth,unslothApiKey,qwen3Audio,openaiCompatible}` | the settings record | yes (Settings → Runtime endpoints; the Servers panel's Configure tab writes the same field) |
| `runtimeProcesses.<service>.{command,cwd,autoStart,restartOnCrash,healthIntervalSec}` | the settings record | yes, and **validated** (below) |
| Process state, pid, restarts, logs | the supervisor, in memory | no — it is observed |
| Adapter health, version, model counts | `GET /api/runtimes` | no |
| Recorded transitions | the `runtimeEvents` collection | no — the server writes them |

### The validator

`PUT /api/settings` refuses what the panel could not render or the supervisor would have to
guess at: a service the supervisor cannot launch (a built-in), an unknown field, a non-boolean
flag, a relative `cwd`, a `healthIntervalSec` outside 5–600, and a command longer than 500
characters.

The non-boolean case is the one worth naming: `autoStart: "false"` reads as *on* to
`if (config.autoStart)`, which is the failure `docs/agents.md` documents for agent capabilities.
An **empty** `cwd` is accepted and means "inherit the server's working directory" — a relative
one is refused, because it would resolve against a directory the user cannot reason about (the
`modelsDir` rule).

## The panel

```
panels/servers/
  ServersPanel.tsx        # thin root: header, KPI row, hardware row, conflicts, tabs, views, lightbox, discover
  types.ts                # ServerStatus/Row/Capabilities/Kpi/Conflict/Dependency/Impact, the tab unions
  runtimeCatalog.ts       # pure: colours, icons, status + process vocabulary, the CAPABILITY rule
  serversHelpers.ts       # pure: five reads → rows, figures, filters, conflicts, dependencies, incidents
  serverEditorHelpers.ts  # pure: draft ↔ settings patch, dirty, problem, why Start is blocked
  hooks/
    useServerSources.ts   # the six reads, merged (one place)
    useServerActions.ts   # start/stop/restart/test/reconnect — one surface, one toast, one busy flag
    useServerDraft.ts     # the Configure tab's ONE writable state
    useRuntimeLogs.ts     # the cursor-polled log tail
    useServersHotkeys.ts  # / search · r reconnect · 1–3 tabs · Esc
  parts/
    ServersHeader · ServerKpiRow · ServerHardwareRow · ServerTabs · DiscoveryDialog
    runtimes/  ServerFilterBar · ServerGrid · ServerCard
    dependencies/ ServerDependencyView
    activity/     ServerActivityView
    lightbox/     ServerLightbox · ServerLogsTab · ServerConfigureTab
    shared/       ServerBadges · buttons
```

**One row per service, from five reads.** `buildServerRows` joins `/api/runtimes` (health),
`/api/runtimes/supervisor` (process state), `/api/providers` (capabilities), the dashboard metrics
(what it served) and the recorded events (what happened) onto one `ServerRow`, and every figure,
filter and view derives from those rows — so the KPI row, the cards, the dependency view and the
incidents count cannot disagree.

**Capabilities are the honesty rule.** `serviceCapabilities(service, supervisionEnabled)` is the
one table: a built-in is never supervised, a service with no endpoint key is never configurable or
probeable, and Start/Stop disappear entirely while `LOFIAISTUDIO_SUPERVISOR` is off. `Start` says
*why* it is unavailable in its tooltip (supervision off, or no command stored) rather than sitting
inert.

**Four tabs, one of them replaced.** Overview / Models / Logs / Configure. **Models is read-only**
with *Open in Models*, because loading a model means something different per runtime and the Models
panel already owns that action. Logs appears only for a service Studio can supervise — there is no
output to capture otherwise — and Configure only where there are fields to edit.

**The lightbox is one writable form.** `useServerDraft` holds the endpoint, the process config and
(write-only) the Unsloth key, and `serverPatchFromDraft` sends **only what changed** — `runtimes`
travelling whole, because the server replaces that object rather than merging into it, so a partial
patch would silently delete every other endpoint.

**Escape and `/` are owned once.** The panel's hotkeys handle `/`, `r`, `1`–`3` and Escape (with
Escape checked before the editable-target guard, so it still closes the lightbox from a field), and
the lightbox adds its own Escape listener so it closes from a Configure input.

### What the panel does not claim

| The mock | Here |
| --- | --- |
| A GPU card, "GPU %" and "GPU memory / 12 GB" | **System VRAM** from `GET /api/system/resources` (`nvidia-smi` or sysfs), with the GPU name and source. A platform with no reading shows `—`; the card no longer depends on a runtime's own report |
| "Memory in use / 32 GB" | The **host** figure `GET /api/system/resources` measures, with CPU, memory and disk beside it |
| A 30-day uptime strip | The **transition log** — nothing samples state on a timer |
| "Start all" | **Reconnect runtimes** (`POST /api/runtimes/connect` re-probes; it launches nothing) |
| Add any server | The **four known addresses plus a generic OpenAI-compatible runtime**, one instance at a time |
| A health-check slider, a request timeout | The health interval is stored (5–600 s); **no adapter reads a request timeout**, so no field for one |
| A per-runtime "restart on crash" for a built-in | Process fields appear only where the supervisor exists |
| `Connected` as one boolean | Six derived states — online / starting / stopping / crashed / offline / **not configured** |

## Not implemented (deliberate)

- **A machine-wide GPU figure.** `GET /api/system/resources` reports RAM, CPU and disk; only
  ComfyUI reports VRAM, so a "GPU %" card would be invented. The hardware row shows the VRAM a
  runtime reports *about itself*, and says which runtime reported it.
- **Uptime history.** Transitions are recorded, but nothing samples state on a timer, so a
  30-day uptime *strip* would still be fiction — the panel shows the transition log instead.
- **Two OpenAI-compatible servers at once.** The registry is keyed by runtime type, so the
  generic runtime is one instance; multiple instances need a type→instance model.
- **An API key for the generic runtime.** A local server that requires one is not supported; the
  adapter sends no `Authorization` header at all rather than inventing one.
- **Adopting a process Studio did not start.** There is no pid to manage, so it is reported as
  running and left alone.
- **Log persistence.** The buffer is in memory and bounded; a runtime's own log file is its own.
- **OS-level service integration.** Start-on-boot means "when the Studio server boots", not a
  Windows service or a launchd agent.

## Tests

| Area | File |
| --- | --- |
| The service table: total over `RuntimeType`, the qwen3 pair, label parity with `RUNTIME_LABELS`, endpoint-key agreement (compile-time) | `packages/shared/src/runtimeServices.test.ts` |
| Endpoint precedence, trimming, the absent secret, the qwen3 pair, re-pointing adapters (incl. a bare registry double) | `apps/server/src/services/runtimes/endpoints.test.ts` |
| The supervisor: readiness, start-timeout teardown, stop + force kill, crash, automatic restart, crash-loop guard, restart-after-port-free, log capture/cursor/bounds, auto-start, teardown, the flag, log classification, probe semantics | `apps/server/src/services/runtimes/processSupervisor.test.ts` |
| Routes: status, connect, snapshot, probe validation, start/stop/restart, the refusal → status map, the logs cursor | `apps/server/src/routes/api/runtimes.test.ts` |
| The `runtimeProcesses` validator, every branch | `apps/server/src/routes/api/settings.test.ts` |
| Recording a transition: the event row, the activity row, the sibling-adapter dedupe, the failed-activity-write path, the events listing | `apps/server/src/services/runtimes/runtimeEventRecorder.test.ts` |
| Retention: the boundary row, the unparseable clock, the environment override, the boot + daily prune | `apps/server/src/services/runtimes/runtimeEventRetention.test.ts` |
| The watchdog's transition listener: one call per edge, and a throwing listener cannot skip the job event | `apps/server/src/services/jobs/runtimeWatchdog.test.ts` |
| The generic runtime: no request while unconfigured, models never `loaded`, chat + streaming, the refusal | `apps/server/src/adapters/openaiCompatible.test.ts` |
| The Unsloth Desktop adapter: the four-modality list, chat + streaming, usage from `usage` or `timings`, image generation, STT/TTS | `apps/server/src/adapters/unsloth.test.ts` |
| …and its management surface: load/unload through the app's own routes, the catalog vs status fallbacks, the whole video job (start → poll → archive), the audio payload normaliser, the error helper | `apps/server/src/adapters/unsloth.management.test.ts` |
| The panel's derivations: the join, the status rule, weighted latency, filters, conflicts, dependencies, incidents, every KPI | `apps/web/src/components/panels/servers/serversHelpers.test.ts` |
| The Configure rules: the whole-object patch, the blank key, the emptied endpoint, the clamp, the validator parity | `apps/web/src/components/panels/servers/serverEditorHelpers.test.ts` |
| The capability table and the vocabulary | `apps/web/src/components/panels/servers/runtimeCatalog.test.ts` |
| The view store: persistence, the unknown-value fallback, filters | `apps/web/src/stores/serversStore.test.ts` |
| The panel over MSW: one row per service, the figures, Start/Restart writes, no process control for a built-in, the save body, two axe scans | `apps/web/src/components/panels/servers/ServersPanel.test.tsx` |

```sh
npm test -w @lofiaistudio/shared -- src/runtimeServices.test.ts
npm test -w @lofiaistudio/server -- src/services/runtimes src/adapters src/routes/api/runtimes.test.ts src/routes/api/settings.test.ts
npm test -w @lofiaistudio/web -- src/components/panels/servers src/stores/serversStore.test.ts
```

Nothing in those suites launches a process or touches the network: `spawn`, `killTree` and
`probe` are injected, which is also the only way to test a crash loop without waiting five
minutes for a real one. Fake timers drive readiness and backoff, and the faked `Date` is what
makes the crash-loop window testable.


