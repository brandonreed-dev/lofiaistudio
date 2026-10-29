# Changelog

All notable changes to LoFi AI Studio are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased] — v0.2.0 (Foundation)

### Added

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

## [0.1.0] — MVP

Initial public MVP: text, image, audio, video and 3D panels; the orchestration
layer (agents, workflows, skills, tasks, jobs, group chat); the local-first
transport hardening (per-launch token, Host/Origin allowlists, loopback bind,
SSRF guard); accounts and the role matrix; SQLite storage with a one-time import
from the pre-SQLite JSON store.
