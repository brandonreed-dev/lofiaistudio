# LoFi AI Studio

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE) [![Local First](https://img.shields.io/badge/Philosophy-Privacy--First-green)](#local-vs-cloud-mode)

> A unified, open-source dashboard for running local AI models across text, image, audio, video, and 3D — all on your own hardware, with zero data leaving by default.

## Overview

LoFi AI Studio is a web-based dashboard for discovering, configuring, and running AI models across text, image, audio, video and 3D — all from a single interface. It prioritizes local model execution for privacy and cost, with manual, explicit switching to cloud providers for tasks that exceed local hardware.

On top of the five modalities sits an orchestration layer — agents, visual workflows, reusable skills, and scheduled tasks — so models can do more than answer a single prompt: they can carry memory, chain together, and run unattended.

The project is under active, ongoing development. **v0.2.0** (Foundation) is the current release: accounts and roles, a stability and test-coverage pass across the codebase, SQLite storage, zero-setup local inference, the redesigned panels, four chat-channel relays, Google Calendar sync, built-in embeddings, and the desktop and mobile (client) apps. **v0.3.0** (Community) is next — see the [Roadmap](#roadmap).

## Features

### Text
- Streaming chat via WebSocket, with a parameter panel for temperature, top-p, and max tokens (see `docs/context/chat.md`)
- System prompts and uploaded context documents (TXT, MD, PDF)
- Saved templates (a full setup snapshot) and reusable prompt snippets, both counted in the tab strip
- Message editing, tags, and replies
- @-mention agent invocation mid-conversation, plus agent-to-agent delegation through granted subagents
- Chat memory (a window, first message, last message, or first and last)
- A per-reply tool trace, and a card that holds any writing tool call until you approve it (see `docs/context/assistant.md`)
- A docked **Assistant** on every page — the same stream, tool loop, approvals and session history as Chat, with page context you can switch off (see `docs/context/assistant.md`)
- File references (path-only reads through the Storage guard), local RAG over indexed folders, image attachments for vision models, collapsed thinking blocks, multiple-choice replies and an enforced Plan mode
- Chat channels — **Telegram**, **Slack** (Socket Mode), **Discord** (Gateway) and **Matrix** (`/sync`) — with automatic, approval and read-only behaviours; WhatsApp and Teams state their public-webhook requirement (see `docs/context/channels-*.md`)
- Local GGUFs are classified from their own header — chat model, embedding model, projector, draft head — so a picker never offers a file that cannot answer, and a model newer than the bundled engine says so instead of failing obscurely (see `docs/context/models.md`)
- Voice input/output integration
- Output export — copy to clipboard or download as TXT/MD

### Image
- Text-to-image and image-to-image generation via ComfyUI, Unsloth Desktop, or an opt-in cloud provider
- Full parameter control for diffusion models (steps, CFG, sampler, scheduler), aspect-ratio presets and a real size clamp
- Output gallery with grid and single-image views, including generation metadata (seed, steps, CFG, dimensions)
- Reference images, Enhance through the local text model, and a Prompts menu that saves the current prompt
- Save/load generation configs, Save to Storage, and ComfyUI workflow import, export, and conversion

### Audio
- Speech-to-text and text-to-speech in the same workspace, with independent model selection for each direction
- The built-in `transformers.js` engine runs Whisper / Moonshine / Wav2Vec transcription and VITS, SpeechT5, Kokoro, Supertonic and MusicGen synthesis; voice-capable models expose their own `voices/*.bin` packs
- Qwen3-ASR and Qwen3-TTS via a local wrapper service
- Browser recording with automatic WAV conversion, or file upload
- Configurable parameters (language, speed, pitch, output format, voice), measured waveforms, and transcripts that export as TXT or SRT when the engine reports timing

### Video
- Text-to-video and image-to-video generation via ComfyUI and Wan 2.2, or Unsloth Desktop
- In-browser preview and download, plus "continue from last frame" (the frame is extracted from the real clip)
- Parameter panel for frames, FPS, steps, CFG, seed, and dimensions
- Video model discovery through the ComfyUI adapter

### 3D Models
- Text-to-3D and image-to-3D generation via ComfyUI (Hunyuan3D / Trellis)
- A real `model-viewer` viewport with spin, shadows and a reversible clay mode
- Measured vertex/face counts and file sizes, captured thumbnails, and history/templates galleries
- Save to Storage and download; the panel never transcodes a format the run did not produce

### Code
- Multi-root explorer over Studio outputs, the ComfyUI and Unsloth directories, and this repository
- CodeMirror 6 editor with find/replace, a real line diff against the saved buffer, JSON problems with deterministic repair, outline and JSON tree
- A local-model assistant scoped to the open file, windowed at 12,000 characters
- Import a recognised workflow JSON into the Workflows panel in one click
- Deliberately no `▶ Run`: executing workspace JavaScript needs a sandbox this build does not have

### Inbox & Email
- IMAP/SMTP accounts: Outlook / Microsoft 365 (OAuth2 device code), Gmail (app password or Google sign-in), Yahoo and iCloud app passwords, and generic IMAP
- IMAP IDLE live updates with a polling fallback, SPECIAL-USE folder mapping, flag/move write-back, on-demand attachments and scheduled sending
- On-device summaries, classification and smart views, tone-aware smart replies, translation, and one-click *Create task*

### Calendar
- Local events with quick add, overlap lanes, conflict detection and free-slot search
- A read-only overlay of scheduled agent and workflow runs, straight from the Jobs schedules
- Two-way sync with Google Calendar (REST), CalDAV (iCloud, Yahoo, generic) and Microsoft Graph
- AI Assist for notes, suggestions drawn from classified mail, and a "Prep me" brief from a linked email

### Socials
- Connect and publish to **Bluesky**, **Reddit** and **X** (OAuth 1.0a with a seven-digit PIN)
- Per-target fan-out with an honest `partial` state; a per-minute queue; a retry re-attempts only the networks that did not accept the post
- A fifteen-minute inbound sync (replies, mentions, comments, DMs) with per-platform dedupe, engagement re-reads, and replies that thread on Bluesky
- Analytics over recorded snapshots, with the payload stating what cannot be measured

### Orchestration
- **Agents** — personas with their own model, voice models, skills, subagents, Craft/MCP grants and capability flags; every piece of agent work is recorded as a run, so the roster's figures are measurements rather than counters (see `docs/context/agents.md`)
- **Workflows** — a visual, node-based editor with 21 node types (19 execute): `{{node.field}}` templating, branches, bounded loops, awaited subworkflows, a guarded HTTP node and email output; import/export compatible with ComfyUI and n8n graphs (see `docs/context/workflows.md`)
- **Skills** — the smallest unit of capability: an HTTP call, a workflow trigger, a Studio operation that runs in-process, or an internal note — with versions and a measured run history (see `docs/context/skills.md`)
- **Defaults that need no setup** — 26 skills and 6 workflows ship in `defaults/`, imported on first boot and reconciled by content hash on every boot after, so a fresh install has something to run before any model is downloaded (see `docs/context/seed-bundle.md`)
- **Tasks** — a Kanban board: columns, priorities, labels, due dates, subtasks and comments, with agents and people as assignees (see `docs/context/tasks-board.md`)
- **Jobs** — cron scheduling *and* event triggers (a failed or completed run, an offline runtime, a received webhook, a newly produced output, an assigned card, a starting meeting, or mail that needs a reply), with history, an activity heatmap and a token-authenticated webhook trigger
- **Group Chat** — multiple agents in one room, each turn resolving its own agent's runtime (llama.cpp, Unsloth, an OpenAI-compatible server or a cloud provider): either they all take turns (round robin) or a Judge orchestrates a jury of specialists
- **Projects** — environment graphs and measured node status for reference projects, with the same node editor as workflows, a Studio-wide project scope every panel honours, and supervised stack runs (see `docs/context/projects.md`)

### Execution & Management
- Manual Local/Cloud toggle with confirmation — the app never switches to cloud on its own
- Encrypted storage for cloud provider API keys (AES-256-GCM, keyed by an env/keychain/file `KeyProvider`), with a constant mask on every read and a per-provider on/off switch
- Accounts, roles and sessions — opt-in, local, with a stored security policy enforced server-side; personal `lofi_…` API tokens with read/write scopes; and password reset by email
- A documented local security boundary — per-launch token, Host/Origin allowlists, an SSRF guard, and CI sweeps for path traversal and secret leakage (see `docs/context/security.md`)
- Storage browser across local and runtime file systems, plus local vector indices over folders of text using built-in or external embeddings
- Model catalog and downloads from Hugging Face, with bundled weights read as a second models root, GGUF role classification, and pause/resume/cancel
- Project workspaces and a Studio-wide project scope, an Activity log with measured durations/tokens, a usage Dashboard, and runtime/process supervision with captured logs and recorded transitions
- Generic stdio MCP servers and the 17-app Craft suite as a built-in MCP client — both behind the approval gate, and read-only where nobody can approve (see `docs/context/artcraft.md`, `docs/context/integrations.md`)

## Architecture

```
lofiaistudio/
├── apps/
│   ├── web/                    # React frontend (Vite)
│   │   └── src/
│   │       ├── components/     # panels, layout shell, ui primitives
│   │       ├── lib/            # api client, services, query hooks, editor
│   │       ├── stores/         # Zustand — client/UI state only
│   │       └── routes/         # the URL ↔ view table
│   ├── server/                 # Node.js backend
│   │   └── src/
│   │       ├── adapters/       # runtime + cloud adapters
│   │       ├── routes/api/     # one router per resource
│   │       ├── services/       # email, channels, runtimes, vectors, jobs, agents, …
│   │       └── db/             # SQLite schema, migrations, repository layer
│   ├── desktop/                # Electron shell — launches the server, hosts one hardened window
│   └── mobile/                 # Capacitor shell (Android project + store copy); a client, not a server
├── packages/
│   └── shared/                 # shared types, schemas, pure rules
├── defaults/                   # the shipped skills, workflows and optional model weights
├── docs/
│   ├── context/                # how each subsystem works today
│   ├── redesign/               # the design mocks the panels were built from
│   └── refactor/               # the v0.2.0 plan, record and audits
└── package.json                 # Root workspace
```

## Tech Stack

### Frontend
- **Framework:** React 18 + TypeScript
- **Build Tool:** Vite
- **Styling:** Tailwind CSS + Radix UI primitives
- **State Management:** Zustand for client/UI state + TanStack Query for server state
- **Icons:** Lucide React
- **Workflow Engine:** @xyflow/react
- **Editor:** CodeMirror 6

### Backend
- **Runtime:** Node.js 22.13+ (or 24 LTS) + Express
- **Storage:** SQLite through `drizzle-orm/node-sqlite` on Node's built-in `node:sqlite` (see [Configuration](#configuration)) — no database server to install or run
- **Real-time:** WebSocket for streaming
- **Audio Processing:** FastAPI-based Qwen3 wrapper service, or the built-in `transformers.js` engine

## Supported Runtimes

| Modality | Local runtimes | Cloud (opt-in) |
| --- | --- | --- |
| Text | llama.cpp (built-in), Ollama, Unsloth Desktop, any OpenAI-compatible server | OpenAI, Anthropic, DeepSeek, OpenRouter, Together.ai, OpenCode (Console and Go), Cline |
| Image | ComfyUI, Unsloth Desktop | OpenAI (images), Stability AI |
| Video | ComfyUI (Wan 2.2), Unsloth Desktop | — |
| Audio | `transformers.js` (built-in), Qwen3-ASR / Qwen3-TTS wrapper, Unsloth Desktop | ElevenLabs (TTS) |
| 3D | ComfyUI (Hunyuan3D / Trellis) | — |
| Embeddings | llama.cpp (built-in), `transformers.js` (built-in), Ollama, any OpenAI-compatible server | — |

Cloud adapters exist only for the providers listed above — ten of the twelve ids the `CloudProvider`
union accepts. `replicate` and `fal-ai` were retired from the catalogue rather than offered as a key
field that could not generate; an old stored row still type-checks. See
[docs/context/integrations.md](docs/context/integrations.md) for the rule. Cloud use is opt-in only,
per [Local vs Cloud Mode](#local-vs-cloud-mode). Every provider with an adapter also has a stored
on/off switch: a provider switched off keeps its key but leaves the adapter registry, so it is never
selected.

## Craft Suite (MCP client)

The Studio can host the **17 desktop apps of the Craft suite** as a client: each app ships a CLI with an
`mcp` subcommand speaking JSON-RPC 2.0 over stdio, so PhotoCraft, SoundCraft, FigCraft and the rest appear
as the eighth Integrations source — one row per app, with its real install and session state. An agent's
Craft tools are namespaced (`c_photocraft_doc_inspect`), **a tool that does not declare itself read-only
is a write**, and every write is held for approval. A room, a schedule or a workflow node has nobody to
ask, so those surfaces are handed the **reading tools only** — the write is not offered rather than
offered and refused. Folder grants are the boundary: the CLI sees those folders and nothing else, and a
grant may not contain the Studio's own data directory. Generic stdio **MCP servers** are a separate,
equally gated host (`mcp_<server>_<tool>`), with a per-agent server grant beside the Craft one.

Off by default — set `LOFIAISTUDIO_CRAFT=1` in `.env` (then restart the server) or in the shell, and
reload the panel. See [docs/context/artcraft.md](docs/context/artcraft.md) for the per-app flag contract
and the whole ladder.

## Getting Started

### Prerequisites
- **Node.js 22.13+ or 24 LTS** — the store is SQLite through Node's built-in `node:sqlite`, which is unavailable before 22.13 without `--experimental-sqlite`. (`.nvmrc` pins 24.)
- npm 9+
- Ollama, ComfyUI, the Qwen3 audio wrapper and Unsloth are all **optional** — the built-in llama.cpp and `transformers.js` runtimes work without them. Python 3.8+ is only needed for the Qwen3 wrapper.

### Installation

```bash
# Install dependencies
npm install

# Build shared package
npm run build --workspace=@lofiaistudio/shared

# Start development servers
npm run dev
```

This will start:
- Frontend: http://localhost:5173
- Backend: http://localhost:3001

### Configuration

The application stores its data in two places:

- **Database** — SQLite (`lofiaistudio.db`) in the per-platform data directory
  (`%LOCALAPPDATA%\lofi-ai-studio\Data` on Windows, `~/.local/share/lofi-ai-studio`
  on Linux, `~/Library/Application Support/lofi-ai-studio` on macOS). Stores
  settings, chats, agents, workflows and more. Override with
  `LOFIAISTUDIO_DB_DIR`.
- **Media** — `~/.lofiaistudio/`: `models/`, `outputs/`, `uploads/`,
  `workflows/`. Override with `LOFIAISTUDIO_DATA_DIR`.

Set `LOFIAISTUDIO_CONFIG_DIR` to pin both at once. Installs upgrading from the
pre-SQLite JSON store are imported automatically once, and the original JSON is
kept beside the database as `lofiaistudio.json.imported-<timestamp>`.

Runtime endpoints can be configured via environment variables (or in Settings → Runtime endpoints):
- `OLLAMA_ENDPOINT` — Ollama API endpoint (default: `http://localhost:11434`)
- `COMFYUI_ENDPOINT` — ComfyUI API endpoint (default: `http://localhost:8188`)
- `UNSLOTH_ENDPOINT` — Unsloth Desktop endpoint (default: `http://localhost:8888`)
- `UNSLOTH_API_KEY` — Unsloth API key, when one is required (leave empty on keyless installs)
- `QWEN3_AUDIO_ENDPOINT` — Qwen3 audio wrapper endpoint (default: `http://localhost:8001`)

### Logs

Every line is JSON with a `component` field, so `npm run dev | grep '"component":"llama-cpp"'`
is the new version of the old `[llama.cpp]` prefixes. Set `LOG_LEVEL=debug` (or `trace`)
for more; the default is `info`, and `silent` under the test runner. Credentials are
redacted and request bodies are never logged — request lines carry the method, path and
status only, so the launch and session tokens (which travel in a header and a query
string) cannot reach a log file.

Sign-in, register and the webhook trigger are rate limited (10 attempts per address per
15 minutes for auth; 120/minute for webhooks). `LOFIAISTUDIO_DISABLE_RATE_LIMIT=1` turns
that off.

### Localhost security

By default the server binds to `127.0.0.1` only, and every `/api` request and `/ws` upgrade
must present a **per-launch token** in `X-LoFi-Studio-Token` (or `?launchToken=`
for WebSocket, where browsers cannot set headers). `npm run dev` generates one,
hands it to both the server and the browser, and prints it. This is what keeps any
web page you happen to have open from driving the API — a loopback port is not a
boundary by itself. `/health` and media under `/api/files/**` are exempt so
supervisors and `<img>`/`<video>` keep working.

`Host` and `Origin` are also allowlisted (`127.0.0.1`, `localhost`, and the app's
own origins) to defeat DNS rebinding and cross-site requests. Outbound HTTP skills
go through an SSRF guard that refuses loopback, private, link-local and metadata
addresses, including on redirects.

A packaged build (Electron) cannot inline a per-launch token, so it must set
`window.__LOFI_TRANSPORT_TOKEN__` before the app's first request — `lib/transportToken.ts`
prefers that over anything baked in at build time.

Relevant variables (all optional; see `.env.example`):
- `LOFIAISTUDIO_LAUNCH_TOKEN` — pin the API token (otherwise one is generated per launch)
- `VITE_LOFI_TRANSPORT_TOKEN` — the same value for the browser bundle; `npm run dev`
  sets both. Start the server and web dev server by hand and you must set both.
- `LOFIAISTUDIO_LAN=1` — bind `0.0.0.0` and relax the host/origin allowlists, leaving
  the token as the only boundary. Only on a network you trust.
- `LOFIAISTUDIO_ALLOWED_HOSTS` — extra hostnames accepted in `Host`, comma separated
- `LOFIAISTUDIO_SUPERVISOR=1` — enable process supervision (Start/Stop/Restart and captured logs)
  for the external runtimes you configure. Off by default.
- `LOFIAISTUDIO_CRAFT=1` — enable the Craft suite MCP client (see [Craft Suite](#craft-suite-mcp-client))

### Desktop app (Electron)

The same app ships as a desktop build (`apps/desktop`): the Electron main process launches the
server as a child process, waits for `/health`, and opens a hardened window on
`http://127.0.0.1:<port>`. The per-launch token is injected by a sandboxed preload, the window is
isolated (`contextIsolation`/`sandbox`, no Node integration), external navigation and permissions
are denied, and the server serves the web app with a strict CSP. There is no telemetry, no crash
reporter and no auto-updater, and first paint makes zero outbound requests (the Google Fonts CDN
was removed in favour of system fonts). Packaging is wired through `electron-builder`, and the
NSIS installer builds unsigned with `npm run package -w @lofiaistudio/desktop`; code signing and
auto-update are not wired yet — see `docs/context/electron.md`.

### Mobile (a client to a Studio on your computer)

The Studio's server cannot run on a phone: it needs `node:sqlite`, a writable filesystem and
three native modules. **Mobile support is therefore a client**, and the honest sentence is the one
the app itself prints: *open your Studio's LAN address on the device, sign in, and add the page to
your home screen.* There is no mobile build that runs models on the device, and none is planned.

What this release ships:

- **LAN access with a device credential.** Start the Studio with `LOFIAISTUDIO_LAN=1`; it binds
  `0.0.0.0` and the **launch token stops being the only boundary** — a paired device presents its
  own `lofi_…` personal API token (or a session) instead, which the transport gate and `requireAuth`
  both accept. That token is minted from **Settings → Mobile access → Pair a device**, shown once,
  and revoked in **Users → Sessions & tokens**.
- **The same UI, usable at phone widths.** Navigation is a real drawer (it used to be unreachable
  below 700 px), the shell honours safe-area insets and `100dvh`, and the top bar drops the pieces
  that do not fit.
- **An installable shell (PWA).** A manifest, icons and a service worker that caches *the shell
  only* — no `/api` response is ever stored, so nothing from your Studio outlives a request on the
  device. Unreachable hosts get an honest "cannot reach your Studio" screen instead of a stale one.

Deliberately absent: push notifications, threaded background sync, and on-device inference.

A native Capacitor shell has also landed (Android first): the server/client plumbing, the
generated Android project, native downloads/share, the microphone permission, the connection
banner, the shell's This-device/unpair settings, generated icons/splash, versioned and
environment-signed release builds, Android release + macOS/iOS CI workflows, and the store copy in
`apps/mobile/store/`. The PWA remains the supported phone client until the APK is verified on a
device; TestFlight and the Play upload still need store credentials.
The bundle is built with `npm run mobile:build`, copied with `npm run mobile:sync:android`, and
the debug APK builds with `npm run mobile:assemble:android` (JDK 21 + Android SDK 36; no device
is needed for the build). Icons/splash regenerate with `npm run mobile:assets`;
`npm run mobile:version -- 0.3.0 2` bumps the store version; with a keystore in
`LOFIAISTUDIO_ANDROID_KEYSTORE` (plus its password/alias variables),
`npm run mobile:bundle:android` writes the signed AAB. The iOS simulator build runs in
`.github/workflows/ios.yml` on macOS. `docs/context/mobile.md` has the details, including why the
LAN link is plain HTTP and what to use if that matters (`Tailscale`/WireGuard);
`apps/mobile/store/README.md` has the signing and upload checklist.

## Usage


### Text Chat
1. Select a model from the picker — the built-in llama.cpp engine needs no server; Ollama, Unsloth and an OpenAI-compatible server work alongside it (Models → Catalog can download a GGUF)
2. Type a message and press Enter to watch the streaming response
3. Use @ to mention agents for specialized tasks
4. Tag, reply to, or edit messages as needed; the `/` menu clears the conversation, and Plan mode holds tools until you ask for them

### Audio
1. Optional: start the Qwen3 audio wrapper for Qwen3-ASR/TTS — the built-in `transformers.js` engine needs no server
2. Open the Audio panel
3. Pick a model for transcription or a voice/model for synthesis
4. Upload or record audio for STT, or enter text for TTS
5. Configure parameters (language, speed, pitch, output format, voice) and run the job

On first use, the wrapper may download Qwen model files from Hugging Face before serving the first request. Notes:
- Models load lazily, so the first audio request can take longer than later ones.
- The current wrapper uses `cpu` + `float32` defaults for stability on Windows.
- Qwen TTS may warn about missing SoX on Windows; synthesis still works without the SoX CLI.

### Video
1. Ensure ComfyUI is running with your Wan 2.2 video workflow dependencies installed, including:
   - `wan2.2_ti2v_5B_fp16.safetensors`
   - `umt5_xxl_fp8_e4m3fn_scaled.safetensors`
   - `wan2.2_vae.safetensors`
2. Open the Video panel and select the discovered Wan model (Unsloth Desktop is also supported)
3. Enter a prompt, attach a start frame for image-to-video if you want one, tune frames/FPS, and generate
4. Preview the result in-browser and download, continue from the last frame, or save it to Storage

ComfyUI uses the bundled Wan 2.2 TI2V graph for both text-to-video and image-to-video.

### 3D Models
1. Run ComfyUI with a Hunyuan3D or Trellis workflow installed
2. Open 3D Models and pick the checkpoint and workflow
3. Enter a prompt, or attach a reference image for image-to-3D, then generate
4. Inspect the mesh in the viewport (spin, shadows, clay), then download, save to Storage or reuse it as a template

### Inbox
1. Add a mailbox — Microsoft 365 uses device-code sign-in, Gmail takes an app password or Google sign-in, and generic IMAP is supported
2. The account syncs over IMAP IDLE (with a polling fallback); read, star, move and reply from the panel
3. Use the on-device summary, smart views, smart replies and *Create task*; scheduled mail sends from the same account

### Calendar
1. Create local events from *New event* or the quick-add box ("Focus block tomorrow 2-4pm")
2. Scheduled agent and workflow runs appear read-only from the Jobs schedules
3. Connect a Google, iCloud/Yahoo or Microsoft calendar in Inbox to sync it both ways

### Socials
1. Connect a Bluesky, Reddit or X account — each asks for the credentials its own flow needs
2. Compose a post, target one or more accounts, and publish now or schedule it; a `partial` result means some networks accepted it
3. Read the inbound feed, reply (threaded on Bluesky) and check Analytics for recorded audience and engagement counts

### Code
1. Pick a workspace — Studio outputs, the ComfyUI or Unsloth directories, or this repository
2. Edit and save text files, inspect the diff, and preview images/video/audio/3D inline
3. Ask the right-hand assistant about the open file, or import a recognised workflow JSON into Workflows

### Group Chat
1. Create agents with different personas, skills, and models in the Agents panel
2. Open Group Chat, create a room, and add agents to it
3. Pick the conversation mode and send a message

**Round Robin** — every agent in the room speaks once per round, in order (adjust the number of rounds in Room Settings).

**Judge & Jury** — a *Judge* agent acts as the project manager for a bench of *Juror* agents:
1. When creating the room, select **Judge & Jury**, then pick one Judge and one or more jury agents
2. Set **Max Review Cycles** and **Max Total Messages** to bound the run
3. Send a task — the Judge plans, delegates each step to the best-suited juror, reviews their reply, and stops when the work is done or a budget is reached

The Judge speaks every turn (visible in the chat) and reports each delegation in the progress bar ("Judge → Design Agent"). Round-robin is always the fallback if a room has no Judge or no jurors.

### Agent Chat
1. Open the Agents panel and select an agent
2. Click the chat button for a direct, focused conversation with that agent

### Assistant
1. Press `Ctrl+J` (or the top-bar assistant button) to open the dock on any page
2. Pick an agent or use the shared text model; the page pill decides whether the page's measured summary is sent with the turn
3. Continue in Chat to keep the same conversation, or use `/summarize` to draft a summary into the composer

### Chat Channels
1. Chat → Channels → Add channel, paste the platform's token(s), and press **Test connection**
2. Pick an agent and a behaviour — respond automatically, ask approval, or read only
3. Message the bot; held replies appear in the Pending approvals card and the sidebar badge

### Workflows
1. Create a new workflow, or import one (JSON, ComfyUI, or n8n format)
2. Connect nodes — triggers, models, skills, outputs — in the visual editor
3. Configure each node's parameters in the inspector panel
4. Save and run manually, or attach a schedule
5. Review runs and output-node notifications

### Skills
1. Create skills in the Skills panel — HTTP calls, workflow triggers, or a Studio operation that runs in-process
2. Organize by category and enable/disable as needed
3. Assign skills to agents so they can call on them during a conversation or task

### Storage
1. Browse files from connected runtimes in the Storage panel
2. Navigate directories, preview, download, or open files in a new tab
3. Build a local vector index over a folder of text, then query it by meaning — the built-in engines cover it when no server is up

### Tasks
1. Create cards on the board — press `c`, or use a column's *＋ Add card*; drag to move, or change **Status** in the card's drawer
2. Give a card a priority, labels, a due date, subtasks and comments; assign it to a person or an agent
3. Assigning an agent unlocks *Ask @agent*, which opens the Chat composer with the card's brief

### Jobs & Schedules
1. Create cron jobs, event-driven jobs (a failed or completed run, an offline runtime, a webhook, new output, an assigned card, a starting meeting, or mail that needs a reply), or manual jobs
2. Link jobs to workflows or agents for automated execution
3. Monitor history, upcoming runs, and the activity heatmap; the webhook trigger has its own per-job token

### Local vs Cloud Mode
- **Local** (default): all inference runs on your hardware
- **Cloud**: requires API keys and explicit confirmation before each job

The app **never** switches to cloud mode automatically — you have to enable it yourself, every time.

## API Reference

The core REST surface (non-exhaustive — see `apps/server/src/routes` for the full set):

```
GET  /api/runtimes           # Get all runtime statuses
POST /api/runtimes/connect   # Connect to all runtimes
GET  /api/models/:modality   # Get models for a modality
POST /api/models/:runtime/:modelId/load    # Load a model
POST /api/models/:runtime/:modelId/unload  # Unload a model
POST /api/text/chat          # Chat completion (non-streaming)
POST /api/text/complete      # Text completion
POST /api/audio/transcribe   # Speech-to-text via the selected audio runtime/model
POST /api/audio/synthesize   # Text-to-speech via the selected audio runtime/model
POST /api/video/text-to-video  # Text-to-video via the selected video runtime/model
POST /api/video/image-to-video # Image-to-video from a start frame
GET  /api/settings           # Get app settings
PUT  /api/settings           # Update app settings
GET  /api/storage/sources    # List storage sources
GET  /api/storage/list/:sourceId  # List files in a storage source
GET  /api/channels           # Saved chat channels and their relay phase
GET  /api/agentRuns          # Recorded agent runs (the Agents panel's measurement)
GET  /api/skillRuns          # Recorded skill runs
GET  /api/seed               # What the shipped defaults did on this install
GET  /api/social/accounts    # Social accounts (masked)
GET  /api/craft/apps         # The 17 Craft apps and their session state
GET  /api/mcp/servers/status # Generic MCP servers and their live state
GET  /api/vectors/collections # Local vector indices
POST /api/vectors/collections/:id/query  # Search a local vector index
```

### WebSocket

Connect to `/ws` for streaming text generation. The upgrade requires the per-launch token in the
query string (browsers cannot set headers on a WebSocket), or a paired device's session / `lofi_…`
token — see [Localhost security](#localhost-security):

```javascript
const ws = new WebSocket('ws://localhost:3001/ws?launchToken=<token>');

ws.send(JSON.stringify({
  type: 'chat',
  payload: {
    modelId: 'llama2',
    messages: [{ role: 'user', content: 'Hello!' }],
    params: { temperature: 0.7 },
    requestId: 'uuid'
  }
}));

ws.onmessage = (event) => {
  const data = JSON.parse(event.data);
  // data.type: 'token' | 'tool_call' | 'tool_result' | 'approval_request' | 'complete' | 'error'
};
```

## Development

### Scripts

```bash
npm run dev            # Start both frontend and backend
npm run dev:web        # Start frontend only
npm run dev:server     # Start backend only
npm run build          # Build all packages
npm run lint           # Run ESLint
npm run typecheck      # Run TypeScript checks

npm test               # Every workspace's suite
npm run test:coverage  # The same, with the ratcheted coverage floors enforced
npm run test:e2e       # Opt-in: boots the real app and walks the first-run guards
npm run test:mobile    # Opt-in: a paired device over real HTTP and WebSocket
npm run test:mobile:shell  # Opt-in: the native shell's cross-origin path
```

Suites never touch the network or launch a process: the web drives MSW, the server uses injectable
clients and seams, and the native builds are their own opt-in gates. `docs/context/testing.md` has
the conventions.

### Qwen3 Audio Wrapper Setup

Use [scripts/setup-qwen3-audio.ps1](scripts/setup-qwen3-audio.ps1) to scaffold a local Python environment for the Qwen3 audio wrapper. The app expects a wrapper exposing:

- `GET /health`
- `GET /models`
- `POST /transcribe`
- `POST /synthesize`

After running the setup script:
1. Open the `qwen3-audio-wrapper` directory
2. Run `.\start-qwen3-audio.ps1`
3. Wait for the wrapper to come up on `http://localhost:8001`
4. Start LoFi AI Studio and refresh runtimes if needed

### Adding a New Runtime Adapter

1. Create a new adapter in `apps/server/src/adapters/`
2. Extend `BaseRuntimeAdapter` and implement the required interface
3. Register the adapter in `apps/server/src/adapters/index.ts`
4. Add the runtime type to shared types if needed

## Roadmap

See [docs/roadmap.md](docs/roadmap.md) for the release themes. The detail below is where v0.2.0 landed.

**v0.2.0 (Foundation) — released:**
- Accounts, roles, sessions, personal API tokens and an enforced security policy (`docs/context/auth.md`, `docs/context/users.md`, `docs/context/security.md`)
- A stability and test-coverage pass across every workspace, with ratcheted floors and opt-in e2e and paired-client smokes (`docs/context/testing.md`, `docs/refactor/`)
- The redesigned panels: **Dashboard**, **Activity**, **Inbox**, **Socials**, **Calendar**, **Tasks**, **Chat** and the **Assistant** dock, **Agents**, **Workflows**, **Skills**, **Jobs**, **Projects**, **Servers**, **Models**, **Storage** (with vector indices), **Code**, **3D Models**, **Image**, **Audio**, **Video**, **Integrations**, **Settings**, **Users** and **License**
- Zero-setup local inference for text (`node-llama-cpp`), audio (`transformers.js`) and embeddings (`transformers.js` / `llama.cpp`)
- SQLite storage (Drizzle on `node:sqlite`) replacing the single JSON file, with a one-time import of the old store
- Runtime process supervision with recorded transitions and captured logs, a generic OpenAI-compatible runtime, and a permission-checked local transport
- Cloud providers made honest — ten adapters across the twelve-id union, with `replicate` and `fal-ai` retired rather than offered, and a stored on/off switch per provider (`docs/context/integrations.md`)
- Chat channels: **Slack (Socket Mode)**, **Discord (Gateway)** and **Matrix (`/sync`)** relays beside Telegram; WhatsApp and Teams state their public-webhook requirement (`docs/context/channels-*.md`)
- **Google Calendar** two-way sync beside CalDAV and Microsoft Graph (`docs/context/calendar.md`)
- Group chat on any chat-capable runtime, with `toolsEnabled` recorded per turn (`docs/context/agents.md`)
- `email.needs_reply` job event, password reset by email, and personal API tokens (`docs/context/jobs.md`, `docs/context/auth.md`)
- The 26-skill / 6-workflow `defaults/` bundle, reconciled by content hash on every boot (`docs/context/seed-bundle.md`)
- **Desktop (Electron)** packaged with `electron-builder` (unsigned), and **mobile access** (LAN pairing, an installable PWA and a Capacitor shell) — `docs/context/electron.md`, `docs/context/mobile.md`
- The **Craft suite** as a 17-app MCP client host, plus generic stdio MCP servers (`docs/context/artcraft.md`, `docs/context/integrations.md`)

**Socials — what it actually does.** The panel connects and publishes to **Bluesky** (a handle and an
app password), **Reddit** (a *script* app: client id/secret plus the account's credentials, with no
redirect URI) and **X** (the user's own OAuth 1.0a app, authorised with a seven-digit PIN — X's
documented flow for apps that cannot embed a browser, so no callback URL is ever needed). Credentials are
stored encrypted and masked, a post fans out per target with an honest `partial` state, and a per-minute
queue publishes what has come due — retrying a partial re-attempts only the networks that did not accept
it. A fifteen-minute sync pulls the inbound feed (replies, mentions, comments, DMs), deduped per platform
message, and re-reads engagement on what went out; a reply composes an answer that threads on Bluesky and
mentions the author elsewhere. The Analytics tab charts the recorded snapshots, the engagement counts and
the inbound volume, and states in the payload what it cannot measure. `/posts` deep-links into the queue.
The remaining five networks are tiles that state why they are not offered: YouTube and TikTok are
**audit-gated** (their content stays restricted until the app passes a review), and Facebook, Instagram
and LinkedIn cannot work from a loopback-only build at all — `docs/context/socials.md` has the
per-platform evidence.

**Planned (v0.3 — community):**
- A real Marketplace registry for skills and workflows (the placeholder tab has been removed)
- Sharing/importing prompts, templates and workflows — the community/sharing surface
- **CookBook** — a self-evaluating panel that benchmarks your hardware and recommends which local models will actually run well on it

> **The Socials Panel is a separate feature, not part of the v0.3 community/sharing work.** The two are
> unrelated: *community & sharing* is about moving prompts, templates and workflows between installs;
> *Socials* is about broadcasting to audience platforms and reading what comes back. Socials is listed
> above under what has landed.

## Contributing

v0.2.0 has landed, so the hold on pull requests is lifted. Contributions are welcome — `docs/context/`
is the map of how each subsystem works today, and `docs/refactor/06-conventions.md` is the convention
list a change is reviewed against. Issues, discussion, and feedback are welcome at any time.

## Support This Project

LoFi AI Studio is free, and will stay free, for individual use. If you'd like to support ongoing development:

- [Buy Me a Coffee](https://buymeacoffee.com/brandonreeg)
- [Patreon](https://www.patreon.com/cw/BrandonReed_Dev)
- [PayPal](https://www.paypal.me/brandonreeddev)

For business or enterprise inquiries: [brandonreed.dev@gmail.com](mailto:brandonreed.dev@gmail.com)

## License

This project is licensed under the [MIT License](./LICENSE). A dual-license tier for business/enterprise use is under consideration for a future release; the core project remains MIT.
