# Integrations

How the Integrations panel reports every external connection the Studio holds, why
it is a *directory over eight sources* rather than a list of one collection, and which
parts of the mock it deliberately does not do.

The eighth is the **Craft suite** — see `docs/context/artcraft.md` for the client half
(the MCP host, the flag contract and the approval rules). This file covers how the row
behaves in the directory.

## MCP host (generic stdio servers)

Beyond the Craft suite, the Studio can spawn **any** stdio MCP server:

- `mcpServers` is a new collection; `POST /api/mcp/servers` stores
  `{ name, command, args, cwd?, enabled }`.
- `POST /api/mcp/servers/:id/connect` spawns the process and reads `tools/list` through the same
  JSON-RPC client and line transport the Craft suite uses. `GET /api/mcp/servers/:id/tools` and
  `POST /api/mcp/servers/:id/tools/:tool` drive it.
- Enabled servers are offered to the agent tool loop as `mcp_<server>_<tool>`; a call follows the
  Craft annotation rules for approval (an unannotated tool is treated as a write). The host carries
  `annotations` through from `tools/list`; dropping them made every MCP tool look unannotated.
- `Agent.mcpServerIds` is the per-agent grant (absent = every enabled server, `[]` = none). The
  agent editor's Integrations section shows each server's live status, a grant checkbox, and
  Connect/Disconnect/Add; `GET /api/mcp/servers/status` is that read. A failed start is reported
  in the agent's capability prompt, not only logged.
- Rooms and scheduled tasks get the agent's grant narrowed to **annotated read-only tools**, the
  same no-approver rule Craft follows.
- **Stdio only.** An HTTP-only MCP server (for example the `http://127.0.0.1:8080/mcp` URL some
  Unity setups use) is not reachable through this host; use the server's stdio command or a
  stdio-to-HTTP bridge.
- **The add form prefills its working folder with the Studio's configured `outputs/` folder**
  (`GET /api/settings/storage-paths`). A value typed into the form wins; an API-created server with
  no `cwd` keeps the process's own working directory.

Unity MCP's installed package (9.4.6) ships a stdio server, so the Studio can spawn it directly:

```json
POST /api/mcp/servers
{
  "name": "Unity MCP",
  "command": "C:\\Users\\you\\.local\\bin\\uvx.exe",
  "args": ["--from", "mcpforunityserver==9.4.6", "mcp-for-unity"],
  "enabled": true
}
```

Start the Unity bridge first (**Window → MCP for Unity → Start Bridge**), then
`POST /api/mcp/servers/:id/connect`. The command is spawned **without a shell**, so `uvx.exe`
must be an executable path (or resolvable through PATH); arguments are separate array entries,
not one command string.

## Where it lives

