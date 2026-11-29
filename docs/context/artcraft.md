# ArtCraft (the Craft suite) — an MCP client host

How LoFi AI Studio drives the 17 desktop apps of the Craft suite as an **MCP client**, why
the contract is a table of verified per-app rows rather than one formula, and every place
a human is asked before something is written.

The sprint record — phases, findings and measurements — is
`docs/refactor/17-artcraft-sprint.md`. The directory row is documented in
`docs/context/integrations.md`; this file is the client half.

## What it is

Each Craft app ships `<app>-cli` with an `mcp` subcommand that speaks **JSON-RPC 2.0 over
stdio**. That is the entire integration: the Studio spawns the CLI, `initialize`s, lists
tools, and calls them. Two families ship the same subcommand — 13 ArtCraft apps
(PhotoCraft, FigCraft, SoundCraft, FilmCraft, VectorCraft, DesignCraft, EffectCraft,
LightCraft, PdfCraft, DeckCraft, GridCraft, TextureCraft, MaterialCraft) and 4 sibling
Craft tools (CADCraft, SolidCraft, WordCraft, Craft Anything).

`solvecraft` is **deliberately absent**: its binary prints *"deprecated … use
solidcraft-cli"*, so cataloguing it would offer a second connection to one app.

## Why a table, not a formula

The flag vocabulary is not uniform, and the differences are not cosmetic:

| App | Bridge flag | Token | File grants |
| --- | --- | --- | --- |
| PhotoCraft | `--bridge <port>` | `--control-token-file` | `--automation-read-root` / `-write-root` |
| FigCraft | `--attach` | — | `--automation-*` |
| FilmCraft | `--bridge 127.0.0.1:<port>` | — | — |
| SoundCraft · DesignCraft · DeckCraft | `--connect <port>` | — | `--automation-*` |
| VectorCraft · CADCraft · WordCraft · LightCraft | `--connect <host:port>` | — | mixed / none |
| TextureCraft · MaterialCraft | `--bridge <port>` | `--token` | `--read-root` / `--write-root` |
| SolidCraft | `--connect 127.0.0.1:<port>` | `--token` | `--allow-path` (one direction) |
| Craft Anything | **none** | — | **none** — `--restricted` / `--project` instead |

So `packages/shared/src/craftApps.ts` is a **`Record<CraftAppId, CraftAppDefinition>`** —
a total record, so adding an id without a row is a compile error — and every field was
read from that binary's own `<cli> mcp --help` on an installed 0.22.0 suite. The opt-in
contract test (`CRAFT_CONTRACT=1`) re-reads those help pages when the apps are installed,
because a table of a third party's flags rots the moment they rename one.

## The safety rules, as they are enforced

| Rule | Where |
| --- | --- |
| **Mode is always explicit.** VectorCraft and LightCraft attach to the running desktop app unless told otherwise, so a config always says `headless` or `bridge` — a blank field is never read as "attach". | `craftArgv`, the panel's Mode select, `integrationPatch` |
| **No token on a command line.** PhotoCraft's `--control-token-file` wins wherever a file flag exists; `--control-token`/`--token` are only used by CLIs that take nothing else. | `craftArgv` |
| **Never emitted: `--allow-any-path`, `--allow-run`, `--launch`, `--deep`, `--clean-room`.** Each widens the app's reach past the grants the panel collects. | `craftArgv` has no branch that could produce them |
| **A bridge-mode grant omission is reported, not swallowed.** An app that refuses roots in bridge mode gets `omitted` in the launch, which the panel shows. | `craftArgv` → `CraftLaunch.omitted` |
| **An unannotated MCP tool is a write.** Silence is not a promise: `craftToolNeedsApproval` returns `true` unless the tool's own annotations say `readOnlyHint: true` and not `destructiveHint: true`. | `craftToolNeedsApproval`, `toolPolicy`, the route |
| **A grant may not contain the Studio's own data.** The resolved check refuses a root that contains the data or database directory — otherwise the CLI could read the SQLite store, the encryption key and `.env`. | `services/craft/craftRoots.ts` |
| **A blank folder grant defaults to the configured `outputs/` folder.** The folder is created on open; it is the same root Storage browses as `lofiaistudio` and Code opens first. A configured grant always wins. `outputs/` does not contain the data or database root, so it is allowed; the store, key and `.env` stay refused. | `services/craft/defaults.ts`, `craftRegistry` |

