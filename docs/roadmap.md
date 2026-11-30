# LoFi AI Studio Roadmap

## version 0.0.0 - Prototype / Proof of Concept Milestone **Complete**
Build out a basic prototype that allows the use of multiple models types (Text, Audio, Image, Video)

## version 0.1.0 - MVP / Minimum Viable Product **Complete**
Expand the functionality to be a basic MVP.

## version 0.2.0 - Foundation **Complete**
The foundation is set: file structure, naming conventions, code patterns, accessibility, auth, storage and the test/coverage net underneath them.

**Foundation and platform**
- Accounts, roles, sessions and owner/admin gates; a stored security policy enforced server-side; personal `lofi_…` API tokens with read/write scopes; and password reset by email (`docs/context/auth.md`, `docs/context/users.md`).
- A documented security boundary — per-launch transport token, Host/Origin allowlists, one narrow webhook exemption, an SSRF guard, and CI sweeps for path traversal and secret leakage (`docs/context/security.md`).
- SQLite storage (Drizzle on `node:sqlite`) replacing the single JSON file, with migrations and a one-time import of the old JSON store.
- The panel convention applied across the app, plus the redesigned panels that landed with it: Dashboard, Activity, Inbox, Socials, Calendar, Tasks, Chat and the Assistant dock, Agents, Workflows, Skills, Jobs, Projects, Servers, Models, Storage/Vectors, Code, 3D Models, Image, Audio, Video, Integrations, Settings, Users and License (`docs/panel-refactor-pattern.md`).
- A stability and test-coverage pass across every workspace, with ratcheted coverage floors, an opt-in end-to-end smoke, and paired-client smokes over real HTTP and WebSocket (`docs/context/testing.md`).

**Built-in defaults**
- Text inference through `node-llama-cpp` and audio through `transformers.js`, so a fresh install can chat and transcribe before Ollama, ComfyUI or any other server exists.
- Embeddings from `transformers.js` and `llama.cpp`, so vector indices work with no external runtime (`docs/context/vectors.md`).
- A `defaults/` bundle of 26 skills and 6 workflows, imported on first boot and reconciled by content hash on every boot after (`docs/context/seed-bundle.md`).
- Bundled model weights read as a second, read-only models root, and GGUF files classified by role from their own headers (`docs/context/models.md`).
- Group chat on any chat-capable runtime, with the tool loop recorded per turn (`docs/context/agents.md`).
- The full 21-node workflow palette runs (19 execute; 2 are entry triggers), including templating, branches, bounded loops, subworkflows and email output (`docs/context/workflows.md`).

**Integrations and clients**
- Cloud providers made honest: ten adapters across the twelve-id union, `replicate` and `fal-ai` retired rather than offered, and a stored on/off switch per provider (`docs/context/integrations.md`).
- Chat channels: Telegram, Slack (Socket Mode), Discord (Gateway) and Matrix (`/sync`); WhatsApp and Teams state their public-webhook requirement (`docs/context/channels-*.md`).
- Google Calendar two-way sync beside CalDAV and Microsoft Graph (`docs/context/calendar.md`).
- Socials: Bluesky, Reddit and X (OAuth 1.0a PIN), with per-target publishing, an inbound feed and analytics (`docs/context/socials.md`).
- The 17-app Craft suite as an MCP client host, plus generic stdio MCP servers (`docs/context/artcraft.md`).
- Desktop app (Electron): packaged with `electron-builder`; code signing and auto-update are not wired (`docs/context/electron.md`).
- Mobile is a client to a Studio on a computer: LAN pairing, an installable PWA and a Capacitor shell (Android first). The server cannot run on iOS or Android (`docs/context/mobile.md`).

## version 0.3.0 - Community Features **Upcoming**
Saving, Importing/Exporting, and Sharing of Prompts, Templates, Workflows, etc.
- A real Marketplace registry for skills and workflows.
- CookBook — a self-evaluating panel that benchmarks this machine and recommends which local models will run well on it.

## version 0.4.0 - Business/Enterprise Features **Upcoming**
Basic Business functionality for Reporting, Users, etc.
Additional Observability and Compliance features. 

## version 0.5.0 - Additional Features **Upcoming**
Any additional features.

## version 1.0.0 - Full Release