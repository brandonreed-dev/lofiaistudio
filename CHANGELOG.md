# Changelog

All notable changes to LoFi AI Studio are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- **The Chat panel has a real prompt library, separate from its templates.** The old "Prompts" tab
  was the saved-setup browser, so it showed templates under the wrong name; Chat now has **Templates**
  (provider/model/parameters/system prompt snapshots) and **Prompts** (reusable prompt text), both
  counted in the tab strip. The composer's **Prompts** button opens a menu that fills the message box
  from a saved prompt or saves the current draft as a new one, with a **Manage prompts** jump to the
  tab. New chats also show four **Suggested prompts** below "What are we working on?", matching the
  image panel's starter cards.
- **Every generation composer now has the same Prompts menu.** Image, Video, 3D Models and the Audio
  Text-to-Speech tab open the shared choose/save/delete popup from a **Prompts** button beside their
  reference/start-frame control; the generation panels save the current prompt (and its negative
  prompt where they have one), while TTS saves the current text. Audio's old split Snippets dropdown
  and Save snippet button are replaced by this single menu.
- **Agents can see and use ArtCraft and MCP servers.** The capability prompt now starts with an
  `Integration status` section naming ready integrations **and** the ones an agent was granted but
  cannot use, with the reason (`enabled but not connected`, `not installed`, `not enabled`, the MCP
  server's own start error, `integration is off`). An explicit `Agent.craftAppIds` grant opens the
  Craft session on the agent's next turn, so a ten-minute idle close no longer makes WordCraft
  disappear; a legacy absent list still reads only the apps that already hold a session. `Agent` gains
  `mcpServerIds` with the same absent/`[]` semantics, the Agent editor gains per-server grants,
  Connect/Disconnect, live status and an **Add MCP server** form with a Unity preset
  (`uvx --from mcpforunityserver==9.4.6 mcp-for-unity`), and `GET /api/mcp/servers/status` is the
  editor's read. MCP tool annotations are preserved (an unannotated tool stays a write), failed MCP
  starts keep their reason instead of reverting to `off`, and rooms/schedules get the agent's grant
  narrowed to annotated read-only tools.
- **The agent editor preserves legacy integration grants.** `AgentDraft` carries
  `craftAppIdsUnset` / `mcpServerIdsUnset`, so renaming an agent saved before those fields existed
  omits them instead of writing `[]` and silently revoking its access.
- **Craft and MCP default to the Studio's configured `outputs/` folder.** A root-taking Craft app
  with no folder grant launches with `outputs/` (created on open), so its files appear in Storage
  and Code without a second path to remember; a configured grant still wins. The MCP add form
  defaults its working folder to the same location. The resolved grant guard still refuses a root
  that contains the data or database directory, so the store, key and `.env` remain protected.

### Fixed

- **ComfyUI 3D models resolve again when the same checkpoint is also listed as an image.**
  `CheckpointLoaderSimple` and `ImageOnlyCheckpointLoader` read the same checkpoints folder, so
  `hunyuan_3d_v2.1.safetensors` appears twice. The image picker no longer offers that 3D checkpoint, and
  model resolution now takes the requested modality into account, so a 3D request selects the 3D row
  instead of failing the modality check with "3D model not found".
- **TTS models that do not use voice packs no longer fail synthesis, and single-voice
  models actually speak with their bundled voice.** The client now sends only a voice
  the selected model advertises, so switching from Kokoro to MMS-TTS cannot carry a
  stale pack name. The server discovers packs in `voices/`, `spkemb/` and
  `speaker_embeddings/`, passes SpeechT5/Supertonic the pack's **bytes** instead of a
  bare name that transformers.js tried to `fetch`, ignores the option for VITS/MusicGen,
  and defaults a single-voice model to its first pack. A missing pack now produces a
  clear "needs a voice pack" error instead of a low-level synthesis failure.
- **The Chat parameters drawer has one Parameters header, not two.** The drawer used to wrap
  `TextParamsPanel` in a second "Parameters" shell, so the pane showed a border, a heading and a close
  button around another bordered card with its own heading. It now uses the same shared `ParamsPanel`
  as Image/Audio/Video/3D — one icon + heading and one close button — with Save Template in the rail's
  footer.
- **A Craft or MCP approval card no longer renders `undefined` as its kind.** `ChatApprovalRequest`
  and `ApprovalCard` know `craft` and `mcp`, and the MCP family gets its own policy kind and reason.
- **Scheduled and manual agent tasks use the same tool-capability probe as chat** instead of
  requiring Ollama, so an agent on llama.cpp, Unsloth, an OpenAI-compatible server or a cloud
  provider can use its skills, Craft apps and MCP servers on a schedule.

## [0.2.0] — 2026-11-14 (the first desktop release)

### Added

- **A desktop app (Electron), folded into this release.** A new `apps/desktop` workspace wraps the
  existing server + web UI: the main process launches the server as a `utilityProcess` child, opens a
  hardened, sandboxed window on the server's own origin (`http://127.0.0.1:<port>`), and injects the
  per-launch transport token through a `contextBridge` preload — no web-code change and no
  Electron-only security path. The server now serves the built web app (`services/serveWeb.ts`) with
  a strict Content-Security-Policy, and the window denies external navigation and all permissions.
- **First paint makes zero outbound requests.** The Google Fonts CDN was removed from `index.html`;
  UI text uses a system font stack and code uses the system mono stack, so the License panel's
  "Outbound traffic: None" claim holds, and a strict CSP is now attached to the served document.
- **A `studio` skill kind, and sixteen operations behind it.** A skill could describe an HTTP call or a
  workflow, or record a skip; it can now name an **in-process operation** — `model.text`, `ai.ask`,
  `studio.runtime_status`, `board.create_task`, `calendar.create_event`, `knowledge.search`,
  `audio.transcribe`, `voice.speak` and the rest — which the server executes. `Skill.executionType` gains
  `'studio'` and `Skill.operation` names the operation; the requirements (does it need a model? a
  runtime? does it write?) live on the operation table in `packages/shared/src/studioOperations.ts`, not
  on the skill, so there is one place to look and no way for the two to disagree.
  `services/skills/studioSkillExecutor.ts` is reached from the panel's Execute, an agent's tool loop and
  a workflow's `skill` node, and every generation it performs is recorded through
  `measureUsage({ source: 'skill' })`. Its handler map is a total `Record` over the operation union, so a
  new operation fails to compile until a handler, a label and a requirement exist.
- **An app that is usable, and installable, from a phone.** Mobile support is a **client**: the
  server needs `node:sqlite`, a filesystem and three native modules, so nothing runs on iOS or
  Android and `docs/context/mobile.md` says so first. What landed: `LOFIAISTUDIO_LAN` now pairs
  with a **device credential** — a session or `lofi_` token is accepted at the transport gate and
  the `/ws` upgrade in place of the per-launch secret (one resolver, `resolveBearerCredential`, so
  the two gates cannot disagree; `read` tokens still cannot open a socket) —
  `GET /api/mobile/host` + `POST /api/mobile/pair` behind **Settings → Mobile access**, and the
  pairing shows its token once so it is revoked in the Users panel like any other. Fixed on the way:
  **navigation was unreachable below 700 px** (the sidebar was translated off-canvas and the only
  toggle drove a desktop grid column), so there is now a real drawer with a scrim that closes it, is
  `invisible` while closed, and closes on navigation or Escape. The shell gained safe-area insets,
  `100dvh`, and an installable PWA surface: manifest, icons, `theme-color` for both schemes, and a
  service worker that caches **the shell only** — never `/api` — and answers an unreachable host with
  a page that says so.
- **A `defaults/` bundle that a fresh install starts with.** The repository ships nineteen skills and two
  workflows as one readable JSON file each (`defaults/skills/<id>.json`, `defaults/workflows/<id>.json`).
  The first boot imports them; every boot after **reconciles** by content hash, which is why a default
  you edited stays edited (the bundle reports `kept-local-edits` and stops managing it), a default you
  deleted stays deleted (`removed-locally`, never resurrected), and an upstream file that changed is
  updated. `LOFIAISTUDIO_BUNDLE_DIR` points at another bundle; set it empty to load none, which is what
  the test suite does so its assertions cannot drift with the shipped files. `GET /api/seed` reports the
  outcome, and each boot that changes something writes a `seed.bundle.applied` activity row.
  A bundle is validated as a whole before anything is written: a `seed.`-prefixed id must match its
  filename, a workflow's `skill` nodes must reference skills the bundle ships, and a ComfyUI import is
  refused as a default.
- **Bundled model weights, read as a second models root.** `defaults/models/<modality>/` is scanned
  beside the user's own directory, primary first — so a copy you downloaded shadows a shipped file with
  the same name — and `DELETE /api/models/local/…` answers **409** with the reason for a bundled file
  instead of "File not found". Downloads only ever write to the user's root; `defaults/models/*` is
  gitignored, because multi-gigabyte weights belong in a release artifact rather than a history.
- **Workflow prompts are templated.** A model node's prompt was sent verbatim, so no workflow could use
  one node's answer in the next node's prompt. `model.text`, `model.image` (prompt and negative prompt),
  `model.video` and `model.audio.tts` now render `{{nodeId.field}}` against the outputs of their own
  upstream nodes, and `{{field}}` against the run's input. The rule moved to
  `packages/shared/src/template.ts` and `output.toast` uses the same function, so the two cannot
  disagree — including on the one that matters: an **unresolvable** placeholder is left visible rather
  than replaced with an empty string, because a prompt that quietly loses a clause means something else.
  A template is a reference, not an expression: no indexing, no arithmetic, no calls.
- **Branches execute, and a skip now stops its own chain.** `logic.branch` compares two rendered values
  (`left`, `operator`, `right` — ten operators, none of them JavaScript), `logic.transform` renders a
  template into `value`, and `logic.merge` records which incoming paths were live. Skipping became
  load-bearing: a node whose **every** incoming edge is dead does not run and records
  `{ skipped: true, reason: 'No live upstream path' }`, which is what makes a branch mean anything.
  **This is a behaviour change worth knowing:** a chain whose first step skipped (no model, disabled
  skill) used to run its second step anyway, against an unresolved `{{placeholder}}`; it no longer does.
  Branch arms are routed by edge label (`'true'` / `'false'`, with unlabelled meaning the true arm), so
  a graph drawn before this keeps following the path it followed then.
- **The branch floor is green, and it was earned rather than lowered.** The server's global branch
  threshold had been red since before this work (83.41 % against a 84 % floor, ~55 uncovered branches on
  a ~10 200-branch tree). The fix was coverage, not a number: the Reddit client's **tolerant parsing**
  (every optional field in `json`, `errors`, `data` and an inbox row — each one a `TypeError` waiting to
  happen) and `socialSyncService`'s **platform differences** (Reddit reports karma so no follower
  snapshot is written, X has no inbound reader at all, Bluesky's notifications carry optional fields).
  Measured **93.51 / 84.1 / 94.43 / 94.93** with the gate at exit 0. `scripts/uncovered-branches.cjs`
  prints the branches a run did not take, per file, which is how the two targets were chosen instead of
  guessed.
- **A skill's instruction is a field, not a convention.** `text.complete` accepts `system`, prepended to the
  prompt because this build's adapters have no separate system channel — so a skill like `text.redact_pii`
  puts *how to answer* in `system` and leaves `prompt` for the user's text. All nine shipped `text.*`
  skills use it (the older ones used to embed the instruction in their `prompt` default and expect the
  user to append theirs), and a skill without one behaves exactly as before.
- **A client mistake is no longer a server fault.** `fail()` defaulted everything to 500, so an unknown
  model id read as an outage in the log and in the client. `StudioRequestError` carries a status and
  `fail()` honours it: unknown model → **404**, runtime not running → **503**, unsupported provider or
  an unhandled modality → **400 / 501**. Four tests asserted the old 500 — they were the bug's own
  documentation — and the e2e smoke now asserts the 404 as well as the message.
- **The defaults have a surface.** `GET /api/seed` had no consumer in the app: what the bundle shipped, what
  you edited (`kept-local-edits`), what you deleted (`removed-locally`) and any broken default file were
  visible only in an Activity row that scrolls away. The Skills panel now carries a **Defaults from the
  Studio** card — counts by outcome, the managed rows on demand, bundle issues in red, and the directory
  it read — and renders **nothing** when bundling is off, which is the ordinary case for a packaged
  install. Re-running the import mid-session stays out of scope: the pass is a boot step, and a write
  endpoint needs a decision about what reconciling does to panels already open.
- **The bundle covers every operation, and its workflows demonstrate the runner.** Seven more skills —
  `image.generate`, `board.update_task`, `inbox.recent`, `knowledge.index_folder`, `text.redact_pii`,
  `text.diff_explain`, `text.outline` — close the gaps between the sixteen operations the server
  implements and the content it shipped, and a new test asserts the invariant directly: every operation
  that can stand alone has a default skill, so a new one now fails a test until it has content. Four
  workflows exercise what the runner learned in this pass: `batch-summarise` (a `logic.loop` over a body
  workflow), `digest-if-anything` (a `logic.branch` whose false arm is skipped), `voice-memo-to-minutes`
  (`model.audio.stt` chained into `model.text`), each run in tests from the shipped files rather than a
  fixture.
- **A config that is one placeholder no longer stringifies its value.** `iterable: '{{items}}'` went
  through `resolveTemplate`, and `String(['a', 'b'])` is `"a,b"` — so a two-item batch iterated once.
  `lookupTemplatePath` exposes the lookup without the string conversion, and the loop uses it. Found by
  running the shipped `batch-summarise` workflow against a real array, which is the argument for testing
  content with the runner rather than only validating its shape.
- **A model the Studio ships is visible, and says so.** `BaseModel.bundled` is set by both built-in engines
  for a model they found past the first models root, `GET /models/local` now lists both roots and marks its
  rows, the Models table shows a "Bundled with Studio" chip, and the details drawer's Delete is **disabled
  with the reason** instead of offering a button whose only outcome was the server's 409. A name present in
  both roots stays one row and is *not* bundled: the copy on disk is the user's, and deleting it was
  always theirs to do.
- **`logic.loop` executes, so every node type the palette draws now runs.** The loop is a bounded map:
  it runs a **body workflow** the node names once per item, handing that run `{{item}}` and `{{index}}`,
  and records `{ iterations, truncated, results }`. Iterating the nodes drawn *below* the loop would mean
  re-running part of the graph inside its own execution loop — a second runner, not a node — so the body
  is a separate graph and each iteration is the nested run `utility.subworkflow` already performs and
  guards (depth included). The list is a JSON array, a rendered JSON array, or one item per line; a value
  that renders to JSON that is not an array is a skip that says so, an empty list records
  `iterations: 0` rather than a skip, `maxIterations` stops the loop with `truncated: true`, and the
  runner caps any loop at 200 iterations whatever the node asks for.
- **An agent can be a step in a graph.** `agent.ref` — silent until now — runs one agent
  turn through `runAgentTask`, the same entry point the Agents panel's ▶ Run and a cron schedule use, so a
  graph inherits the agent's own model, system prompt, and the skills and workflows it is allowed to use
  instead of re-implementing a prompt. The prompt is rendered (`{{node.field}}`), the reply is the node
  output, and the run is recorded as `trigger: 'workflow'` with `workflowId` / `workflowRunId` / `nodeId`
  — the same provenance a skill run carries — so the Agents panel can say what asked. An agent that does
  not exist, has no model, or whose model is not connected is recorded on the node; the run still
  finishes.
- **Branch arms are authored in the editor now.** A `logic.branch`'s arm lives on the edge that leaves
  it, so selecting that edge gives the inspector `if true` / `if false`; the label round-trips through
  `workflowToFlow` / `flowToWorkflow` and `isFlowDirty` counts a changed arm as an edit. That last part
  was the bug the tests caught: without it the canvas called itself clean after an arm changed, Save
  stayed disabled, and the label would have been lost on the way out. A graph can now be built entirely
  in the UI instead of by hand-editing JSON.
- **The branch and transform editors stopped promising JavaScript.** They asked for a "Condition (JS
  expression)" and a `(input) => …` function, which the server could only honour by evaluating
  user-supplied code in-process — the decision the Code panel's `▶ Run` is still waiting on. Both nodes
  take declarative config now, the editor asks for exactly that, and `packages/shared/src/branch.ts`
  holds the operator list the editor's select and the runner's switch both read.
