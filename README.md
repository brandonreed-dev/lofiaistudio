# LoFi AI Studio

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE) [![Local First](https://img.shields.io/badge/Philosophy-Privacy--First-green)](#local-vs-cloud-mode)

> A unified, open-source dashboard for running local AI models across text, image, video, and audio — all on your own hardware, with zero data leaving by default.

## Overview

LoFi AI Studio is a web-based dashboard for discovering, configuring, and running AI models across text, image, video, and audio — all from a single interface. It prioritizes local model execution for privacy and cost, with manual, explicit switching to cloud providers for tasks that exceed local hardware.

On top of the four modalities sits an orchestration layer — agents, visual workflows, reusable skills, and scheduled tasks — so models can do more than answer a single prompt: they can carry memory, chain together, and run unattended.

The project is under active, ongoing development. The current release is v0.1.0; v0.2.0 is in progress and focused on accounts, a stability pass across the codebase, and several new panels (see [Roadmap](#roadmap) below).

## Features

### Text
- Streaming chat via WebSocket, with a parameter panel for temperature, top-p, and max tokens
- System prompts and uploaded context documents (TXT, MD, PDF)
- Prompt templates with variable substitution
- Message editing, reactions, and replies
- @-mention agent invocation mid-conversation
- Chat memory (window, summary, or hybrid modes)
- Voice input/output integration
- Output export — copy to clipboard or download as TXT/MD

### Image
- Text-to-image and image-to-image generation via ComfyUI
- Full parameter control for diffusion models (steps, CFG, sampler, scheduler)
- Output gallery with grid and single-image views, including generation metadata (seed, steps, CFG, dimensions)
- Save/load generation configs
- ComfyUI workflow import, export, and conversion

### Audio
- Speech-to-text and text-to-speech in the same workspace, with independent model selection for each direction
- Qwen3-ASR and Qwen3-TTS via a local wrapper service
- Browser recording with automatic WAV conversion, or file upload
- Configurable parameters (language, speed, pitch, output format)

### Video
- Text-to-video generation via ComfyUI and Wan 2.2
- In-browser preview and download
- Parameter panel for frames, FPS, steps, CFG, seed, and dimensions
- Video model discovery through the ComfyUI adapter

### Orchestration
- **Agents** — personas, assigned skills, and persistent memory
- **Workflows** — a visual, node-based editor; import/export compatible with ComfyUI and n8n graphs
- **Skills** — the smallest unit of capability: an HTTP call, internal logic, or a workflow trigger
- **Tasks** — a Kanban board: columns, priorities, labels, due dates, subtasks and comments, with agents and people as assignees (see `docs/tasks-board.md`)
- **Jobs** — cron-based scheduling for unattended runs, with history and an activity heatmap
- **Group Chat** — multiple agents in one room: either they all take turns (round robin) or a Judge orchestrates a jury of specialists
- **Marketplace** — shared skills and workflows

### Execution & Management
- Manual Local/Cloud toggle with confirmation — the app never switches to cloud on its own
- Encrypted storage for cloud provider API keys
- Storage browser across local and runtime file systems
- Project workspaces, activity feed, and system dashboard

## Architecture

```
lofiaistudio/
├── apps/
│   ├── web/                    # React frontend (Vite)
│   │   ├── src/
│   │   │   ├── components/     # UI components
│   │   │   ├── panels/         # Modality panels
│   │   │   ├── stores/         # Zustand stores
│   │   │   └── lib/            # Utilities
│   │   └── package.json
│   └── server/                 # Node.js backend
│       ├── src/
│       │   ├── adapters/       # Runtime adapters
│       │   ├── routes/         # API routes
│       │   └── db/             # Local data store
│       └── package.json
├── packages/
│   └── shared/                 # Shared types and utilities
└── package.json                 # Root workspace
```

## Tech Stack

### Frontend
- **Framework:** React 18 + TypeScript
- **Build Tool:** Vite
- **Styling:** Tailwind CSS + shadcn/ui components (Radix UI primitives)
- **State Management:** Zustand
- **Icons:** Lucide React
- **Workflow Engine:** @xyflow/react

### Backend
- **Runtime:** Node.js + Express
- **Storage:** A single local JSON file (see [Configuration](#configuration)) — no database server to install or run
- **Real-time:** WebSocket for streaming
- **Audio Processing:** FastAPI-based Qwen3 wrapper service

## Supported Runtimes

- **Text:** Ollama
- **Image:** ComfyUI
- **Audio:** Qwen3-ASR, Qwen3-TTS via local wrapper service
- **Video:** ComfyUI
- **Orchestration:** Built-in task scheduler, agent system, workflow engine

Cloud fallback adapters exist for OpenAI, Anthropic, and DeepSeek — opt-in only, per [Local vs Cloud Mode](#local-vs-cloud-mode).

## Getting Started

### Prerequisites
- Node.js 18+
- npm 9+
- Ollama (for text models) — optional
- ComfyUI (for image and video models) — optional
- Python 3.8+ (for the Qwen3 audio wrapper) — optional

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

Runtime endpoints can be configured via environment variables:
- `OLLAMA_ENDPOINT` — Ollama API endpoint (default: `http://localhost:11434`)
- `COMFYUI_ENDPOINT` — ComfyUI API endpoint (default: `http://localhost:8188`)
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

The server binds to `127.0.0.1` only, and every `/api` request and `/ws` upgrade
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

## Usage

### Text Chat
1. Ensure Ollama is running with a model loaded
2. Select a model from the dropdown
3. Type a message and press Enter to watch the streaming response
4. Use @ to mention agents for specialized tasks
5. React to messages, reply, or edit as needed

### Audio
1. Start the Qwen3 audio wrapper service
2. Open the Audio panel
3. Pick a Qwen3 ASR model for transcription or a Qwen3 TTS voice/model for synthesis
4. Upload or record audio for STT, or enter text for TTS
5. Configure parameters (language, speed, pitch, output format) and run the job

On first use, the wrapper may download Qwen model files from Hugging Face before serving the first request. Notes:
- Models load lazily, so the first audio request can take longer than later ones.
- The current wrapper uses `cpu` + `float32` defaults for stability on Windows.
- Qwen TTS may warn about missing SoX on Windows; synthesis still works without the SoX CLI.

### Video
1. Ensure ComfyUI is running with your Wan 2.2 video workflow dependencies installed, including:
   - `wan2.2_ti2v_5B_fp16.safetensors`
   - `umt5_xxl_fp8_e4m3fn_scaled.safetensors`
   - `wan2.2_vae.safetensors`
2. Open the Video panel and select the discovered Wan model
3. Enter a prompt, tune frames/FPS if needed, and generate
4. Preview the result in-browser and download if desired

The current build uses the proven ComfyUI Wan text-to-video graph; image-to-video is planned once a matching reference-image workflow is finalized.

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

### Workflows
1. Create a new workflow, or import one (JSON, ComfyUI, or n8n format)
2. Connect nodes — triggers, models, skills, outputs — in the visual editor
3. Configure each node's parameters in the inspector panel
4. Save and run manually, or attach a schedule
5. Review runs and output-node notifications

### Skills
1. Create skills in the Skills panel — HTTP calls, workflow triggers, or internal logic
2. Organize by category and enable/disable as needed
3. Assign skills to agents so they can call on them during a conversation or task

### Storage
1. Browse files from connected runtimes in the Storage panel
2. Navigate directories, preview, download, or open files in a new tab

### Tasks
1. Create cards on the board — press `c`, or use a column's *＋ Add card*; drag to move, or change **Status** in the card's drawer
2. Give a card a priority, labels, a due date, subtasks and comments; assign it to a person or an agent
3. Assigning an agent unlocks *Ask @agent*, which opens the Chat composer with the card's brief

### Jobs & Schedules
1. Create scheduled jobs with cron expressions in the Jobs panel
2. Link jobs to workflows for automated execution
3. Monitor history, upcoming runs, and the activity heatmap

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
GET  /api/settings           # Get app settings
PUT  /api/settings           # Update app settings
POST /api/storage/sources    # List storage sources
POST /api/storage/list/:sourceId  # List files in a storage source
```

### WebSocket

Connect to `/ws` for streaming text generation:

```javascript
const ws = new WebSocket('ws://localhost:3001/ws');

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
  // data.type: 'token' | 'complete' | 'error'
};
```

## Development

### Scripts

```bash
npm run dev          # Start both frontend and backend
npm run dev:web      # Start frontend only
npm run dev:server   # Start backend only
npm run build        # Build all packages
npm run lint         # Run ESLint
npm run typecheck    # Run TypeScript checks
```

### Qwen3 Audio Wrapper Setup

Use [setup-qwen3-audio.ps1](/setup-qwen3-audio.ps1) to scaffold a local Python environment for the Qwen3 audio wrapper. The app expects a wrapper exposing:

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

**In progress, toward v0.2.0:**
- Accounts & authentication — the foundational piece the rest of v0.2.0 builds on
- A broader routing refactor, breaking large files into smaller, well-tested modules
- **3D Models** panel — text-to-3D and image-to-3D generation
- **Code** panel — a CodeMirror-based editor built into the Studio
- **Inbox** panel — a unified inbox with connected social account pulls
- **Calendar** panel — Day/Week/Month/Agenda views, a natural-language quick-add, conflict detection and free-slot search, with scheduled tasks shown as a read-only overlay (see `docs/calendar.md`)
- Zero-setup local inference for Text (`node-llama-cpp`) and Audio (`transformers.js`), so baseline generation works immediately after install with no separate runtime to configure

**Planned:**
- Calendar sync (CalDAV / Microsoft Graph) so the email-account calendars in the Calendar panel become writable
- **CookBook** — a self-evaluating panel that benchmarks your hardware and recommends which local models will actually run well on it

## Contributing

Contributions are welcome. Given the refactor and auth work currently in progress, please hold pull requests until v0.2.0 lands and the foundation settles underneath it — building on top of it now risks rework. Issues, discussion, and feedback are welcome at any time.

## Support This Project

LoFi AI Studio is free, and will stay free, for individual use. If you'd like to support ongoing development:

- [Buy Me a Coffee](https://buymeacoffee.com/brandonreeg)
- [Patreon](https://www.patreon.com/cw/BrandonReed_Dev)
- [PayPal](https://www.paypal.me/brandonreeddev)

For business or enterprise inquiries: [brandonreed.dev@gmail.com](mailto:brandonreed.dev@gmail.com)

## License

This project is licensed under the [MIT License](./LICENSE). A dual-license tier for business/enterprise use is under consideration for a future release; the core project remains MIT.
