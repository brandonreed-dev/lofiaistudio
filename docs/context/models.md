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

### One unreachable runtime must not empty the list

`GET /api/models/:modality` asks each adapter that serves the modality and **skips one that throws**,
logging which and why. It used to let the error escape: the OpenAI-compatible adapter fetches `/v1/models`
over HTTP, so a configured-but-offline LM Studio turned the whole read into a 500 — and because every picker
and the Models page read that one endpoint, the app looked like it had **lost every text model** while they
sat on disk. Audio models still appeared, because that adapter does not serve audio.

An empty answer is a state, not an error: `GET /api/runtimes` is what reports a runtime as offline, and the
panel shows that next to the provider.

### A selection that cannot work is repaired, not rendered

`selectedProvider` / `selectedModel` are persisted in the browser; the models behind them are not. So a
selection outlives the models it was made for — pick `openai-compatible` while its server is up, stop the
server, and every picker scopes itself to a provider with nothing to offer while eighteen local models sit
unused.

`useModels` therefore **repairs** that state: when the selected provider is *absent from the list* and other
models exist, it moves the selection to a live runtime (preferring a loaded model) and replaces an id that
belongs to the vanished runtime. A provider that is *present* with zero models is left alone — that is a real
state the panel shows, not a broken one.

## Load state: what each runtime really does

This is the panel's central honesty rule. `loadSemantics(model)` classifies every
model, and `loadActionLabel` / `loadActionKind` / `loadActionHint` derive the one
action the drawer offers:

| `loadSemantics` | Runtimes | What `loadModel()` really does | The drawer offers |
| --- | --- | --- | --- |
| `memory` | `llama-cpp`, `transformers`, `unsloth` **image/video** | loads the weights (Unsloth POSTs a load to its own server) | **Load into memory** / **Unload from memory** |
| `pull` | `ollama` | `POST /api/pull` — a **download** into Ollama's store | **Pull model** (unloaded) / **Unload from memory** (loaded — that endpoint is real) |
| `bookkeeping` | `comfyui`, `qwen3-asr`, `qwen3-tts`, `unsloth` **text/audio**, `openai-compatible` | flips a flag in the adapter's cached list, or returns `true` without doing anything | nothing, plus a caption saying why |

Consequences, all deliberate:

- **The installed list has no load control.** Load state is a read-only
  `ModelStatusChip` there; a switch would announce an operable control that could
  not act on half the rows. Load/unload lives in the details drawer.
- **There is no "Unload all"** in the filter bar (the mock has one), for the same
  reason.
- **A refusal is reported.** `POST /load` and `POST /unload` answer with a boolean;
  `false` becomes *"The ComfyUI runtime refused to load this model."* in the drawer
  instead of leaving the row looking unchanged.

## Audio models: what the built-in engine will and will not run

Audio is the one modality where "downloaded" is not the same as "usable", because
the built-in engine (`transformers` / transformers.js) reads a specific on-disk
shape. A directory under `~/.lofiaistudio/models/audio/<repo>/` becomes a model in
the Audio panel's pickers only when **all three** hold:

1. it has a `config.json`;
2. `classifyModelDir` recognises the family — `whisper` / `moonshine` / `wav2vec`
   are STT; `vits` (MMS-TTS), `speecht5`, `supertonic`, `musicgen` and
   `style_text_to_speech_2` (Kokoro) are TTS;
3. it holds at least one `.onnx` file. A *config-only* directory is skipped, so a
   repo that ships no ONNX weights can never put a model in the picker that would
   only fail to load.

Two failure modes this catches, both seen in practice:

- **Kokoro.** `onnx-community/Kokoro-82M-ONNX` ships a stripped config —
  `{"model_type": "style_text_to_speech_2"}` — with no `architectures` and no
  "kokoro" string anywhere, because transformers.js names the architecture after
  its config class (`StyleTextToSpeech2Model`). Matching only the model *name* left
  a correctly downloaded Kokoro invisible in the picker.
- **A repo with no ONNX at all.** A safetensors-only checkpoint (the Qwen3 ASR/TTS
  repos belong to the external `qwen3-asr` / `qwen3-tts` runtimes, and the bundled
  transformers.js 4.x does not implement those families) downloads its
  config/tokenizer files and nothing runnable. The Catalog now warns before the
  download is queued, and the finished row's **Delete model** removes the whole repo
  directory that download produced.

If a model is installed and still not offered, check the Audio panel's **STT/TTS
Provider** first: the model select is scoped to the chosen provider, so a
`transformers` model is hidden while another runtime is selected.

A finished download also **refreshes the model lists** (the `download_complete`
frame invalidates them once), so a new model shows up in the pickers without a
reload.

### Voices