- **A workflow can mail its own result.** `output.email` — the last silent output node — now sends
  through the Inbox's SMTP path, using the first **connected** account (or `config.accountId`), which
  is the same rule password reset follows, so a workflow cannot send from an account the Inbox has not
  verified. `to` (comma-separated), `subject` and `body` are rendered; no recipient and no connected
  account are skips that name the gap, and a transport failure is recorded on the node rather than
  failing the run.
- **Two more node types execute: `utility.subworkflow` and `utility.comment`.** The subworkflow node
  runs another workflow **and awaits it**, with `inputMapping` rendered and passed in, recording
  `{ workflowId, runId, status }` — awaited rather than fire-and-forget like a workflow skill, because
  composition is the point and the next node has to be able to use the child's run. That makes a cycle
  a hang instead of an error, so depth travels in the run input under `__subworkflowDepth` and a node
  five levels down skips with a reason that asks about the cycle. A comment node now records its
  rendered `text`, so the Output tab shows what the author wrote and `{{c1.note}}` works downstream.
- **Templating reaches every node that reads text, and a `utility.http` node executes.** The `{{…}}` rule
  now renders a `skill` node's `input` (as a whole object, numbers and booleans untouched), an
  `utility.http` node's `url`, `headers` and `body`, `output.note`, `output.file`'s filename — before
  the name is sanitised, so a rendered name cannot slip past that step — and `output.database`'s label.
  `utility.http` was another node type the palette drew and the runner ignored: it is now one
  `fetch` through `safeFetch`, the same SSRF guard HTTP skills use, with a refusal recorded on the node
  rather than failing the run.
