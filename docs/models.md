# Models

How the Models panel lists what the runtimes advertise, what can be downloaded,
and — the part the panel is careful about — which models can actually be loaded.

## Where it lives

| Concern | File |
| --- | --- |
| Panel root | `apps/web/src/components/panels/models/ModelsPanel.tsx` |
| Pure logic (metadata, load semantics, filters, stats, ETA) | `.../models/modelPanelHelpers.ts` |
| View state (layout + the four filter axes) | `apps/web/src/stores/modelsStore.ts` |
| Load/unload path (drawer only) | `.../models/hooks/useModelLoadActions.ts` |
| Runtime pill / memory figure | `.../models/hooks/useModelsRuntime.ts`, `useModelMemory.ts` |
| Keyboard (`/` search, Esc drawer) | `.../models/hooks/useModelsHotkeys.ts` |
| Parts (installed / detail / catalog / downloads) | `.../models/parts/**` |
| Model + catalog query hooks | `apps/web/src/lib/queries/models.ts` |
| Download query hooks | `apps/web/src/lib/queries/downloads.ts` |
| Shared types | `packages/shared/src/types/{models,downloads,modality,runtimes}.ts` |
| Server routes | `apps/server/src/routes/api/models.ts` |
| Download engine | `apps/server/src/services/modelDownloadManager.ts` |
| Route | `/models` (`routes/routePaths.ts`) |

## Where the list comes from

`useAllModels()` (`lib/queries/models.ts`) queries `GET /api/models/:modality` for
**all five modalities** and merges them. Each modality's list is one query, so a
load/unload only refetches the list it changed.

The panel used to build its list from four of the five keys, which is why 3D models
never appeared in it — `models['3d']` was simply dropped. That is fixed, and pinned
by a test.

What each adapter actually reports is what the table shows:

| Runtime | Size | Quantization | Family |
| --- | --- | --- | --- |
| `llama-cpp` | `metadata.fileSize` (read from the file) | `metadata.quantization` (from the filename) | — |
| `ollama` | `metadata.size` | `metadata.details.quantization_level` | `metadata.details.family` |
| `transformers` | — | — | — |
| `comfyui` | — | — | — |
| `unsloth` | — | — | — |

A runtime that reports nothing gets `—`, never a guess. The **On disk** stat card
sums only the sizes that were reported and says how many models it covers
(*"3 of 7 reported a size"*).

## Load state: what each runtime really does

This is the panel's central honesty rule. `loadSemantics(model)` classifies every
model, and `loadActionLabel` / `loadActionKind` / `loadActionHint` derive the one
action the drawer offers:

| `loadSemantics` | Runtimes | What `loadModel()` really does | The drawer offers |
| --- | --- | --- | --- |
| `memory` | `llama-cpp`, `transformers`, `unsloth` **image/video** | loads the weights (Unsloth POSTs a load to its own server) | **Load into memory** / **Unload from memory** |
| `pull` | `ollama` | `POST /api/pull` — a **download** into Ollama's store | **Pull model** (unloaded) / **Unload from memory** (loaded — that endpoint is real) |
| `bookkeeping` | `comfyui`, `qwen3-asr`, `qwen3-tts`, `unsloth` **text/audio** | flips a flag in the adapter's cached list, or returns `true` without doing anything | nothing, plus a caption saying why |

Consequences, all deliberate:

- **The installed list has no load control.** Load state is a read-only
  `ModelStatusChip` there; a switch would announce an operable control that could
  not act on half the rows. Load/unload lives in the details drawer.
- **There is no "Unload all"** in the filter bar (the mock has one), for the same
  reason.
- **A refusal is reported.** `POST /load` and `POST /unload` answer with a boolean;
  `false` becomes *"The ComfyUI runtime refused to load this model."* in the drawer
  instead of leaving the row looking unchanged.

## The installed tab

- **Stat row** — installed, loaded in memory, on disk (Σ reported sizes), and memory
  in use. The last one shows a runtime's own `vramUsage`/`vramTotal` (only ComfyUI
  advertises them, via `/system_stats`); when none does, the card reads *"Not
  reported"*. Nothing in this app exposes the machine's RAM, and no runtime
  attributes bytes to an individual model, so the mock's per-model segmented `32 GB`
  bar could only have been invented.
- **Filters** — search (name, id, runtime), modality chips (the real `Modality`
  union), a runtime select built from the runtimes actually present, and a status
  select. `Clear` resets all four.
- **Layout** — list (a real `<table>` with `<th scope="col">`) or grid, persisted
  under `localai-models-view`. The model's *name* is the control that selects it and
  opens the drawer, so nothing interactive nests inside a clickable row.
