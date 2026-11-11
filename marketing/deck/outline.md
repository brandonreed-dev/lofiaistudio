# LoFi AI Studio — Product Overview Deck (marketing)

The deck itself is `marketing/deck/index.html`: one self-contained file, no build step, no dependencies.
This document is the copy deck and speaker notes, so the same content can be reused for a one-pager,
a website section or a sales call without opening the HTML.

## How to use it

| Action | How |
| --- | --- |
| Present | Open `index.html` in any modern browser. `→` / `←` / `Space` / `Home` / `End` move between slides. |
| Jump to a slide | `index.html?slide=7` |
| Export to PDF | Press `P` (or `?print`), then **Print → Save as PDF**, landscape, margins **none**, background graphics **on**. |
| Re-run a capture set | Drop new PNGs in `marketing/screenshots/v0.2.0/` and update the `src` paths; nothing else needs to change. |

Slide size is a fixed 1280×720 stage that scales to the viewport, so what is on screen is what lands in the PDF.

## Deck shape

18 slides: 15 in the main narrative, 3 appendix reference slides. Roughly 12 minutes at a minute a slide,
or 5 minutes if you only take the cover, the problem, the product, local-first and the close.

| # | Slide | Job it does |
| --- | --- | --- |
| 1 | Cover | Name the product and the promise in one breath. |
| 2 | The problem | Establish the assembly-job pain before showing any UI. |
| 3 | The product | "One dashboard, five modalities, one deck." |
| 4 | Local-first | The differentiator, stated as a boundary not a slogan. |
| 5 | Five modalities | Proof of breadth. |
| 6 | Zero setup | Remove the "is this going to be a weekend of yak-shaving?" objection. |
| 7 | Orchestration | Move from generation to work. |
| 8 | Defaults | Answer "what do I do first?" |
| 9 | The rest of the day | Show it is a workspace, not a toy. |
| 10 | Integrations | Control over what connects. |
| 11 | Security | Earn the privacy claim. |
| 12 | Architecture | Credibility for technical buyers. |
| 13 | Roadmap | Honesty about maturity. |
| 14 | Who it's for | Self-selection, including who it is *not* for. |
| 15 | Get started | One clear next action. |
| A1 | Runtime matrix | Reference for the technical question. |
| A2 | API surface | Reference for the integration question. |
| A3 | Gallery | The remaining panels. |

---

## Slide copy and speaker notes

### 1 · Cover
**On slide:** *Your AI studio. Entirely on your machine.* — v0.2.0 Foundation · Local only · Works offline · Bring your own models · MIT licensed.

**Say:** "LoFi AI Studio is one place to run AI on your own hardware — text, image, audio, video and 3D — with agents and workflows on top. Nothing is sent anywhere unless you decide to send it."

### 2 · The problem
**On slide:** *A studio's worth of tools. None of them talking to each other.* Three cards — separate installs, no connective tissue, the cloud shortcut — plus the pile of things people actually juggle.

**Say:** "If you run AI locally today you own four apps, three scripts and a spreadsheet of prompts. They don't share memory, they don't share a schedule, and nothing tells you what ran last night. Hosted tools fix that by taking your data and billing you per token. We wanted the integration without either cost."

**Caveat to keep honest:** this slide is framing, and the slide says so. Do not add invented statistics to it.

### 3 · The product
**On slide:** *One dashboard. Five modalities. One deck.* Dashboard screenshot + four claims.

**Say:** "One navigation, one model picker per modality, one place that says which runtime is behind it. Local by default; cloud is a switch you turn on, per job."

### 4 · Local-first, not local-only
**On slide:** five commitments (no silent fallback, cloud is a per-job decision, keys encrypted at rest, offline once downloaded, nothing to be priced out of), an illustrative activity log, and the closing line: *the app never switches to the cloud on its own.*

**Say:** "This is the part that matters. When a runtime is down you get told — your prompt is not quietly forwarded to a server you didn't choose. The log line 'not sent to the cloud' is the whole design in five words."