- **A speech-to-text node, so a workflow can transcribe what it just said.** `model.audio.stt` was one of
  nine node types the palette offered and the runner ignored. It needed no new plumbing — the adapters
  already transcribe for the Audio panel — so the branch reads `config.audioData` (a data URL, the same
  shape `POST /audio/transcribe` takes), passes `language` / `translate` through, and templates the
  audio, which is what makes a speak-then-transcribe chain expressible.
- **`DELETE /api/models/local/:modality/:fileName` deletes the user's copy again.** The guard that
  refuses to delete a file the Studio ships consulted the bundle *first*, so a name the panel listed
  from the user's own models root became undeletable as soon as the bundle happened to ship the same
  file. The order is now: does the user own it (then it is theirs to delete) → does the bundle ship it
  (then 409 with the reason) → otherwise 404. `isSafeModelFileName` is one predicate behind the route's
  400 and the manager's traversal guard, instead of two copies of the same check.
- **Group chat runs on any chat-capable runtime.** A room used to be wired to the Ollama
  adapter, so llama.cpp, Unsloth and cloud providers could not take part even though single
  chats could. Each turn now resolves its own agent's model through the same registry a chat
  turn uses; the agent tool loop still runs only on Ollama, and a turn without it records
  `toolsEnabled: false` rather than implying its skills ran. Failed turns (a model nothing can
  serve) are recorded as failed runs instead of disappearing, and an empty room is refused.