A voice-capable TTS repo may ship its packs in `voices/`, `spkemb/` or
`speaker_embeddings/`; `getModels` lists every `*.bin` name it finds there as
`AudioModel.voices`, and the Audio panel's Parameters rail then shows a **Voice**
select for the selected TTS model. The value travels as `params.voice`. The panel
only sends a name the selected model advertises — switching from Kokoro to a model
with no packs clears it instead of letting a stale name reach another family.

The server resolves the name to the pack's bytes and passes them to transformers.js
as a `Float32Array`. That matters for SpeechT5 and Supertonic, which read
`speaker_embeddings`: the library otherwise treats a bare name as a URL and calls
`fetch('F1')`. VITS/MMS and MusicGen do not read the option at all, so their voice
is ignored. A voice-capable model with no pack on disk gets a clear "needs a voice
pack" error rather than a low-level fetch failure.

Three details that are not obvious:

- **Kokoro is run through the model class, not the pipeline.** transformers.js's
  `text-to-speech` task is an alias for `text-to-audio`, whose candidate classes are
  `vits`, `musicgen`, `supertonic` and `speecht5` — `style_text_to_speech_2` is not
  among them, so `pipeline('text-to-speech', …)` throws
  `Unsupported model type "style_text_to_speech_2" for task "text-to-audio"`. The
  adapter loads `AutoTokenizer` + `StyleTextToSpeech2Model` itself and declares the
  inputs that class omits (`forward_params = ['input_ids', 'style', 'speed']`) —
  without that the ONNX session fails with *"Missing the following inputs: style,
  speed"*, because the base class feeds only the keys it declares.
- **The style vector is chosen per token count.** A voice pack is 512 rows of 256
  floats, one row per phoneme-sequence length, and the model takes row
  `len(tokens)` (`styleRowFor`) — so a request's `style` input is `[1, 256]`, not the
  whole pack.
- **Kokoro's speed is its own parameter**, so pitch survives; the pipeline families
  get a resample instead, where pitch does not. The rail's caption states which
  applies. Kokoro renders at **24 kHz** (its config carries no `sampling_rate`).

## Bundled weights (`defaults/models/`)

A model the repository ships lives in `defaults/models/<modality>/` and is read as a **second,
read-only root** — `modelsRootsFor(modality)` in `services/modelsDir.ts` returns the user's
directory first and the bundle's second, and `app.ts` hands both to the built-in engines.

| Rule | Why |
| --- | --- |
| The user's root is scanned first, and a name is listed once | a copy somebody downloaded must shadow the shipped one, or a stale default would override their choice for ever |
| Downloads only ever write to the user's root | the bundle is repository content; a download landing there would show up as a diff |
| `DELETE /api/models/local/:modality/:fileName` answers **409** for a file that exists only in the bundle | the user's own copy is theirs to delete even when the bundle ships the same name — the bundle is consulted only when the primary root has nothing under that name, and then "File not found" would be a lie about a file that is real |
| The engines report `bundled: true` on a model they found in the bundle | so the panel can *say* where a file came from and withhold Delete, instead of offering a button whose only outcome is that 409. The Models table shows a "Bundled with Studio" chip and the drawer's Delete is disabled with the reason |
| `GET /models/local` lists both roots, marked | it is the filesystem view: a shipped file is loadable, so leaving it out misreports what is on disk. A name in both roots is one row — the user's copy, `bundled: false` |
| `defaults/models/*` is gitignored | weights are gigabytes; ship them with Git LFS or as a release artifact |

The transformers adapter derives the bundled embeddings root the same way it derives the primary one
(`<root>/../embeddings`), so `models/audio` and `models/embeddings` stay siblings in both trees.

**Not a copy and not a link:** copying multi-gigabyte weights on every boot doubles the disk cost, and
symlinking them needs privileges on Windows.

## What each file in the folder is

A models directory is a person's folder, not a schema. The one that produced this section held eighteen
chat models, an embedding model, a multimodal projector, three MTP draft heads **and two diffusion models
saved by another tool** — and before the roles existed, all of the last three kinds were offered as chat
models (an embedder that cannot answer, a Wan video model, a Qwen-Image file with no architecture in its
header at all).

So `apps/server/src/adapters/ggufRoles.ts` reads two facts from each file's own header:

| Fact | Separates |
| --- | --- |
| `general.architecture` | the model family (`gemma4`, `qwen35`, `lfm3`, `gemma-embedding2`, `clip`, `gemma4-assistant`, …) |
| `<arch>.context_length` / `<arch>.block_count` | a **language model** from a file that only borrowed the GGUF container |

| Role | Listed as | Where it goes |
| --- | --- | --- |
| `chat` | a text model (`type: 'chat'`) | Chat, Agents, Code, Rooms |
| `embedding` | a text model with `type: 'embedding'` | the vector index's model picker; **never** a chat picker |
| `projector` | *not* a model — reported on the model it belongs to (`metadata.mmprojFile`) | `llama-server --mmproj` |
| `draft` | *not* a model — reported as `metadata.draftFile` | needs a runtime that supports MTP |
| `unknown` | *not* a model — reported with the reason | a diffusion model belongs to the image/video panels |