## Where the code lives

| Concern | File |
| --- | --- |
| The 17 contracts, `craftArgv`, the validators, `craftPermissionFields`, `craftToolNeedsApproval` | `packages/shared/src/craftApps.ts` |
| Types (`CraftAppConfig`, `CraftSessionInfo`, `CraftAppState`, `CraftToolResult`, `CraftAppsResponse`) | `packages/shared/src/types/craft.ts` |
| JSON-RPC 2.0 over an injected line transport | `apps/server/src/services/craft/craftClient.ts` |
| The spawned transport, with tree kill | `.../craft/craftTransport.ts` |
| CLI + `instance.json` discovery | `.../craft/craftDiscovery.ts` |
| Lazy per-app sessions, idle close, `agentApps()` | `.../craft/craftRegistry.ts` |
| The resolved grant check | `.../craft/craftRoots.ts` |
| Wiring (flag, activity row, `stopCraftSessions()`) | `.../craft/index.ts` |
| The routes | `apps/server/src/routes/api/craft.ts` |
| The agent tool family | `apps/server/src/agentTools/craftTools.ts` |
| The approval decision | `apps/server/src/agentTools/toolPolicy.ts` |
| The panel's `tools` tab | `apps/web/src/components/panels/integrations/parts/lightbox/IntegrationCraftTab.tsx` |

The transport is a **newline-delimited JSON-RPC pipe written from scratch**, following the
house precedent (`adapters/sse.ts`, `adapters/wav.ts`, `services/social/xClient.ts`): an
injected line transport is what makes every branch testable without spawning a process.

## Turning it on

`LOFIAISTUDIO_CRAFT=1`, in either place:

- **`.env` at the repository root** (copied from `.env.example`), read once at startup — so restart the
  server, then reload the panel, because the directory is a query.
- **The shell** — `LOFIAISTUDIO_CRAFT=1 npm start` — which **wins over the file**, as it does for every
  key. The test runner ignores `.env` entirely, so a suite never inherits your local settings.

`1`, `true` and `yes` (any case) all count; anything else, including empty, is off. The flag is then
read **per request** (`craftRegistry.available()`), so once the server starts with it, turning it off
needs no restart — only the file does.

## The route ladder

| Answer | When |
| --- | --- |
| **200 + `{ enabled: false }`** | `GET /apps` while the flag is off — the panel draws its rows and says why |
| **503** | any mutation while `LOFIAISTUDIO_CRAFT` is off |
| **404** | an app id or a tool this build does not know |
| **400** | a config the app cannot honour, or a grant that contains the Studio's data |
| **409** | connect refused / no session for a tools read / **`approval-required`** |
| **502** | the app itself failed — quoted, not swallowed |

`approval-required` is a **message prefix** rather than a code: every route's error
envelope here is `{ success, error }` (a string), and a second envelope shape for one
route would be worse than a prefix a client can match.

## Three surfaces, one gate

| Surface | Approver? | What it gets |
| --- | --- | --- |
| **The panel** (`Integrations → Craft Suite`) | — (a human is the approver) | connect, the grants, and the `tools` tab's runner. Run stays disabled **with the reason beside it** until "This call changes the document" is ticked for a writing tool. |
| **Chat** (the socket) | yes — the approval card | `c_<app>_<tool>` for every app that is enabled, granted to the agent and either already holds a session or is opened by that explicit grant. A write is held until the card is answered. |
| **A room, a schedule, a workflow node** | **no** | the same tools, **reading only**. `craftReadOnlyAccess()` narrows each app to its reading tools before the list is built, so a write is not offered at all — and the loop would skip it anyway, which is pinned in `runner.test.ts`. |

Namespacing matters because `doc_new` exists in all 17 apps: a tool list is one flat namespace.

