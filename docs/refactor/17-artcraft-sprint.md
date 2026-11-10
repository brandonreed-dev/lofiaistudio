# ArtCraft Sprint — the Craft suite as an MCP integration

The plan and record for making **LoFi AI Studio an MCP client host** for the Craft suite: 17 desktop
apps whose CLIs each serve an MCP server over stdio, as an eighth source in the Integrations directory
and as tools an agent can call behind the approval gate that already exists.

Read with `06-conventions.md` (the rules every phase is held to), `docs/context/integrations.md` (the
directory this joins) and `12-assistant-sprint.md` (the house style for a sprint document). The domain
description, once Phase 4 lands, is `docs/context/artcraft.md`.

Status: `[x]` shipped · `[~]` in progress · `[ ]` not started.

| Phase | Theme | Size | Status |
| --- | --- | --- | --- |
| 0 | Contracts: the 17-app catalogue, `craftArgv`, the grants model, the config | M | `[x]` |
| 1 | The MCP client: transport, discovery, the session registry | L | `[x]` |
| 2 | Routes + agent tools (approval derived from MCP annotations) | M | `[x]` |
| 3 | The Integrations panel: the eighth kind, the Tools tab | L | `[ ]` |
| 4 | `docs/context/artcraft.md`, coverage ratchets, gates | S | `[ ]` |
| 5 | Backlog: a `craft.generate` operation, per-call records | — | `[ ]` |

---

## What was verified before any code was written

Not read from a website: read from the installed binaries on this machine (`0.22.0`), one `mcp --help`
each, plus one live `initialize` + `tools/list` against `photocraft-cli mcp --no-gpu`.

| Fact | Evidence |
| --- | --- |
| 13 ArtCraft apps under `C:\Program Files\ArtCraft\<App>` | CAD, Deck, Design, Effect, Fig, Film, Grid, Light, Pdf, Photo, Sound, Vector, Word |
| 4 sibling Craft apps | `Craft Anything`, `TextureCraft`, `MaterialCraft`, `SolidCraft` |
| Each ships `<app>.exe` + `<app>-cli.exe` | every folder |
| Each CLI has an MCP server on stdio | `mcp` subcommand, every one |
| Bridge mode exists (attach to the running app) | `--bridge` / `--attach` / `--connect`, per app |
| File access is an explicit grant, per direction | "an omitted root denies it" (PhotoCraft), "a kind left out grants none of its access" (SoundCraft) |
| Tools carry MCP annotations | `readOnlyHint` / `destructiveHint` / `idempotentHint` on all 26 PhotoCraft tools |
| The running app publishes port + token | `%APPDATA%\Photocraft\instance.json` → `{pid, port, token}` |
| `solvecraft-cli` is deprecated | prints "use solidcraft-cli" — **not** catalogued |

**The finding that shaped the sprint:** the flag vocabulary is **not uniform**, and not even uniform
inside ArtCraft. `--bridge`, `--attach` and `--connect` are three spellings of one idea; tokens are
`--control-token`, `--control-token-file` or `--token`; grants are `--automation-read-root`/`-write-root`,
`--read-root`/`--write-root`, `--allow-path`, `--library`, `--project`, or **nothing at all**. A single
formula would have produced argv the CLIs refuse — silently, as an empty tool list.

---

## Decisions this sprint is built on

