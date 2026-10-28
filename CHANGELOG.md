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
- A test suite for the Workflows triggers view (8 tests) and for the workflows view store.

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