Only apps that are **enabled and ready** are offered. A human grant is the opt-in: when an agent
names an app in `craftAppIds`, the chat runner opens that app before building the tool list
(`craftAccessForAgent(..., { ensure: true })`), so an idle-closed session is repaired on the next
turn. A legacy agent with no allow-list still gets only the apps that already hold a session — the
Studio never spawns all 17 because a model might want one. A failed open is reported to the model
as an unavailable integration with the app's own words, not silently omitted.
`allowedTools: 'read-only'` (the default) removes every writing tool from the list rather than asking a
prompt to avoid it; `'all'` shows them and the approval gate holds each write.

**A surface with no approver cannot write, and says so by omission.** That is the existing rule — a
question nobody answers is a no — applied before the model is asked rather than after. A failed Craft
directory read contributes **no tools** rather than a failed run, the same rule the panel follows when
one source is unreachable.

The call's one Activity row (`craft.tool.called`) carries the app, the tool, the outcome and a measured
duration — **never the arguments**, which can be a document path.

## What is deliberately absent

- **A per-app request log.** One row per call is the whole record.
- **Per-agent Craft write scopes.** `Agent.craftAppIds` and `Agent.mcpServerIds` are real grants,
  but `allowedTools` (`read-only` / `all`) is still a property of the app, not of each agent. A
  per-agent write override would need a second field and a second approval story.
- **A vendor MCP SDK.** See the transport note above.
- **`solvecraft`.** Superseded by SolidCraft.
- **Editing a document through a chat without approval.** Every write is gated, by the
  tool's own annotations rather than by a list this repo maintains.

## Tests

| Area | File | Count |
| --- | --- | --- |
| The 17 contracts, `craftArgv`, the validators, the field lists | `packages/shared/src/craftApps.test.ts` | 56 |
| JSON-RPC framing, ids, errors, truncation, timeouts | `apps/server/src/services/craft/craftClient.test.ts` | 18 |
| The transport: spawn, lines, exit, tree kill | `.../craft/craftTransport.test.ts` | 14 |
| Discovery: install dirs, case variants, `instance.json` | `.../craft/craftDiscovery.test.ts` | 21 |
| Sessions: lazy open, idle close, `agentApps`, the call record | `.../craft/craftRegistry.test.ts` | 23 |
| The resolved grant rule | `.../craft/craftRoots.test.ts` | 9 |
| Teardown wiring, and the read-only access a room or a schedule gets | `.../craft/index.test.ts` | 12 |
| The routes: the whole ladder, and no token ever | `apps/server/src/routes/api/craft.test.ts` | 19 |
| The tool family: naming, the read-only filter, invoke shape, the narrowing | `apps/server/src/agentTools/craftTools.test.ts` | 14 |
| The approval decision | `.../toolPolicy.test.ts` (Craft block) | 5 |
| The loop: dispatch, hold, skip with no approver | `.../runner.test.ts` (Craft block) | 5 |
| A scheduled task: a read runs, a write is never offered, Craft alone opens the loop | `.../agents/agentTaskRunner.test.ts` (Craft block) | 3 |
| A room turn: the reading tools reach the loop, and nothing when there is no access | `apps/server/src/groupChatOrchestrator.test.ts` (Craft block) | 2 |
| The panel row states | `.../integrations/integrationHelpers.test.ts` (Craft block) | 9 |
| The editor's draft, patch filter and problems | `.../integrationEditorHelpers.test.ts` (Craft block) | 9 |
| The panel: pill, states, connect, axe | `.../IntegrationsPanel.test.tsx` (Craft block) | 4 |
| The `tools` tab: the grant fields, the approval gate, save, axe | `.../IntegrationLightbox.test.tsx` (Craft block) | 7 |
| **Opt-in:** the installed CLIs' own `mcp --help` | `.../craft/craftContract.test.ts` | 17 |

```sh
npm test -w @lofiaistudio/server -- src/services/craft src/routes/api/craft.test.ts
npm test -w @lofiaistudio/web -- src/components/panels/integrations
CRAFT_CONTRACT=1 npm test -w @lofiaistudio/server -- src/services/craft/craftContract.test.ts
```