| # | Decision | Why |
| --- | --- | --- |
| **D1** | **A new integration *kind*: `craft`** — one row per app, not one row for "ArtCraft". | The unit of connection is an app: each has its own CLI, its own port, its own tools. One "ArtCraft" row would have to lie about which of 17 processes is up. |
| **D2** | **A hand-rolled JSON-RPC 2.0 stdio client; no new dependency.** | The transport is newline-delimited JSON over a pipe. The repo has chosen a dependency-free protocol module over a package every time it had the choice (`adapters/sse.ts`, `adapters/wav.ts`, `services/social/xClient.ts` and its RFC 5849 signer), and an injected line transport makes every branch testable without spawning a process. The alternative (`@modelcontextprotocol/sdk`) is a dependency with its own release cadence and a second `zod` boundary. |
| **D3** | **Off by default: `LOFIAISTUDIO_CRAFT=1`.** | This spawns third-party binaries. The `LOFIAISTUDIO_SUPERVISOR` precedent: an install that wants none of this behaves exactly as it did before, and the panel shows the reason (503) rather than hiding the rows. |
| **D4** | **Roots are the permission boundary, and the default is the narrowest that works.** Read = the Studio's outputs directory; **no write root** until granted. Refuse a drive root, a `..` segment, and (server-side, resolved) any ancestor of the Studio's data directory. | The CLI's own `--automation-read-root` is the boundary. A default of `C:\` would be an arbitrary file read/write by another name — the class `16-security-audit.md` S-1/S-2 closed. |
| **D5** | **A tool call over HTTP must be *declared*.** `POST …/tools/:tool` answers **409 `approval-required`** for a tool whose `readOnlyHint` is not `true`, unless the body carries `approved: true`. | An HTTP route has no human to ask. Rather than a silent write or a disabled feature, the route says what it needs — the assistant's "no approver ⇒ no write" rule at a boundary with no socket. |
| **D6** | **Agents get the tool's own `inputSchema`, verbatim, namespaced `c_<app>_<tool>`.** | `doc_new` exists in all 17 apps, so the name must be unique; and the schema is already the contract the tool loop wants — re-deriving parameters would be a second, worse copy. |
| **D7** | **The default agent tool set is `read-only`** (`'read-only' \| 'all'`, per app, stored). | 26 tools of schema in every request is real context, and a small local model handed `command_run` can rewrite a document. |
| **D8** | **The catalogue is data — a total `Record` of 17 verified contracts — not a dialect switch.** Every flag string came from that binary's `--help`. | Families leak (`EffectCraft` takes both `--bridge` and `--autosave`); a per-app row is the only shape that stays true. |
| **D9** | **No new KPI card.** The category pill's count and the row states are the figures. | The KPI row already has four cards, and a fifth for a feature's first release is decoration this project keeps removing. |
| **D10** | **No `craftRuns` collection in this sprint.** A row shows session state and **tool count**; no call count, no latency. | A per-call record is a real feature with retention and a panel to read it. Until then a "12 calls" figure has no source — the rule that removed the Integrations mock's "142.5k monthly requests". |
| **D11** | **A contract-verification test** re-reads each installed CLI's `mcp --help` and asserts the flags the catalogue claims still appear. | The catalogue is a third party's API. Without this it rots silently when ArtCraft renames `--attach`, and the only symptom is an empty tool list. |
| **D12** | **Mode is always explicit in argv.** `--headless` is passed where the CLI has it. | `VectorCraft` and `LightCraft` **default to attaching** to a port; a "connect" that omitted the mode would silently bridge instead of running headless. |
| **D13** | **`--allow-any-path`, `--allow-run`, `--launch`, `--deep` and `--clean-room` are never emitted**, and a test pins it. | Each removes the boundary the grants exist to draw: any path, any code execution, starting the app for you, or reading a target's source. |

**Deviations from the plan as first written, both deliberate:**

- **No `CrudCollection` entry.** `craftApps` is not created through `createCrudRoutes` — it is a
  `PUT`-only, contract-validated config keyed by the app id — so adding it to `CrudCollection` would
  advertise a `POST` surface that does not exist.
- **No `docExtensions` in the catalogue.** It would be a file-type hand-off nothing reads yet, and only
  some apps name theirs in `--help`. A half-filled table is worse than an absent one.

---

## Phase 0 — Contracts `[x]`

| Change | File |
| --- | --- |
| 17 verified contracts: ids, suites, domains, executables, install folders, bridge/port/token/grant vocabulary, `instanceDir` where observed | `packages/shared/src/craftApps.ts` |
| `craftArgv(def, config)` — total, never throwing, returns `{ argv, mode, omitted }` or a named reason | same |
| `craftPermissionFields(def)` + `craftGrantSummary(def)` — the panel renders only the fields an app can take | same |
| `craftRootProblem(root)` — blank / `..` / drive root / NUL, the part that needs no filesystem | same |
| `craftAppConfigProblem(def, record)` — judged against the app's contract, naming the field | same |
| `craftToolNeedsApproval(tool)` — from the tool's MCP annotations; **absent means a write** | same |
| `craftToolName` · `defaultCraftAppConfig` · `isCraftAppId` · `craftAppDefinition` | same |
| Wire + stored shapes (`CraftAppConfig`, `CraftAppState`, `CraftSessionInfo`, `CraftToolInfo`, `CraftToolResult`) | `packages/shared/src/types/craft.ts` |
| The `craftApps` collection (keyed by app id, no migration) and its repository | `apps/server/src/db/index.ts`, `services/repositories/index.ts` |