**Note:** the log block is labelled *example* on the slide. Don't present it as a real customer capture.

### 5 · Five modalities
**On slide:** five numbered cards, one per modality, plus a four-up screenshot strip.

**Say:** "Text streams over WebSocket with memory modes and a tool trace per reply. Image and video go through ComfyUI with every diffusion parameter exposed. Audio does speech-to-text and text-to-speech in the same workspace with separate models for each direction. 3D previews in the browser."

### 6 · Zero setup
**On slide:** the runtime table — what runs today, what is optional, what cloud adapters exist.

**Say:** "Text and speech have built-in engines, so there's nothing to install before your first generation. Ollama, ComfyUI, Unsloth and the Qwen3 wrapper are accelerants, not prerequisites. And the cloud column is short on purpose: we only list providers that have a real adapter."

### 7 · Orchestration
**On slide:** Agents · Workflows · Skills · Jobs · Group Chat · Tasks & Projects.

**Say:** "This is the layer above the models. Agents are personas with their own model and skills, and every run is recorded, so the roster shows measurements rather than vanity counters. Workflows are a node editor that imports ComfyUI and n8n graphs. Skills are the smallest unit — an HTTP call, a workflow trigger, an in-process operation. Jobs run on cron *and* on events, so an offline runtime or a webhook can start work."


### 8 · Defaults
**On slide:** 26 skills / 10 categories · 6 workflows · 0 setup steps.

**Say:** "A fresh install isn't an empty shell. Twenty-six skills and six workflows ship with the app and are imported on first boot — summarise, translate, redact PII, transcribe, index a folder, run a workflow. They're files under `defaults/`, so adding one is adding a file, and a bundle is optional."

**Do not say "nineteen skills".** The README says nineteen; the shipped bundle actually contains 26 skills and 6 workflows (verified in `defaults/skills/` and `defaults/workflows/`). The README needs fixing — the deck uses the real numbers.

### 9 · The rest of the day
**On slide:** Inbox · Socials · Calendar · Tasks · Code · Activity, with Tasks and Projects screenshots.

**Say:** "The studio isn't only a prompt box. Mail syncs into an Inbox with a badge that matches the page. Socials publishes to Bluesky, Reddit and X from one queue and reads the replies back. The Calendar overlays your scheduled runs on the agenda. Tasks is a Kanban board where agents can be assignees. Code browses your storage and the repo in an editor — and deliberately won't run it."

### 10 · Integrations
**On slide:** cloud models, chat channels, Craft suite; two rules — off is off, read-only by default.

**Say:** "Everything here is opt-in and visible. A provider you switch off leaves the adapter registry entirely. A room, a schedule or a workflow node gets reading tools only — writing needs a human."

### 11 · Security
**On slide:** loopback + launch token · host/origin allowlists + SSRF guard · accounts, roles, sessions · nothing reporting home.

**Say:** "Privacy has to be enforced, not asserted. The server binds to loopback and every API call carries a token minted at launch. Outbound HTTP skills pass an SSRF guard. There's no telemetry, no crash reporter and no auto-updater in the build at all."

### 12 · Architecture
**On slide:** the monorepo diagram plus four engineering claims.

**Say:** "React and Vite on the front, Node and Express behind it, SQLite through Node's built-in driver so there's no database to run. Shared types mean a payload change fails the build. CI lints with warnings treated as errors and then boots the app to walk a first run."

### 13 · Roadmap
**On slide:** 0.1 MVP ✓ → **0.2 Foundation (in progress)** → 0.3 Community → 0.4 Business → 1.0, plus CookBook.

**Say:** "0.2 is a foundation release: accounts, a stability and coverage pass, built-in runtimes. 0.3 is the sharing surface — a real registry for prompts, templates and workflows. CookBook, the hardware benchmark that recommends models for your machine, is on the roadmap, not in the build."

### 14 · Who it's for
**On slide:** four audiences, plus an explicit *probably not the right fit if…* card.