- **`email.needs_reply` now fires from a real source.** The Inbox's smart-view rule moved to
  `packages/shared/src/inboxRules.ts`, and `EmailAIService.classifyMessage` emits the event when the
  classification it just cached wants an answer — no extra model call, and no background
  classification of a mailbox nobody asked about. The Jobs picker now offers it.
- **Six more cloud providers generate instead of just accepting a key.** Together.ai, Stability AI
  (images), ElevenLabs (TTS), OpenCode Console and OpenCode Go (one subscription gateway in two
  plans) and Cline (`api.cline.bot`) all have adapters now; the Integrations catalogue is twelve
  rows, ten of which can run. `replicate` and `fal-ai` stay in the catalogue with
  `implemented: false` and their reason on the row, rather than a key field that leads nowhere.
- **A stored on/off switch for cloud providers** (`CloudProviderConfig.enabled`). A provider
  switched off keeps its key but leaves the adapter registry, so it is never selected; the
  Integrations panel's switch now writes something.
- **Personal API tokens** (`lofi_…`) and **password reset by mail**. A token authenticates beside a
  session token, carries `read`/`write` scopes enforced in `requireAuth`, is stored as a hash with a
  visible prefix, and is revoked — not deleted — so the list can explain it. Reset mints a
  single-use 30-minute code, mails it through the Inbox's SMTP account, answers identically for an
  unknown address, and revokes every session *and* token on success. The Users lightbox's
  *Sessions & tokens* tab mints, reveals once, and revokes.