| Concern | File |
| --- | --- |
| Panel root | `apps/web/src/components/panels/integrations/IntegrationsPanel.tsx` |
| Panel-local types | `.../integrations/types.ts` |
| Kind catalogue (labels, colours, the capability table) | `.../integrations/integrationCatalog.ts` |
| Pure logic (rows from eight reads, status, stats, filter, sort) | `.../integrations/integrationHelpers.ts` |
| Pure logic (draft ↔ record, patch, dirty, problem) | `.../integrations/integrationEditorHelpers.ts` |
| The eight reads | `.../integrations/hooks/useIntegrationSources.ts` |
| Row actions (validate / reconnect / sync / test / connect / toggle / remove) | `.../integrations/hooks/useIntegrationActions.ts` |
| The editor's draft | `.../integrations/hooks/useIntegrationDraft.ts` |
| Keyboard (`/` search, `Esc`) | `.../integrations/hooks/useIntegrationsHotkeys.ts` |
| Header · figures · pills · filter bar · grid · list · menu | `.../integrations/parts/**` |
| The editor (the mock's lightbox) | `.../integrations/parts/lightbox/IntegrationLightbox.tsx` |
| The Craft `tools` tab (grants + the runner) | `.../integrations/parts/lightbox/IntegrationCraftTab.tsx` |
| What the Settings page embeds | `.../integrations/parts/CloudProvidersSection.tsx` |
| View state (layout, category, filters) | `apps/web/src/stores/integrationsStore.ts` |
| Cloud provider queries | `.../integrations/hooks/useIntegrationSources.ts` (`useCloudProviders`) |
| Route | `/integrations` (`routes/routePaths.ts`), nav group **Manage** |

The panel used to be `CloudProvidersPanel.tsx`: a cloud-API-key list wearing the
Integrations name, with no tests and no folder. The redesign is what makes the title
true — five other sources the app already had were invisible in it, social accounts
joined as the seventh when the Socials panel shipped, and the Craft suite is the eighth.
**Replicate and Fal.ai were retired from `CLOUD_PROVIDERS`**: neither had an adapter, so
their rows could only offer a key field that led to a 404 at generation time. Their ids
remain in the `CloudProvider` union so an old stored row still type-checks.

## The eight sources

| Category | Source | Read | Real state |
| --- | --- | --- | --- |
| Cloud AI Providers | `CLOUD_PROVIDERS` (9) merged with stored keys | `GET /api/cloud-providers` | a key is stored? + `POST /:id/validate` |
| Local Engines & Models | the registered runtime adapters | `GET /api/runtimes` | `RuntimeStatus.connected`, `endpoint` |
| Inbox & Email | mailbox accounts | `GET /api/inbox/accounts` | `status`, `lastError`, `lastSyncAt` |
| Calendars | the two built-ins + one per account | `GET /api/calendarEvents/sources` | `CalendarSyncState.connected`, `needsCalendarAuth` |
| Chat & Relays | channels | `GET /api/channels` | `Channel.enabled`, `relay.phase`, `lastError` |
| Social Accounts | social accounts | `GET /api/social/accounts` | `SocialAccount.status`, `enabled`, `lastError` |
| Third-party Integrations | the `integrations` collection | `GET /api/integrations` | `status`, `category`, `environment` |
| Craft Suite (ArtCraft) | the 17 app contracts | `GET /api/craft/apps` | `installed`, `CraftAppConfig`, `CraftSessionInfo.state` |

Each read is the query its own panel already uses, so opening Integrations adds no
endpoint and React Query dedupes whatever is cached. A source that fails contributes
nothing rather than blanking the page.

**A cloud provider with no stored key is still a row.** That is the point of a
directory: you can see what is available before adding a key. The same rule is why
`GET /api/craft/apps` answers **200 with `enabled: false`** while `LOFIAISTUDIO_CRAFT`
is off instead of a 503: the panel draws all 17 rows and every one of them says the
integration is off, which is a screen a reader can act on.


## What each row's state means

`status` is derived per kind from the source's own field — never inferred:

| Kind | `connected` | `attention` | `unconfigured` | `disabled` |
| --- | --- | --- | --- | --- |
| cloud | a key is stored (or validated) | the provider refused the key | no stored row | — |
| runtime | `connected` | offline | — | — |
| account | `status: 'connected'` | `needs_auth`, with the server's `lastError` | — | `disconnected` |
| calendar | built-in, or the account's sync state says so | `needsCalendarAuth` | no calendar path yet | — |
| channel | relay `polling` / `connecting` | `retrying` / `stopped`, with `lastError` | — | `enabled: false` |
| social | `status: 'connected'` | `needs_reauth` / `error`, with the platform's `lastError` | `status: 'unchecked'` | `enabled: false` |
| third-party | `status: 'connected'` | `needs_config` | — | `disconnected` |
| craft | `enabled`, and a session is up (or will open on the first call) | the app refused to start, in its own words | the CLI is not on this machine | the flag is off, or this app's own switch is off |

`unconfigured` is deliberately **not** `disabled`: a provider with no key has never
been set up, while a channel the user turned off was. Collapsing them would make the
"needs attention" figure lie.

The chip shows the source's own vocabulary (`Live`, `Key stored`, `Needs sign-in`,
`Reconnecting`) while the *tone* comes from the derived status, so the chip and the
status filter can never disagree.

## What each kind can do

`KIND_CAPABILITIES` is the panel's central honesty rule — the same shape as the
Models panel's load semantics. A control that cannot act is not rendered, so a
`role="switch"` never announces an operable control that does nothing.