**Verified:** `npm run build -w @lofiaistudio/shared` clean; `npm test -w @lofiaistudio/shared --
src/craftApps.test.ts` → **55 tests pass**.

What the suite pins, beyond the 17 argv rows:

- a bridge is refused for an app with none (PdfCraft, Craft Anything), for a missing port, and for a
  missing token where the CLI requires one;
- a token never reaches a headless command line;
- grants omitted in bridge mode are **reported**, not dropped silently — and are passed through where
  the CLI accepts them alongside the bridge (SolidCraft, TextureCraft);
- the escape hatches are never emitted, for any app under any config;
- an empty grant list is "not set", so one stored shape serves all 17 contracts;
- `doc_new` namespaced per app stays unique across the catalogue.

---

## Phase 1 — The MCP client `[ ]`

```
apps/server/src/services/craft/
  craftClient.ts     # JSON-RPC 2.0 over an injected line transport: initialize, tools/list, tools/call
  craftTransport.ts  # spawn: no shell, windowsHide, line split, bounded stderr ring, tree kill
  craftDiscovery.ts  # stored path → known install dirs → PATH; instance.json (token never returned)
  craftRegistry.ts   # one session per app, idle teardown, disposeAll() wired into shutdown()
```

Rules for this phase:

1. **The transport is injected**, so every branch has a test without a process: a server→client request
   is answered `-32601`, an unknown notification is ignored, an error frame rejects one pending call, a
   timeout rejects it, a close rejects the rest, and a body over the cap is truncated with `truncated: true`.
2. **`--control-token-file` where the CLI offers it.** A 0600 temp file beats argv: a command line is
   readable from the process table, and PhotoCraft launches the same session either way.
3. **Discovery degrades rather than lies.** Only PhotoCraft's `instance.json` folder is confirmed on a
   real install; the rest fall back to a case-insensitive match on `binary`, and `bridgeAvailable: false`
   is a real state the panel shows.
4. **Teardown is registered next to `stopSupervisedRuntimes()`**, before `server.close()` — a surviving
   child holds a handle, the same reasoning as the IMAP sockets.
5. **`craftApps.contract.test.ts`** (opt-in, skips what is not installed) is the anti-rot check.

**Exit:** the client suite passes with no process spawned; the opt-in test passes against the real
`photocraft-cli`; `disposeAll()` leaves no child behind.

---

## Phase 1 — what landed `[x]`

```
apps/server/src/services/craft/
  craftClient.ts      # JSON-RPC 2.0 over an injected line transport: handshake, tools/list, tools/call
  craftTransport.ts   # spawn (no shell, hidden window), line split, bounded stderr, tree kill
  craftDiscovery.ts   # install folders → PATH; instance.json (the token never leaves the server)
  craftRegistry.ts    # one session per app, lazy open, idle close, disposeAll
  index.ts            # the real deps, and stopCraftSessions() for shutdown
```

| Change | File |
| --- | --- |
| The protocol, over a fake-able transport | `craftClient.ts` |
| The spawned transport, over an injected `spawn`/`killTree` | `craftTransport.ts` (+ reuses `createKillTree`) |
| CLI + instance discovery, over an injected filesystem | `craftDiscovery.ts` |
| The session state machine: **lazy, never at boot**; a refusal is a state, not a throw | `craftRegistry.ts` |
| `LOFIAISTUDIO_CRAFT` (off by default), `CRAFT_ENV_VAR`, `craftEnabled` | `craftRegistry.ts` |
| The wiring singleton + `stopCraftSessions()` | `index.ts` |
| Teardown before `server.close()`, nested with the supervised runtimes | `apps/server/src/index.ts` |
| The wiring suite (8 tests), on an isolated store set **before** the dynamic import | `index.test.ts` |

**The anti-rot test paid for itself immediately.** `craftContract.test.ts` (opt-in, `CRAFT_CONTRACT=1`)
runs `<cli> mcp --help` for every installed app and asserts the flags the catalogue claims. Against the
real installs it caught its own bug, not the catalogue's: three apps (`lightcraft`, `gridcraft`,
`materialcraft`) **reject `<subcommand> --help`** and print their flags in the top-level usage instead.
The probe now falls back to `--help`, and **17 of 17 apps verify**.

Four bugs the suites caught in the code I had just written, each now pinned:

| Bug | Caught by | Fix |
| --- | --- | --- |
| `C:\Program Files\Programs\ArtCraft\…` — the per-user `Programs` suffix was applied to **every** Program Files root | the candidate-order test | only `LOCALAPPDATA` gets the extra level |
| `join()` used the **host's** separator, so a described macOS machine produced `\Users\me\Library\…` | the platform-conventions test | `win32`/`posix` chosen from the *simulated* platform |
| a case-variant config folder was listed **twice** (two spellings of one Windows folder) | the instance-folder test | case-insensitive dedupe |
| the fake client did not close its transport, so the registry looked like it leaked a child | the dispose/idle tests | the fake now mirrors the real `dispose()` |

**A hazard avoided on purpose:** `craftContract.test.ts` first imported `services/craft/index.ts` to get
the discovery deps — and that barrel pulls in the repositories, which **open the SQLite store at
import** (the `16-security-audit.md` B-9 shape). It builds its own `exists` probe now, with the reason
written down.

**Verified:** `npm test -w @lofiaistudio/server` → **233 files / 3 596 tests pass, exit 0**, one skipped
suite (the opt-in contract test). `CRAFT_CONTRACT=1` on that suite → **17/17**. `npm run test:coverage -w
@lofiaistudio/server` → **93.84 / 84.66 / 94.92 / 95.27**, exit 0 against floors 93 / 84 / 93 / 94, with
`src/services/craft/**` at **92.56 / 81.65 / 88.46 / 95.75**. `npm run typecheck -w
@lofiaistudio/server` clean. `eslint --max-warnings 0` and `prettier --check` clean on every new file.

The per-file pins for `craftClient.ts` and `craftRegistry.ts` land in Phase 4, with the figures above as
their baseline; the folder reads lower than the client because `craftContract.test.ts` is skipped by
default, which is the point of it.



---

## Phase 2 — Routes + agent tools `[x]`

| Route | Answers | Refusals |
| --- | --- | --- |
| `GET /api/craft/apps` | catalogue + installed + config + session state + tool count. **No token, ever** | 200 with `enabled: false` when the flag is off |
| `PUT /api/craft/apps/:id` | the config (roots, mode, cliPath, enabled, allowedTools) | 400 validator (naming the field); 404 unknown app |
| `POST /api/craft/apps/:id/connect` | `initialize` + `tools/list` → `ready`, `toolCount` | 409 not installed / bridge not running; 503 flag off |
| `POST /api/craft/apps/:id/disconnect` | disposes the session (idempotent) | — |
| `GET /api/craft/apps/:id/tools` | the tool list | 409 no session |
| `POST /api/craft/apps/:id/tools/:tool` | `{ text, isError, truncated }`, one `craft.tool.called` activity row (**no arguments**) | 409 `approval-required`; 404 unknown tool; 502 the app failed |

`agentTools/craftTools.ts` adds a third tool family beside skills and workflows; `toolPolicy.ts` gains
`ToolApprovalKind: 'craft'` with `requiresApproval = craftToolNeedsApproval(tool)`. Rooms, schedules and
tasks supply no approver, so a writing Craft tool is skipped there — the existing, correct behaviour.

---

### Phase 2 — what landed

| Change | File |
| --- | --- |
| `GET /craft/apps` · `PUT /craft/apps/:id` · `POST …/{connect,disconnect}` · `GET …/tools` · `POST …/tools/:tool` | `routes/api/craft.ts` |
| The **resolved** half of a folder grant: a root may not contain the Studio's data, database or outputs | `services/craft/craftRoots.ts` |
| `agentApps()` + `toolFor()` + the `onCall` seam (one Activity row per call) | `services/craft/craftRegistry.ts` |
| `c_<app>_<tool>` tools, the app's own `inputSchema` verbatim, the read-only scope applied when the list is built | `agentTools/craftTools.ts` |
| The `craft` policy family: approval read from the tool's own MCP annotations | `agentTools/toolPolicy.ts` |
| A fourth dispatch branch, fed by two injected options so the loop stays registry-free | `agentTools/runner.ts` |
| `craftApps` / `craftCall` supplied by the socket, from `craftRegistry.agentApps()` | `websocket/chatHandler.ts` |
| The router mounted at `/craft`, and its mount pinned | `routes/api/registerApiRoutes.ts` (+ its test) |

**The ladder, as it behaves:**