- **Embeddings without an external runtime.** The built-in `transformers.js` adapter now scans
  `models/embeddings` and runs `feature-extraction` models (`all-MiniLM`, `bge-*`, `nomic-embed-*`),
  and llama.cpp gained `embedTexts` through a dedicated `LlamaEmbeddingContext`. A vector index no
  longer needs a server running.
- **Slack channels, and one relay contract behind every platform.** `services/channels/relay.ts` now
  owns the lifecycle — a 5 s → 10 min exponential backoff with ±20 % jitter, `unref()`ed retry
  timers, status bookkeeping, and a guard that refuses another platform's channel — while a platform
  supplies only its transport. Telegram was refactored onto it unchanged; Slack arrived on it as
  Socket Mode (bot token for `chat.postMessage`, app-level token for `apps.connections.open`, the
  envelope acked before the agent runs, our own posts filtered out). `Channel.appToken` is encrypted
  and masked like `botToken`, the add dialog asks each platform for the credentials it actually
  needs, and WhatsApp/Teams now say they need a public webhook instead of "coming soon".
- **Discord and Matrix channels.** Discord runs on the Gateway (heartbeat from `HELLO`, `IDENTIFY`
  with the intents, `READY` as the healthy pass, `INVALID_SESSION` fatal, and the Message Content
  intent named when text arrives empty); Matrix runs on `/sync` long polling, priming the cursor so
  history is not replayed and saving it after each batch, with its homeserver URL stored in the
  clear beside an encrypted access token. Both plug into the same relay contract, so all four
  platforms share one backoff, one teardown and one status row.