| Kind | Primary action | Configure | Switch | Remove |
| --- | --- | --- | --- | --- |
| cloud | Validate — `POST /api/cloud-providers/:id/validate` (only with a key) | the editor's credentials tab | **yes**, once a key is stored — `CloudProviderConfig.enabled` | the stored key — `DELETE /api/cloud-providers/:id` |
| runtime | Reconnect — `POST /api/runtimes/connect` | read-only inspector | none | none |
| account | Sync now — `POST /api/inbox/accounts/:id/sync` | the editor (IMAP/SMTP form) | none | none |
| calendar | Sync now — `POST /api/calendarEvents/sync/:accountId` (account calendars only) | read-only inspector | none | none |
| channel | Test — `POST /api/channels/:id/test` (+ Discover) | the editor | **yes** — `Channel.enabled` | `DELETE /api/channels/:id` |
| social | Sync now — `POST /api/social/accounts/:id/sync` | read-only inspector | **yes** — `SocialAccount.enabled` | none |
| third-party | — (nothing to ping, and no importer) | the editor | **yes** — `status` | `DELETE /api/integrations/:id` |
| craft | Connect / Disconnect — `POST /api/craft/apps/:id/{connect,disconnect}` | the editor (launch settings + folder grants) | **yes** — `CraftAppConfig.enabled` | none (nothing stored to delete) |

Five kinds have a stored on/off flag and therefore a switch; two do not. Removal is
offered only where this panel owns the row's lifecycle — mail accounts, calendars and
social accounts are removed where they were created, and a Craft app has no credential
to remove: its switch is the whole lifecycle the panel owns.

**A Craft row's states are ordered, and the order is the point.** "The integration is
off" is not "this app is not installed", and a disabled app is not a broken one, so the
row decides in this sequence: flag → installed → the app's own switch → the session →
ready. Two consequences worth knowing:

- **Enabled with no session reads `Enabled`, not "Not connected".** The registry opens a
  session on the first call, so "not connected" would describe a state a user never sees.
- **The chip is the source's words**, so a row can read `Not installed`, `Will not start`,
  `Enabled` or `Connected` while the tone still comes from the derived status.