A projector or draft head is paired with its model by name (`mmproj-<model>`, `mtp-<model>`, quantisation
and separators aside). One whose model is not installed is reported as an orphan rather than silently
dropped — that is a real state, not an error.

The in-process engine still cannot load a projector, but Chat can attach images: a vision-capable
adapter (`openai-compatible` pointed at `llama-server --mmproj`, OpenAI, or Anthropic) receives them
as image content blocks. The llama.cpp server discovery hint now includes `--mmproj`.

`getStatus()` carries the non-models as `excluded: [{ file, role, reason, parentId? }]`, which is what lets
the panel say *why* a file is missing from the list.

## Newer than the bundled engine

The in-process engine is node-llama-cpp, pinned in `apps/server/package.json` (3.22.x at the time of
writing), and it ships its own llama.cpp build. A GGUF whose architecture was added upstream **after** that
build fails with `unknown model architecture: 'lfm3'` — the file is valid, the engine is older.

The adapter turns that into a sentence instead of a native string:

> `'LFM3-1.7B-Q8_0.gguf' is a `lfm3` model, which this build of node-llama-cpp (3.22.1) cannot load. Run it
> through a local llama.cpp server instead (Servers → Add server …), or install an engine that supports the
> architecture.`

and records `metadata.unsupportedArchitecture` on the model, so the drawer says the same thing and the
Load button disappears (a button that can only fail is worse than no button). The fact is **learned from a
load attempt**, never guessed from a file name — a model that works is never labelled broken. A later
successful load clears it.

At the time of writing this affects `lfm3` (LFM3-1.7B, LFM3-Omni-2B) and `gemma-embedding2`
(`embeddinggemma-2`); `docs/context/servers.md` has the server route that runs them today, and
`docs/refactor/13-llamacpp-lfm3.md` records the in-process rebuild that would remove the exception.

## The installed tab

- **Stat row** — five cards: installed, loaded in memory, on disk (Σ reported sizes),
  **System memory** and **System VRAM**. The last two read `GET /api/system/resources`, the
  same host figures the Dashboard and Servers use; `System VRAM` comes from `nvidia-smi` (or
  AMD's sysfs) and reads `—` when the platform has no reading. The old "Memory in use" card
  showed a runtime's own `vramUsage` (only ComfyUI advertises it), so it said "Not reported" on
  most machines. No runtime attributes bytes to an individual model, so the mock's per-model
  segmented `32 GB` bar is still not drawn.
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
| **Delete file** / **Delete model** | `DELETE /api/models/downloads/:id/file` — removes what the job produced. The server resolves the target, because it is not always the file the job tracked: an **audio** download owns a repo *directory* (the transformers.js layout), so the button reads "Delete model" and removes the directory; anything else deletes its file. Only offered for a completed **HuggingFace** job, because an Ollama pull lives in Ollama's own store. |
| **Clear** (per row) | `DELETE /api/models/downloads/:id` — forgets the **row**; the file is untouched. |
| **Clear completed** | The same call for every completed row, behind a confirmation that says the files stay on disk. |

The mock's per-job "N files" disclosure is gone: one job is one file, so there is
nothing to expand.

## API added by this redesign

| Route | Purpose |
| --- | --- |
| `DELETE /api/models/downloads/:id` | Forget a finished job's record (`removeDownload`). 409 while the job is queued/downloading/paused — that one needs cancelling. |
| `DELETE /api/models/downloads/:id/file` | Delete what a finished job produced (`deleteJobOutput`): its file, or the whole repo directory for an audio download. 409 when there is nothing of ours to remove. |

`removeDownload` deliberately does not touch the filesystem; deleting weights is
`deleteJobOutput` (per job) or `DELETE /api/models/local/:modality/:fileName` (per
path).

`useDeleteLocalModel` now invalidates the **model lists** as well as the download
list. The panel used to do the model half by hand, so any other caller left a list
advertising weights that no longer existed.

## Not implemented (deliberate)

- **A per-model memory fit figure.** Whole-host RAM/CPU/disk are available from
  `GET /api/system/resources` for the Dashboard, but nothing attributes memory to a
  specific model; only per-runtime VRAM exists (`RuntimeStatus`), and only ComfyUI
  reports it.
- **Load/unload in the list, and bulk unload.** See the load-semantics table.
- **An "Embedding" modality.** The model layer has no such modality — embeddings
  arrive as `text` models — so the mock's embedding chip/option would need a real
  signal first. What the vector feature uses instead is a **capability**:
  `asEmbedCapable(adapter)` (see `docs/vectors.md`), so a runtime that cannot embed is
  absent from the picker rather than listed and then failing.
- **Per-repo size/quantization estimates in the catalog.** They need a per-model
  memory estimate (a per-quantization file listing), which is exactly what Browse
  files already gives you.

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