- **Google calendar sync, and Google sign-in.** Gmail's calendar now syncs through the Calendar
  REST API (`singleEvents` expansion, RFC3339 instants read through their offset, all-day dates taken
  verbatim, `PATCH` for edits) beside Microsoft Graph and CalDAV. Google's device flow is enabled:
  it is a confidential client, so the modal asks for a client secret (or the server reads
  `GOOGLE_OAUTH_CLIENT_SECRET`) and refuses a sign-in it cannot finish before the user is sent to a
  code screen. Gmail keeps the app password as its default method and offers Google sign-in second.
- A test suite for the Workflows triggers view (8 tests) and for the workflows view store.
- **An opt-in end-to-end smoke** (`npm run test:e2e`, outside `npm test`): it builds the app with
  `createApp()`, serves it on an ephemeral port with the WebSocket router attached, and walks the first
  run in the order the guards apply — `/health` without a token, `/api` refused without the launcher
  token, `/ws` closed 1008 without it and open with it, registering the owner, the session gate that
  registering switches on for **both** `/api` and `/ws`, and one chat message that must come back
  structured (a completion, or an error naming the model). It found I-29 on its first run: an unknown
  model is reported as a 500, so a client mistake reads as a server fault.
- **Phase 6's web-coverage tranches** — forty-nine suites where there were none (310 tests): the
  workflow editor's state machine (canvas reset keyed on the workflow, add-node cascading, the trigger
  rule, save-then-run) and its hotkeys, the canvas stage and the tab that owns its overlay, version
  history, the project editor's hotkeys, the route table and its auth gate, the command palette, every
  download helper, the editor's dark-mode flag and shiki highlighting, the ComfyUI workflow card in
  all three panels, the generating-tile clocks, the run history and its poll, the code diff, the
  storage grid, the image history and template tabs, the skills grid, categories, grant, test, version
  and overview tabs, the server discovery dialog and dependency view, and the auth endpoints — plus a
  CodeMirror host suite that mounts the **real** editor in jsdom. `apps/web` moves
  73.44 / 64.88 / 71.03 / 73.41 → **78.71 / 69.26 / 75.85 / 78.85** across 237 files and 2 732 tests;
  no source file is left at 0 %, and the workspace floor is ratcheted from 72 / 64 / 70 / 72 to
  **78 / 69 / 75 / 78**. `src/app.tsx` (the Vite bootstrap) is the one exclusion, with the reasoning
  the server workspace already applies to its `index.ts`.

### Changed

- **The minimum Node.js version is now 22.13.** The Studio store is SQLite through
  `drizzle-orm/node-sqlite` on Node's built-in `node:sqlite`
  (`apps/server/src/db/index.ts`), and that module is unavailable before 22.13
  without `--experimental-sqlite`. The previous `engines` value (`>=20`) and the
  README's `Node.js 18+` could not start the server at all; both are corrected, a
  `.nvmrc` pins 24, and CI now runs the floor (22) and the active LTS (24) instead
  of a version the app cannot boot on.
- `CHANGELOG.md` added; all four workspace manifests move to `0.2.0`.

### Fixed

- **Three defects the paired-client smoke found, and no unit test could.** They were all invisible
  because each piece was individually correct:
  1. **A phone could not sign in at all.** `/api/auth/status` and `/api/auth/login` required the
     launcher token — the very credential a phone does not have — so the sign-in screen answered
     401 before any device existed. Those two paths, plus the two password-reset routes, are now
     token-exempt (rate-limited, identical answers, nothing granted without a password);
     `/api/auth/register` stays gated, so a network page cannot claim a fresh install.
  2. **`/api` was gated twice with different options.** `app.ts` mounts the gate before any body is
     parsed (S-6) and the API router mounts it again for the suites that mount only the router; the
     app-level copy kept the launcher-only default, so a paired phone's session was refused before
     the router's device-credential hook could accept it. Both now use one factory.
  3. **A `read`-scoped token could write.** Scope was enforced in `requireAuth`, which the
     collection routes (tasks, agents, workflows…) do not mount — so the one promise a scope makes
     was false on most of the API. `enforceApiTokenScope` now runs on the whole `/api` mount.
  Pinned by `scripts/mobile-smoke.mjs` (`npm run test:mobile`, 17 checks, self-hosting) plus
  `app.test.ts` cases for both mounts and for the scope guard.
- **A Draco- or KTX2-compressed glTF could not be previewed.** `@google/model-viewer` 3.x
  hard-codes Google's decoder CDN for both, and the strict CSP (`script-src 'self'`) refused the
  request — failed closed rather than leaked, but still a broken 3D preview. The decoders now ship
  in `apps/web/public/decoders/`, copied from the `three` release model-viewer resolves against, and
  `model3dDecoders.ts` points both loaders at them through `CachingGLTFLoader`'s static setters.
  **No CSP was relaxed:** the loader fetches from its own origin (`connect-src 'self'`), assembles a
  blob worker (`worker-src 'self' blob:`) and compiles the wasm inside it (`'wasm-unsafe-eval'`) —
  every directive the document already carried.