| Answer | When |
| --- | --- |
| **200 + `{ enabled: false }`** | `GET /apps` while the flag is off — the panel draws 17 rows and says why they are inert (a 503 would leave it with nothing) |
| **503** | any mutation while the flag is off |
| **404** | an app id or a tool this build does not know |
| **400** | a config the app cannot honour (`craftAppConfigProblem`), or a grant that contains the Studio's own data |
| **409** | connect refused / no session for the tools read / **`approval-required`** |
| **502** | the app itself failed — quoted, not swallowed |

**Three deviations from the plan, each deliberate:**

1. **`GET /apps` answers 200 with `enabled: false`** rather than 503 — the `GET /api/runtimes/supervisor`
   shape. The directory must render and explain, not blank out.
2. **`approval-required` is a message prefix, not a code.** `fail()` takes a string here (every route's
   error envelope is `{ success, error }`), so the refusal reads
   *"approval-required — “Command run” can change the document…"*. A second envelope shape for one route
   would be worse than a prefix a client can match.
3. **No 413.** The client already caps a result at 200 000 characters and reports `truncated`; a
   second, smaller HTTP cap would turn a long `doc_inspect` into an error the caller can do nothing about.

**What an agent may call, precisely:** an app whose stored config has `enabled: true` **and** which
already holds a ready session. The Studio does not spawn an engine to enumerate tools, so the panel's
Connect is the moment a Craft tool appears — and `allowedTools: 'read-only'` removes every writing tool
from the list rather than asking a prompt to avoid it.

**Two findings this phase produced:**

| # | Finding | Fix |
| --- | --- | --- |
| **C-10** | **`agentChatTools.test.ts` opened the user's real SQLite store.** Its static import reaches `agentTools/runner` → the repositories → `openStore` at import. It passed for as long as nothing else held the file; with more suites running it surfaced as `disk I/O error`. The B-9 shape. | a throwaway `LOFIAISTUDIO_CONFIG_DIR` **before** a dynamic import, as `skillTools.test.ts` does |
| **C-11** | **`fail()` stringifies its argument**, so the first version of the connect/tools routes passed objects and answered `"[object Object]"`. | messages only; the panel re-reads `GET /apps` for the state, which is the shape every other route uses |

**Verified:** `npm test -w @lofiaistudio/server` → **236 files / 3 652 tests pass, exit 0** (17 skipped:
the opt-in contract suite). `npm run typecheck -w @lofiaistudio/server` clean; `eslint
--max-warnings 0` and `prettier --check` clean on every touched file. Coverage:
**93.75 / 84.54 / 94.73 / 95.25** — `craftTools.ts` and `craftRoots.ts` at 100 across the board, and
`craftClient.ts` / `craftRegistry.ts` pinned at their measured baseline in `vitest.config.ts`.


---

## Phase 3 — The Integrations panel `[x]`

- `IntegrationKind` += `craft`; `KIND_META.craft`; one pill ("Craft Suite (ArtCraft)") carrying the rows.
- `KIND_CAPABILITIES.craft` = `{ primary: 'connect' | 'disconnect', editable: true, tabs: ['credentials', 'tools'], remove: false, toggle: true }`
  — editable because roots and mode are real stored fields; no remove because there is nothing to delete.
- `IntegrationSourceRecord` += `{ kind: 'craft'; app: CraftAppState }`; `IntegrationDraft` += a `craft` group.
- **A third editor tab, `tools`**, whose fields come from `craftPermissionFields(app)` — so a "Write root"
  box cannot appear for CADCraft, and LightCraft shows one library field rather than a split it does not
  have. The tab opens with `craftGrantSummary(app)` and closes with the runner.
- Row states are **ordered**, and the order is the point: flag off → not installed → the app's own switch
  → session error → enabled/ready. `unconfigured` is the honest reuse for "not installed", and an enabled
  app with no session reads `Enabled` rather than "not connected", because the first call opens one.
- The Tools tab's Run button is disabled **with the reason beside it** for a non-read-only tool until the
  "this call changes the document" box is ticked, which is what sends `approved: true`.