**Social is an inspector with two live controls, and that is deliberate.** Its sync is
the same `POST /api/social/accounts/:id/sync` the Socials panel's *Sync now* calls
(a failed pass answers **502** with the platform's reason, so the row shows it), and its
switch writes `enabled`, the flag `dueAccounts` reads. But its *form* stays in the
Socials panel: which fields a social account has depends on the platform (a handle and
an app password for Bluesky, an app id, secret and refresh token for Reddit), so a
generic credentials tab here would be a second, worse editor. The subtitle is the
identity — `Bluesky · @lofi.bsky.social` — and not the follower count, which belongs to
the panel that captions its coverage.

The cloud switch is real, not a label: `createCloudAdapters` reads the stored flag and
leaves a disabled provider out of the registry entirely, so its key is kept but never
used. It appears only for a provider that has both a key and an adapter — and a
catalogue row with `implemented: false` (replicate, fal-ai) offers no key field, no
Validate and no switch, with its reason as the row's detail line.

**"Ping all connections"** re-probes the runtimes (one call for all of them) and
validates every stored cloud key. It deliberately does not touch mailboxes,
calendars or relays: each has its own per-row action, and a bulk mailbox sync is not
what a button labelled "ping" should do. The button is disabled, with a reason in its
tooltip, when there is nothing of either kind.

## What each figure means

| Figure | Definition | Coverage rule |
| --- | --- | --- |
| Connected | rows whose derived status is `connected`, out of every row | always; a bar shows the share |
| Needs attention | rows whose derived status is `attention` | the caption names the kinds ("1 local runtime · 1 chat relay") |
| Cloud keys stored | cloud rows with a stored key, out of the twelve in the catalogue | always |
| Relays live | channels with an enabled, live relay, out of the channels that exist | `0 / 0` reads "No chat channels configured" |

The mock's other two cards are **not** carried over. "Monthly requests 142.5k" has no
source — nothing measures per-integration traffic, and the Dashboard's `usageEvents`
measures *generation* requests, not integration calls. "Vault security: AES-256" was
a score for something unmeasurable; the encryption statement is now a caption on the
key count, where it is a fact rather than a metric.


## The editor

One panel-owned lightbox for **every** kind, opened through the store:
`openDrawer('integration', rowId, tab)`. `QuickDrawer` delegates the `'integration'`
kind to it exactly as it delegates `'agent'` to `AgentLightbox`, so the Tasks board's
"Connect", the command palette, the quick-create type select and this panel's own
buttons all land on the same surface.

`drawerEntityId` is an **integration row id** — `'cloud:openai'`, `'channel:abc'`,
`'calendar:acct-1'`, `'social:soc-1'`, `'craft:photocraft'` — rather than a collection id, because these rows are derived from
eight sources. A `null` id opens the source picker.

### Which tabs a kind really has

| Kind | Credentials & Endpoints | Sync Settings & Relay Rules | Tools & Folder Grants |
| --- | --- | --- | --- |
| cloud | API key (write-only), base URL; modalities read-only | **absent** — no such fields | absent |
| account | the IMAP/SMTP form, both passwords write-only | **present** — `syncEnabled`, `syncIntervalMinutes` | absent |
| channel | bot token (write-only); chat id read-only | **present** — `enabled`, `behavior`, attached agents | absent |
| third-party | name, category, environment, client-side ID, config JSON | **present** — `status` | absent |
| craft | CLI path, mode (headless/bridge), tool scope, live session facts | absent — a Craft app has no sync | **present** — the folder grants, and the runner |
| runtime | endpoint, version, models, VRAM — read-only | absent | absent |
| calendar | provider, calendar name, last sync — read-only | absent | absent |

A tab that would be empty is not rendered. The two inspector kinds open the same
shell, show their real facts, and say so in the footer: *"Read-only: this source has
no field to edit here."* with Save disabled — rather than a form that would write
nothing.

### The payload rules

`integrationEditorHelpers.ts` exists because a payload built inside JSX is a payload
nobody can test, and three of these hazards are real:

1. **A blank secret is never sent.** `PUT /api/inbox/accounts/:id` merges
   `{ ...existing, ...updates }`, so `{ imapPassword: undefined }` *erases* the stored
   password. The same shape applies to a cloud key and a channel token, so every secret
   field is omitted unless the user typed one.
2. **An empty key field is not a key.** The draft starts with `apiKey: ''` rather than
   the stored mask, so saving a base URL cannot wipe the key.
3. **A secret never leaves the client.** "Copy config JSON" strips them
   (`integrationCopyPayload`), and the preview rail renders no credential value at all.

`integrationPatch` is **total**: it never throws. It runs during render (through
`integrationDirty`), so a half-typed JSON blob must not take the editor down —
`integrationProblem` is what reports it. That bug was found by the editor's own test
suite rather than in use.

**A Craft patch sends only the fields the app takes.** `craftPermissionFields(def)` is
the authority on both sides — the tab renders those fields and nothing else, and
`integrationPatch` filters the payload through the same list, so a draft cannot post a
`writeRoots` for CADCraft (no grants) or a `paths` for PhotoCraft (read/write roots
instead). `mode` and `enabled` are always explicit, because VectorCraft and LightCraft
**attach to the open desktop app unless told otherwise** — a blank field must never be
read as "attach". A repeatable app gets a textarea (one folder per line) and a
non-repeatable one a single-line input, which is the same rule at the markup level.

A save re-seeds the draft only when the record's *content* changes **and** the user has
not typed, so a refetch cannot silently revert an edit — and the catalogue's keyless
placeholder is replaced the moment the stored config arrives. The editor's body is
gated on the six reads settling for the same reason: a form that is about to be
replaced should not accept input.


## Cross-panel

- **Settings** embeds `CloudProvidersSection` — the cloud rows, in the same grid — so
  the Settings page keeps its API-key card without nesting a whole panel inside another
  panel's card. Configure still goes through the same drawer: one editor, not two.
- **Tasks** reads the same `integrations` collection for its tracker dialog, which is
  why a third-party row's switch writes `status` rather than a new field.
- **Servers / Models** own the runtime list; this panel reads it and offers Reconnect,
  which is `POST /api/runtimes/connect` — a re-probe, not a process launch.
- **Chat → Channels** owns the Telegram token dialog and the agent picker, so the
  relay's editor links there for what it does not own instead of duplicating it.
- **Inbox** owns the mailbox sign-in (including the OAuth device-code flow), so the
  picker's "Mailbox" and "Calendar" cards navigate there rather than offering a form
  that could not complete a sign-in.

## API

Almost no new routes: the panel is a reader and a caller of what already exists, plus
the Craft control surface the eighth source needs.

| Route | Used for |
| --- | --- |
| `GET /api/cloud-providers`, `PUT/DELETE /api/cloud-providers/:id` | the cloud rows, their key and base URL |
| `POST /api/cloud-providers/:id/validate` | Validate, and Ping all |
| `GET /api/runtimes`, `POST /api/runtimes/connect` | the runtime rows, Reconnect |
| `GET /api/inbox/accounts`, `PUT /api/inbox/accounts/:id`, `POST /api/inbox/accounts/:id/sync` | the mailbox rows, their editor and Sync now |
| `GET /api/calendarEvents/sources`, `POST /api/calendarEvents/sync/:accountId` | the calendar rows, Sync now |
| `GET /api/channels`, `PUT/DELETE /api/channels/:id`, `POST /api/channels/:id/{test,discover}` | the relay rows |
| `GET/PUT/POST/DELETE /api/integrations[/:id]` | the third-party rows (the generic CRUD surface) |
| `GET /api/craft/apps`, `PUT /api/craft/apps/:id` | the Craft rows, their launch settings and folder grants |
| `POST /api/craft/apps/:id/{connect,disconnect}` | Connect / Disconnect |
| `GET /api/craft/apps/:id/tools`, `POST /api/craft/apps/:id/tools/:tool` | the `tools` tab's list and the runner |

The Craft routes are 503 while `LOFIAISTUDIO_CRAFT` is off — except `GET /apps`, which
reports the flag in its body. See `docs/context/artcraft.md` for the whole ladder.

## Not implemented (deliberate)

- **A per-integration request count.** Nothing measures it. The Dashboard's
  `usageEvents` measures generation requests, not integration traffic.
- **A "vault security" score.** Key storage is AES-256-GCM (`KeyProvider`), which is a
  fact about the implementation, not a metric; it is a caption.
- **A health percentage.** The figure is a count of rows in a failing state, with the
  kinds named — a percentage of a mixed denominator would say nothing.
- **A switch for runtimes, accounts or calendars.** None of them has a stored on/off
  flag, so the row shows its real state and its real action. (Cloud *does* have one now
  — `CloudProviderConfig.enabled`, filterable by `createCloudAdapters` — so its switch
  is real.)
- **Per-row ping latency.** `validateConnection()` returns a boolean. The panel shows
  the **measured** round trip of the action just run, and never a stored "38 ms".
- **A tracker list with Linear/Jira/Notion "connected".** There is no importer
  (`docs/tasks-board.md`), so those platforms appear only if a real `integrations` row
  exists, and the mock's "Connect & import" is absent.
- **Relays for Slack, Discord, WhatsApp or Matrix.** `IMPLEMENTED_CHANNEL_PLATFORMS`
  is `['telegram']`; a channel that does not exist is not rendered.
- **A theme toggle.** The shell owns theming (`Layout`), so the mock's 🌓 button is not
  duplicated here.
- **Adding a mailbox, a calendar or a relay from the picker.** Each needs a sign-in or
  a token dialog that lives in its own panel; the picker routes there instead.

## Tests

| Area | File |
| --- | --- |
| Rows from the eight reads, status derivation per kind (including a social account's four states and a Craft app's five), the capability table, stats, attention caption, filter, sort | `.../integrations/integrationHelpers.test.ts` |
| Kind metadata, the capability table pinned, colours, category counts, option tables | `.../integrations/integrationCatalog.test.ts` |
| Draft ↔ record, the patch rules (secrets! and the Craft grant filter), problems, dirty, copy payload | `.../integrations/integrationEditorHelpers.test.ts` |
| Panel wiring: every source renders, pills, search, status, layout, validate, the switches, ping all, a social sync, a Craft connect, configure routing, empty states, axe | `.../integrations/IntegrationsPanel.test.tsx` |
| The editor: the picker, the tab matrix per kind, read-only kinds, the payload rules, the `tools` tab's approval gate, `Ctrl+S`, the discard guard, axe | `.../integrations/parts/lightbox/IntegrationLightbox.test.tsx` |
| The drawer's delegation contract for the `'integration'` kind | `apps/web/src/components/layout/QuickDrawer.test.tsx` |
| Generic MCP host: connect/list/call, agent exposure, annotations, per-agent filter, failure retention, status list | `apps/server/src/services/mcp/mcpHost.test.ts` |
| MCP tool dispatch in the agent loop | `apps/server/src/agentTools/runner.test.ts` |
| The `/status` route ordering | `apps/server/src/routes/api/mcp.test.ts` |

```sh
npm test -w @lofiaistudio/web -- src/components/panels/integrations
npm test -w @lofiaistudio/web -- src/components/layout/QuickDrawer.test.tsx
npm test -w @lofiaistudio/web -- src/components/panels/settings
```

The panel tests drive the wire with MSW (`@/test/msw`), so the eight reads are the real
contract: a panel that stopped asking for one of them would fail there rather than
render an empty category. `IntegrationsPanel.test.tsx` waits on a `ready()` helper
rather than on a card existing, because the catalogue's cloud rows render *before*
their stored configs arrive — asserting at that moment would race the query.