- **Selecting a model** also makes it the app-wide selection
  (`modelStore.setSelectedModel`), which is what the Chat/Inbox/Calendar panels read.

## The details drawer

The panel's one load/unload surface. It shows the fields the model really carries
(ID, modality, runtime, status, size, quantization, family, context, source, local
path) plus:

- the load/pull/unload action from the table above, with its caption;
- **Use in Chat / Image / Video / Audio / 3D Models** — `selectModelForProvider`
  (provider and model together, so the two cannot disagree) then a navigation to that
  panel;
- **Delete model** — only for the Studio-managed runtimes (`llama-cpp`,
  `transformers`), only while unloaded, behind `useAppDialog().confirm`, and it
  clears the app-wide selection so the refetch can auto-select a live model.

## Catalog

`GET /api/models/catalog` (HuggingFace search) and `GET /api/models/repo-files` (the
real file list for a repo). The tab keeps every behaviour it had: the modality-aware
browse (audio repos ship ONNX/transformers.js assets, so the modality has to be sent
or the API filters for GGUF and lists nothing), **Download all** with a confirmation
that spells out the file count and total size, and the Ollama registry pull row.

The mock's *"Q4: fits your RAM"* badge per repo is **not** carried over: a repo's
per-quantization sizes are not in the search response and nothing here knows the
machine's RAM. The card shows the real `quantizations` the repo tags itself with, and
real sizes once the file list is fetched.

## Downloads

A job is one file. The tab splits active from finished, and per row shows the real
transfer rate and an ETA computed from it (`(bytesTotal − bytesDone) / speedBps`),
plus pause/resume/cancel.

| Action | What it does |
| --- | --- |
| Pause / Resume / Cancel | `POST /api/models/downloads/:id/{pause,resume,cancel}` |
| **Delete file** | `DELETE /api/models/local/:modality/:fileName` — removes the weights. Only offered for a completed **HuggingFace** job, because an Ollama pull lives in Ollama's own store. |
| **Clear** (per row) | `DELETE /api/models/downloads/:id` — forgets the **row**; the file is untouched. |
| **Clear completed** | The same call for every completed row, behind a confirmation that says the files stay on disk. |

The mock's per-job "N files" disclosure is gone: one job is one file, so there is
nothing to expand.

## API added by this redesign

| Route | Purpose |
| --- | --- |
| `DELETE /api/models/downloads/:id` | Forget a finished job's record (`removeDownload`). 409 while the job is queued/downloading/paused — that one needs cancelling. |

`removeDownload` deliberately does not touch the filesystem; deleting weights stays
`DELETE /api/models/local/:modality/:fileName`.

`useDeleteLocalModel` now invalidates the **model lists** as well as the download
list. The panel used to do the model half by hand, so any other caller left a list
advertising weights that no longer existed.

## Not implemented (deliberate)

- **A machine-wide memory figure.** Only per-runtime VRAM exists (`RuntimeStatus`),
  and only ComfyUI reports it.
- **Load/unload in the list, and bulk unload.** See the load-semantics table.
- **An "Embedding" modality.** The model layer has no such modality — embeddings
  arrive as `text` models — so the mock's embedding chip/option would need a real
  signal first.
- **Per-repo size/quantization estimates in the catalog.** They need either a
  machine-RAM figure or a per-quantization file listing, which is exactly what
  Browse files already gives you.

## Tests

| Area | File |
| --- | --- |
| Metadata, load semantics, filters, stats, ETA, memory | `apps/web/src/components/panels/models/modelPanelHelpers.test.ts` |
| Layout persistence + filter state | `apps/web/src/stores/modelsStore.test.ts` |
| Panel wiring: list/grid, filters, drawer, load/unload, Use in …, delete, catalog, downloads, a11y | `apps/web/src/components/panels/models/ModelsPanel.test.tsx` |
| Delete/download hooks (incl. the model-list invalidation) | `apps/web/src/lib/queries/downloads.test.tsx` |
| Job lifecycle incl. `removeDownload` | `apps/server/src/services/modelDownloadManager.test.ts` |
| Routes incl. `DELETE /downloads/:id` | `apps/server/src/routes/api/models.test.ts` |

```sh
npm test -w @lofiaistudio/web -- src/components/panels/models
npm test -w @lofiaistudio/web -- src/lib/queries/downloads.test.tsx
npm test -w @lofiaistudio/server -- src/services/modelDownloadManager.test.ts src/routes/api/models.test.ts
```