**Exit:** `integrationHelpers.test.ts` pins the five states and the ordered decision; the panel suite
asserts the pill's count, the two visible states, that Connect posts only the app id, and that the tool
count comes back from the app; the lightbox suite asserts the grant fields a given app takes, the
disabled-with-reason rule, that a read-only tool is **not** asked about twice, the `POST` body
(`approved: true`), and that a save sends only the fields the CLI accepts. Two `document.body` axe scans
(the lightbox portals, so the panel's own scan cannot see it).

**One deviation:** the plan's `primary: 'test'` is wrong for a Craft app — there is a process to start,
so the primary is Connect, and Disconnect once a session is up. `test` would have been a button that
probed nothing.

---

## Phase 4 — Docs, ratchets, gates `[x]`

`docs/context/artcraft.md` (new); `docs/context/integrations.md` (seven → eight sources, the capability
table, the tab matrix, the payload rule, the tests); `10-feature-backlog.md` (F11); `08-completion.md`;
`09-test-coverage-plan.md`; `11-release-checklist.md`; `.env.example` (`LOFIAISTUDIO_CRAFT`).

Per-file pins at the measured baseline: `services/craft/{craftClient,craftRegistry,craftRoots}.ts`,
`routes/api/craft.ts`, `agentTools/craftTools.ts`.

**Deviations, recorded:**

- **No new `src/components/panels/integrations/**` coverage glob.** The web config's ratchet is global
  plus per-file pins; a glob for one folder would be the only one of its kind, and the folder is already
  covered by the existing global floors.
- **`craftClient.ts` is pinned at 92/82/90/94**, not 100/100/100/100. The remainder is the child-process
  kill and escalation paths (`craftTransport`) that a unit test cannot reach without a real process; the
  figures are the measured baseline, which is what a ratchet is for.

---

## Phase 5 — Backlog

- **`craft.generate` as a studio operation**, not a runtime. A Craft app's tools are document commands,
  not a prompt→image model API; faking a `RuntimeType` would give the Image panel a provider that cannot
  answer `textToImage`.
- **A `craftRuns` collection** + retention + the figures a row could then show (D10's condition).
- **Per-tool grants** ("always allow `doc_inspect`"): needs a stored record, an audit trail and a
  revocation story — the assistant sprint's own reason for declining it there.
- **Per-agent Craft allowlists**: the app's own switch is the grant today. A per-agent list needs a
  stored field, a panel to edit it and a rule for what an absent list means, and a field nothing reads
  is worse than not having it.

## Shipped after Phase 4 — the surfaces that have no approver

The panel and the chat had Craft tools; **a room, a scheduled task and a workflow node did not**, which
left read-only access out of exactly the surfaces that run unattended. Both call sites now take the
narrowed list:

| Change | File |
| --- | --- |
| `CraftToolAccess` + **`readOnlyCraftApps`** — the narrowing, in one place, with the reason | `agentTools/craftTools.ts` |
| **`craftReadOnlyAccess()`** — enabled apps with a live session, narrowed; `undefined` when there is nothing, and `undefined` (not a throw) when the directory cannot be read | `services/craft/index.ts` |
| A room turn gets reading tools, and they can be the only reason it has a tool loop | `groupChatOrchestrator.ts` |
| A task/schedule/workflow node gets reading tools, injectable through `AgentTaskDeps.craft` for tests | `services/agents/agentTaskRunner.ts` |

**Why omit rather than rely on the skip:** the loop already refuses a write with no approver (pinned in
`runner.test.ts`), but the model was still *offered* a tool it could not use — and an offered-and-refused
tool is a worse prompt than one that was never there. Removing it also means the tool list for a
scheduled run is honest about what that run can do.

**Verified after this change:** server **236 files / 3 664 tests** (+12), coverage
**93.86 / 84.72 / 94.94 / 95.36** exit 0; typecheck, lint and prettier clean.

**Pinned where it matters:** `agentTaskRunner.test.ts` drives a real `ollama`-shaped adapter through the
loop — a reading tool runs and the room receives the app's own answer, a writing tool is **absent from
the list the loop was handed** (`seen[0].tools`), and Craft alone is what turns `toolsEnabled` on.
`groupChatOrchestrator.test.ts` stubs the accessor and asserts the same narrow list reaches
`runAgentToolChat`, with `undefined` leaving the tool loop untouched.



---

## Issue rows

| # | Finding | State |
| --- | --- | --- |
| **C-1** | **The Craft CLIs print four different MCP flag vocabularies**, and ArtCraft is not uniform internally (`--bridge` / `--attach` / `--connect`; `--automation-*` / `--read-root` / `--allow-path` / `--root` / none). A single argv formula would have produced commands the CLIs refuse, surfacing as an empty tool list rather than an error. | **closed by design** — a 17-row contract table with one exact argv test each |
| **C-2** | **`VectorCraft` and `LightCraft` default to attaching** to a port when no mode flag is given, so a "headless" launch that omitted one would silently drive the user's desktop app. | **closed** — `headlessFlag` + D12, pinned |
| **C-3** | **Some apps accept grants and some do not**, so a generic roots form would write settings the CLI ignores. | **closed** — `craftPermissionFields` is the only source of the UI's fields; an app with none prints why |
| **C-4** | **`solvecraft-cli` is deprecated** and would have been a duplicate connection to SolidCraft. | **closed** — not catalogued, with the reason in the module header |
| **C-5** | **A tool with no `annotations` is not "safe"** — it is undeclared. | **closed** — `craftToolNeedsApproval` returns `true` for silence (the "absent method is a POST" precedent) |
| **C-6** | **`--allow-any-path` / `--allow-run` / `--launch` exist** and each removes the boundary the grants draw. | **closed** — never emitted; a test walks all 17 apps under the widest config to prove it |
| **C-7** | **Bridged sessions cannot carry our grants** where the CLI says they conflict, and dropping them silently would leave the panel claiming a confinement it did not apply. | **closed** — `omitted` is returned and rendered |
| **C-8** | **`ids.test.ts` was order-dependent and red at HEAD** — found while running the shared gate, and reproduced on a stashed tree so it is not this sprint's. The first test minted at the real "now" without pinning the clock; `newId`'s logical clock only moves forward (its documented behaviour), so every later 2026-11-06 assertion kept the *earlier* test's timestamp. | **closed** — every minting test pins the clock, and the instants ascend through the file, with the reason in the suite |
| **C-9** | **The four `node_modules/@lofiaistudio/*` workspace links pointed at the repository's old name** (`LocalAI Studio`), so `@lofiaistudio/shared` resolved to nothing: `apps/server` and `apps/web` could not typecheck or run a single test, whatever the change. Pre-existing (the folder was renamed after the last install) and found only because this sprint ran the gates. | **closed** — `npm install --ignore-scripts` re-linked the four workspaces; server and web typecheck are green again |
| **C-12** | **Nothing ever read `.env`.** `.env.example` opens with *"Copy this file to .env and adjust values as needed"*, but the server has no `dotenv` dependency and no `--env-file`, so `process.env` was the shell's and nothing else. Reported from the outside: `LOFIAISTUDIO_CRAFT=1` in `.env` left the panel saying the integration was off — and the same was true of **every** key in that file (the store path, the endpoints, the launch token). | **closed** — `apps/server/src/loadDotEnv.ts`, a dependency-free loader imported first by `index.ts` and by `config.ts`: cwd then repository root, a real environment variable wins, the test runner ignores the file, and a missing file is not an error. 11 tests, and `.env.example` now says how it is read |

---

## Verification (Phase 0)

| Check | Result |
| --- | --- |
| `npm run build -w @lofiaistudio/shared` | clean |
| `npm test -w @lofiaistudio/shared -- src/craftApps.test.ts` | **56 tests pass** |
| `npm test -w @lofiaistudio/shared` | **32 files / 419 tests** pass (was 31 / 363) |
| `npm run test:coverage -w @lofiaistudio/shared` | **97.82 / 89.41 / 98.71 / 99.01**, exit 0 against floors 97 / 86 / 98 / 98 — and a new per-file pin for `craftApps.ts` (100 / 92 / 100 / 100) |
| `npm run typecheck -w @lofiaistudio/shared` | clean |
| `npm run typecheck -w @lofiaistudio/server` | clean |
| `npm run typecheck -w @lofiaistudio/web` | clean |
| `npm test -w @lofiaistudio/server -- src/services/runtimes/endpoints.test.ts` | 8 pass (used to prove the workspace links resolve again — C-9) |
| `eslint` on the new and changed files (`--max-warnings 0`) | clean |
| `prettier --check` on the new and changed files | clean |

Two findings the gates produced, both recorded above rather than worked around: `ids.test.ts` was
already red at HEAD (C-8), and the workspace symlinks pointed at the repo's old directory name (C-9) —
which is why no server or web gate could run at all. One finding changed a design rather than a test:
`craftAppConfigProblem` initially refused a *present but empty* `paths` array for an app that takes no
paths, which made one stored config shape impossible. An empty list grants nothing, so it now reads as
"not set" — that is what lets `CraftAppConfig` be one interface for 17 contracts, and it is pinned.