**Say:** "If your work can't leave the machine, this is built for you. If you want a hosted multi-tenant service or a tool that silently falls back to the cloud when your GPU runs out, we're deliberately not that — and it's better to say so now."

### 15 · Get started
**On slide:** three download buttons (links pending), the from-source commands, Node requirement, support and enterprise contact.

**Say:** "Free for individuals, MIT licensed. Download for your platform, or clone and `npm run dev`. If you want to support the work, there are three links; for business use, there's an address."

**Before external use:** replace the three `data-placeholder` links with real release URLs, and add the repository URL to the `git clone` line.

### A1 · Runtime support matrix
The full table, per modality, split into local runtimes and opt-in cloud providers. Use it when someone asks "does it support X?" rather than asserting from memory.

### A2 · API surface
The core REST verbs, the `/ws` frame shape, the token header, and the list of API routers. Use it to show the app is inspectable rather than a sealed binary.

### A3 · Screenshot gallery
Agents, Workflows, Skills, Servers, Models, Storage. Captured from the **v0.1.0** build — a v0.2.0 capture set is still to be produced.


---

## Facts and where they come from

Every claim on the slides traces to the repository. If a number changes, change it here first.

| Claim on slide | Source |
| --- | --- |
| Five modalities, panel list, nav groups | `docs/context/navigation.md`, `apps/web/src/routes/router.tsx` |
| Text / Image / Audio / Video / 3D feature lines | `README.md` § Features |
| Built-in runtimes, optional runtimes, cloud adapters | `README.md` § Runtime support, `apps/server/src/adapters/` |
| 26 skills, 6 workflows, first-boot import | `defaults/skills/` (26 JSON files), `defaults/workflows/` (6), `docs/context/seed-bundle.md` |
| Loopback + per-launch token, Host/Origin allowlist, SSRF guard, no telemetry | `README.md` § Security, `docs/context/security.md` |
| AES-256-GCM key storage, `KeyProvider` | `docs/context/settings.md`, `apps/server/src/services/` |
| Accounts/roles opt-in, cloud permission per role | `docs/context/auth.md`, `README.md` |
| Electron sandbox, context isolation, no Node integration | `docs/context/electron.md` |
| Stack, `node:sqlite`, drizzle, shared contracts | `package.json`, `apps/server/package.json`, `README.md` § Project Structure |
| CI: lint zero warnings, typecheck, build, first-run walk | `.github/workflows/ci.yml`, `package.json` |
| Roadmap 0.1 → 1.0, CookBook | `docs/project.roadmap.txt`, `README.md` § Roadmap |
| Support links, enterprise email, MIT / dual-licence note | `README.md` § Support, § License |
| Socials: Bluesky/Reddit/X, `partial` state, inbound feed | `README.md` § Socials, `docs/context/socials.md` |
| Calendar: CalDAV, Microsoft Graph, Google | `docs/context/calendar.md` |
| Code panel will not run code | `docs/context/code.md` |
| Craft suite MCP client, 17 apps, write approval, folder grants | `README.md` § Integrations |
| $0.00 inference cost, no per-token meter | Derived from local execution — not a measured saving, so never quote a "saved vs cloud" figure |

## Known gaps before external use

1. **Screenshots are v0.1.0.** Recapture at v0.2.0 into `marketing/screenshots/v0.2.0/` and update `src` paths. Slide A3 says the set is pending, so the deck is honest today — but stale UI in a launch deck is still a risk.
2. **Download links do not exist yet.** All three are `data-placeholder` anchors with a visible *link pending* marker so nobody ships them by accident.
3. **Repository URL is unknown to the deck.** The quick-start shows `git clone <repository>` deliberately.
4. **README drift.** "Nineteen skills and two workflows" is out of date against `defaults/` (26 and 6). Fix the README so the deck and the repo agree.
5. **No metrics.** The deck contains no user counts, benchmark figures or cloud-cost comparisons, because none are measured in-repo. Keep it that way unless someone can point at the data.