- **A packaged install reported no licence.** The server walked up from `apps/server/dist/services`
  for `LICENSE`, but `electron-builder` ships it at `<resources>/LICENSE`, beside the server rather
  than above it, so the License panel lost the holder and the version. `LOFIAISTUDIO_LICENSE_FILE`
  joins the web/bundle overrides, set by the launcher; the manifest is then read from beside the
  licence and never walked up for, so a packaged build that lost its file reports a miss instead of
  the developer's repository copy.
- **`npm run format:check` was red on the marketing pages.** Three hand-authored landing documents
  (`marketing/website/v1|v2|v3`) are laid out by hand and Prettier reflowed them into a ~2 000-line
  diff; they are not app source and are imported by nothing. They are ignored beside `marketing/deck/`
  for the same reason, with the reason written down in `.prettierignore`.
- **The packaged desktop app could not start.** Two assumptions in `electron-builder.yml` were wrong,
  and the first packaged run is what said so: npm does not hoist everything (`drizzle-orm` lives in
  `apps/server/node_modules`, so the packaged server died on `Cannot find package 'drizzle-orm'`
  before binding a port), and the workspace links under `node_modules/@lofiaistudio/` are **absolute**
  on Windows, so a shipped `shared` pointed at whatever machine built the artifact. The server's own
  `node_modules` now ships beside it, `@lofiaistudio/shared` ships as a real directory at the path
  the server imports it from, and the copied symlink tree is filtered out. Verified by booting the
  packaged server from `release/win-unpacked/resources` with the launcher's env: `/health` 200,
  `/api/license` returns the holder and `0.2.0` from `resources/LICENSE`, and both decoder sets
  serve 200.
- **`electron` was a range, so `electron-builder` refused to package.** It requires an exact version
  (it downloads platform binaries for one release); `^35.0.0` is now `35.7.5`, and the desktop
  manifest gained the `author` the builder warns about.

- **The built-in reference project handed out its own template.** `createLoFiAIStudioProject` returned
  the module-level `nodes`/`edges` arrays by reference, so a caller that edited the project it was
  given (adding the row, or a test that removed a node) changed the template for every later call —
  the same aliasing hazard as the shared security-policy defaults. It returns copies now, and the
  suite asserts that a mutation of one result cannot be seen in the next.
- **A picked file that is not a workflow blamed the parser, not the pick.** All three ComfyUI
  workflow cards (image, video, 3D) parsed the file inside the `try` whose catch substitutes its
  friendly text only for a **non-Error** throw, so a JSON parse failure surfaced V8's own message
  (*Unexpected token 'o', "not json" is not valid JSON*) — which says nothing about the fix. The
  parse is wrapped now: the toast names what to export (*use ComfyUI "Export (API)" or "Save"
  JSON*), while an import the server refuses still keeps the server's words.
- **A `maskBotToken` that did not mask every token.** It assumed Telegram's `<id>:<secret>` shape and appended `:•••` unconditionally, so a token with no colon came back **in full** followed by a mask — a Slack `xoxb-…` token would have been handed straight back to the browser on create. It now keeps the id half only for a colon-shaped token and a five-character prefix otherwise.
- CI pinned Node 20, which cannot import `node:sqlite`; the job would fail before
  running a single test.
- **Cloud image providers could not be reached at all.** `runStudioResponse` had a cloud opt-in
  for text, video and audio but not for images, so every image request went to a local runtime.
  A Stability AI key would validate and then generate nothing. The image branch now takes the
  same opt-in, and both the dispatch and the route are tested.

### Security

A full boundary audit landed with this release (`docs/refactor/16-security-audit.md`). Twelve
findings, all closed, each with the test that fails on the pre-fix code:

- **The Storage read and delete routes could address any file the server user could.**
  `GET /api/storage/read?path=` and `DELETE /api/storage/delete?path=` took an **absolute** path
  and acted on it verbatim, so `~/.lofiaistudio/encryption.key`, `.env` or the SQLite store was
  one query parameter away from being read or deleted. Both now take `sourceId` + a path **inside**
  that source and resolve it through the shared traversal guard. *This is a breaking API change —
  see Changed.*
- **The traversal guard compared string prefixes.** `resolveInsideSource` accepted a *sibling* of
  the root (`<config>/outputs-evil` passed for `<config>/outputs`). It now uses `path.relative` + a
  `..` segment check, the rule the Code panel's workspace guard already used.
- **The admin gate was decided at boot.** `settings.auth.enabled` was read once, when the API
  router was built, so an install that registered its owner afterwards kept `/users`, `/roles`,
  `/security`, `/userSessions` and the organization routes **open until the process restarted**.
  `requireAdminWhenEnforced` reads the flag per request.
- **The webhook trigger could not work as documented.** `POST /api/webhooks/trigger/:token` is the
  one endpoint meant for external callers, but it sat behind the per-launch token, which such a
  caller cannot know. It is now the one **narrow** exemption (normalised, segment-exact prefix),
  with Host + Origin still enforced, a constant-time token compare, one 404 for unknown-or-disabled,
  and a 1 MB body cap of its own.
- **An unauthenticated caller could make the server buffer 50 MB.** `express.json({ limit: '50mb' })`
  ran before the `/api` token gate; the gate now runs first.
- **Uploads had no size limit and leaked their scratch file** whenever the handler refused the
  request. Both fixed (512 MB cap, 413 on overflow, cleanup on every exit).
- **The cloud-key "mask" was a slice of the ciphertext**, so every provider read
  `enc:v1:...xxxx` — useless to a user, twelve characters of ciphertext disclosed, and a client
  that echoed it would have had the mask encrypted over the real key. Reads now return a constant
  mask plus `hasKey`, and a mask sent back is ignored.
- **The `/ws` upgrade never checked `Origin`.** A WebSocket bypasses CORS entirely, so the launch
  token — travelling in a query parameter — was the only control. The upgrade now applies the same
  Host/Origin allowlists as the HTTP surface.
- **`connect-src` allowed any WebSocket host** (`ws: wss:`), contradicting the "Outbound traffic:
  None" claim on the License page. It is `'self'` now.
- **CORS carried `credentials: true`** although the app authenticates with bearer headers and never
  a cookie. Dropped.
- **A typo'd second media mount** (`/api/files/lofoaistudio`) served the outputs directory under a
  second path. Removed; one directory, one URL.

**Dependencies: 10 advisories → 1, all criticals and highs cleared.** `node-llama-cpp` 3.22.1 →
3.22.3 (which carries `simple-git` 4.0.2 and `@simple-git/argv-parser` 2.x, closing both **critical**
advisories), `zod` 4.6.5 → 4.6.7 (the boundary validator's memory-exhaustion advisory), `nodemailer`
9 → 10.3.1 (a process-global DNS cache reusing TLS `servername` across transports — this app runs
two mailboxes in one process), `mailparser` 3.14.2, `body-parser` 1.20.9, `ip-address` 10.7.6. The
residue is a **moderate** `qs` advisory (`stringify` with `arrayFormat: 'comma'`, which nothing in
this tree calls) held by express's `~6.16.0` pin; an `overrides` entry is in place for the version
that allows it. `npm audit --omit=dev --audit-level=high` is now a **CI gate**, and the end-to-end
smoke runs in CI too.

### Changed

- **`GET /api/storage/read` and `DELETE /api/storage/delete` take `sourceId` + a relative path.**
  An absolute path is a `403`. Anything calling these two routes directly must send
  `?sourceId=<source>&path=<relative>`; the web client ships with the server, so the panel is
  unchanged for users.
- **Ids are UUIDv7** (`newId()` in `packages/shared`), so new rows sort by creation time. Rows
  written before this release keep their v4 ids; nothing sorts by `id`.

### Removed

- **A stray `"0": "^0.0.0"` production dependency.** It sat in the root `package.json` and the
  lockfile (and therefore `node_modules`, which the desktop package ships), was imported by nothing,
  and was the residue of a mistyped install.
- **Three untracked ComfyUI graphs under `apps/server/workflows/comfyui/`.** They duplicated
  `DEFAULT_COMFY_WORKFLOWS` (the constant the runner and its suite actually read) and no path in
  the code resolves that directory — the workflow library reads `<configDir>/workflows/comfyui`.
- **The `uuid` dependency** (and `@types/uuid`), replaced by `newId()` — one factory, no advisory,
  and the two hand-rolled generators it duplicated are gone with it.
- **`@types/nodemailer`**, because `nodemailer` 10 ships its own types.

## [0.1.0] — MVP

Initial public MVP: text, image, audio, video and 3D panels; the orchestration
layer (agents, workflows, skills, tasks, jobs, group chat); the local-first
transport hardening (per-launch token, Host/Origin allowlists, loopback bind,
SSRF guard); accounts and the role matrix; SQLite storage with a one-time import
from the pre-SQLite JSON store.
