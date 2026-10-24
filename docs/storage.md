# Storage & Vectors

How the Storage panel browses what the runtimes wrote, what each figure measures, and
which parts of the design mock it deliberately does not do.

## Where it lives

| Concern | File |
| --- | --- |
| Panel root | `apps/web/src/components/panels/storage/StoragePanel.tsx` |
| Panel-local types | `.../storage/types.ts` |
| Category / sort / source tables | `.../storage/storageCatalog.ts` |
| Pure logic (filter, sort, stats, breadcrumbs, URL, capabilities, captions) | `.../storage/storageHelpers.ts` |
| The directory read + navigation | `.../storage/hooks/useStorageDirectory.ts` |
| The listing as drawn (filtered, sorted, selections resolved) | `.../storage/hooks/useStorageFileView.ts` |
| The four figures | `.../storage/hooks/useStorageKpis.ts` |
| The one write surface (delete, upload, download, copy, handoffs) | `.../storage/hooks/useStorageActions.ts` |
| Keyboard (`/` search · Esc) | `.../storage/hooks/useStorageHotkeys.ts` |
| Parts (header, figures, tabs, breadcrumbs, filter bar, bulk bar, browser, detail) | `.../storage/parts/**` |
| Server state (sources, totals, listing, content, delete, upload) | `apps/web/src/lib/queries/storage.ts` |
| View state (browse position, filter axes, selections, layout) | `apps/web/src/stores/storageStore.ts` |
| Routes | `apps/server/src/routes/api/storage.ts` |
| The bounded counting walk | `apps/server/src/services/directoryWalk.ts` |
| File classification (shared with Code) | `apps/server/src/services/outputMimeTypes.ts`, `packages/shared/src/types/files.ts` |
| Route | `/storage` (`routes/routePaths.ts`), nav group **Manage** |

## Sources

A source is a directory the Studio knows a runtime writes into:

| id | Directory | Written by |
| --- | --- | --- |
| `lofiaistudio` | `outputsDir()` — `LOFIAISTUDIO_DATA_DIR` → `LOFIAISTUDIO_CONFIG_DIR` → `~/.lofiaistudio`, then `outputs` | the built-in runtimes, and the archiver for every generation |
| `comfyui` | `resolveComfyUIOutputDir()` | ComfyUI |
| `unsloth` | `resolveUnslothStudioRoot()` | Unsloth Desktop |

**Each root is resolved through the same helper the static mount uses.** That agreement is
load-bearing twice over: the panel's `mediaUrl`s are built from it, and the mount is
registered under exactly the same `exists` condition — so a file the panel can see is a
file the server can serve. Two resolvers were wrong about this before this pass:

- `routes/api/storage.ts` read `LOFIAISTUDIO_CONFIG_DIR` directly, ignoring
  `LOFIAISTUDIO_DATA_DIR`. With only the data dir set, the panel browsed
  `~/.lofiaistudio/outputs` while the mount served `$LOFIAISTUDIO_DATA_DIR/outputs`.
- `services/outputs.ts`'s `studioOutputsDir()` had the same bug, which was worse: an
  archived asset was *written* to one root and *served* from the other, so every
  generated image, video, audio clip and mesh 404'd. It now delegates to
  `paths.outputsDir()`.

A source whose directory is missing is still listed, marked **not written yet**, and its
files count reads `0` — a runtime that has produced nothing is visible as exactly that
rather than vanishing from the picker. Studio's own outputs are attributed to no external
service (the archiver and the built-in runtimes write them), which is why the
source→service table maps `lofiaistudio` to `null` rather than inventing a status.

## What each figure measures

| Figure | Definition | Coverage rule |
| --- | --- | --- |
| Sources | `present / total` from `GET /api/storage/sources` (`exists`) | always; the caption names a directory that is not there |
| This folder | files + folders in the open directory, and the source's own file total | always; "After the filter" when one is on |
| Data drive | `used / total` from `GET /api/system/resources` (`disk`) | **`—` and "Not reported by this platform"** when `statfs` cannot answer — never a zero |
| Writer runtimes | connected ÷ total over the services that write these sources (`SOURCE_SERVICE`), from `GET /api/runtimes` | `—` until the list arrives; the caption names what is offline |

Two rules the figures keep:

- **A missing measurement is not a zero.** The drive figure is `—`, not `0 GB`.
- **The drive is not this source.** The card says so: *"The whole drive at /home — not just
  this source"*. `GET /api/storage/stats` does report per-source bytes, but the card shows the
  host figure the mock drew, and the caption says which one it is.

## The listing

- **Filter pills** are the seven real `FileCategory` values plus *All*. `other` is a real
  category — it is what the classifier returns for anything without a preview
  (`.safetensors`, `.bin`, `.onnx`) — and without a pill for it those files could only ever
  be seen under *All*. The mock's single "Code & Tensors" pill is deliberately split into
  **Text & code** and **Other**, because it conflated two different things: source code the
  panel can show you, and a binary blob it can only hand you.
- **Directories are always visible**, whatever the pill says. A folder has no MIME
  category, so filtering it out would make the panel's own navigation disappear the moment
  you picked "Images".
- **Search** matches the name and the extension. The mock also searches tags; a file in this
  app carries no tags, and an empty half of a filter makes a miss look like a bug.
- **Sort** offers modified-newest/oldest, name and size. Directories sort first regardless,
  because a folder's own entry size is not its contents.
- **The name is the button** that opens the folder or the detail rail. The card and the row
  are not click targets, so the bulk checkbox and the ⋯ menu are siblings of the control
  rather than nested inside one.
- **The ⋯ menu** is a Radix dropdown (keyboard navigation, focus return and Escape come
  free) and lists only what `capabilitiesFor` says the entry can do: a folder has no
  download, and a `.safetensors` has no panel to open it in.
- **The bulk toolbar** is kept from the panel this replaced, because the mock has none and a
  redesign that silently drops a capability is a regression. "Select all shown" is scoped to
  what the filter is showing, so a bulk delete cannot reach a file you cannot see.
- **Upload** is the one write the old panel had an endpoint for and no button. It uploads
  into the open source and folder, one request per file, and reports both halves — *"Uploaded
  2, failed 1"* — rather than claiming success for a partial run.

## The detail rail

The mock puts Preview / Metadata / Vector-indexing behind three tabs in a full-screen
lightbox. In a ~340 px rail, tabs would hide the metadata behind a click for no gain, so the
sections are stacked under the mock's own headings — and the vector section is absent
(see *Not implemented*).

Every preview branch from the panel this replaced is preserved: an image, a video, an audio
player, an interactive 3D viewer for the formats `model-viewer` can load (and a download card
for the ones it cannot), and a text/JSON buffer read from the server. A file whose `mediaUrl`
is absent says **"This file is not served by the storage mount"** instead of rendering a
broken element — the same discipline `CodeFileEntry.mediaUrl` carries, for the same reason.

The three cross-panel handoffs are kept, and they are the *existing* contracts: **Image
Studio**, **Video Studio** and **3D Studio** navigate with `previewImageUrl` /
`previewVideoUrl` / `previewModelUrl` in router state, which is what those panels already
register as a history entry. Audio has no such contract, so it previews inline rather than
offering a button that would open a panel with nothing to show.

## The store and the query split

| Where | What | Why |
| --- | --- | --- |
| `lib/queries/storage.ts` | sources, totals, the directory listing, a text file's content, delete, upload | Server state belongs in the query cache: `(source, path)` **is** the cache key, going back is instant, and a write refreshes every listing by invalidation instead of a hand-rolled reload |
| `stores/storageStore.ts` | the browse position, the filter axes, both selections, the layout, **and the source list** | These cross component boundaries — the tabs, the breadcrumbs, the filter bar and the listing all read them |

**The source list stays in the store on purpose.** Four other panels' Save-to-Storage hooks —
`panels/{image,video,audio,model3d}/hooks/use*SaveToStorage` — read `sources`,
`activeSourceId`, `isLoadingSources` and call `loadSources()`. That is a cross-panel contract,
so moving it to the query is a change to four other panels and would be its own pass. The cost
is that the Dashboard's `useStorageSources()` and the store's `loadSources()` hit
`/api/storage/sources` separately.

The layout is persisted (`localai-storage-view`); the filter, the sort and the search are not,
because a stale search that hides every file is a worse greeting than a full list.

## API

| Route | Purpose |
| --- | --- |
| `GET /api/storage/sources` | The three sources, with labels and `exists` |
| `GET /api/storage/stats` | Per-source `files`, `directories`, `bytes`, `truncated` |
| `GET /api/storage/list/:sourceId?path=` | One directory, with a `mediaUrl` per file and an `error` when the root is missing |
| `GET /api/storage/read?path=` | A text/JSON file's content |
| `DELETE /api/storage/delete?path=` | Delete a file |
| `POST /api/storage/upload/:sourceId?path=` | Upload one file into a source (and sub-directory) |
| `POST /api/storage/mkdir/:sourceId?path=` | Create a folder — **no UI**, see below |

Every path-taking route resolves the target and refuses anything outside the source root
(`403 Path traversal denied`). Upload and mkdir create missing directories.

The walk behind `/stats` is bounded (`services/directoryWalk.ts`: depth 8, 20 000 entries,
dotfiles and `node_modules`/`dist`/`out`/`build`/`.git`/`.next`/`.cache` skipped, symlinks
never followed) and reports `truncated`, because a directory that has collected tens of
thousands of renders must not turn one request into a stall — and a total that silently
stopped counting is worse than one that admits it did. That skip table is now the **one**
table: the Code panel's workspace walk imports it, so a folder counted by one cannot be
invisible in the other.

## Not implemented (deliberate)

- **Vector indices and embeddings.** The mock's fourth source tab, its per-file "Vector
  Indexing" tab, its "Vectorized" badge, its "Generate Embeddings Now" and its four vector
  databases have nothing behind them: no adapter can produce an embedding, there is no vector
  store, and `docs/models.md` records that the model layer has no embedding modality. A tab
  that writes nothing is the failure `docs/agents.md` documents for `TaskSchedule.agentId`, so
  none of it is rendered. See *The vector subsystem* below.
- **Tags.** A file carries none, so search covers the name and the extension only.
- **Folder creation.** `POST /mkdir/:sourceId` exists and is tested; the mock asks for no
  affordance, so the panel offers none.
- **A theme toggle.** The shell owns theming (`Layout`), so the mock's 🌓 button is not
  duplicated here.
- **Renaming or moving a file.** No route, and the mock asks for neither.
- **A sidebar badge.** Storage counts nothing in the nav: the panel's own tabs carry the
  per-source counts, which is where "how much is in there?" is actually asked
  (`docs/navigation.md`).

## The vector subsystem (planned, not built)

The mock's vector half is a real feature request, and it needs a server subsystem before any
of it can be drawn. What it would take, in the order it should land:

1. **An embedding capability.** The two verified paths are `POST /api/embed` (Ollama; batch
   `input`, answers `{ embeddings: number[][] }`) and `POST /v1/embeddings` (the OpenAI wire
   protocol, which one new `openaiEmbed.ts` beside `openaiChat.ts` would give LM Studio,
   `llama.cpp --server`, vLLM and the cloud providers at once). Both would be reached through
   an `EmbedCapableAdapter` narrow interface — `asChatCapable` is the precedent. A
   transformers.js path needs a new embedding family in `classifyModelDir` (it knows audio
   families only) plus a models-directory convention; `node-llama-cpp`'s
   `LlamaEmbeddingContext` needs a context separate from the chat one.
2. **A store.** Migration `0002_vector_index`: a `vector_collections` table (name, source,
   path, model, runtime, dimensions, metric, chunking, status) and a `vector_chunks` table
   (`Float32` embeddings as BLOBs, ~3 KB per 768-dimension chunk), with a brute-force
   cosine / L2 / inner-product search and a stated chunk cap.
3. **An indexer.** Walk a source (reusing the same skip table), read `text` and `json` files
   only, chunk, embed in batches, skip unchanged files by `size` + `modifiedAt`, and record a
   per-collection status while it runs.
4. **Routes.** Collections CRUD, `POST /:id/index`, `POST /:id/query` (real top-k with real
   scores), and a derived list of embedding-capable models.
5. **The panel.** The fourth source tab with real collection cards, a real query playground, a
   real re-index, and the per-file badge derived from the listing.

None of the mock's numbers would carry over: its four collections across LanceDB / ChromaDB /
Qdrant become real collections on **one** engine, its `412,000 vectors` and `1.4 GB` become
the real sums, and its embedding-model list becomes whatever embedding-capable models are
actually installed.

## Tests

| Area | File |
| --- | --- |
| Filter, sort, stats, breadcrumbs, media URL, capabilities, captions | `.../storage/storageHelpers.test.ts` |
| Category / sort / source→service / handoff tables | `.../storage/storageCatalog.test.ts` |
| Panel wiring: listing, figures, filter, search, sort, navigation, detail rail, handoff state, delete body, upload, bulk delete, missing source, axe | `.../storage/StoragePanel.test.tsx` |
| View state, the source contract, layout persistence | `apps/web/src/stores/storageStore.test.ts` |
| The walk: counts, skips, symlinks, both caps, a missing directory | `apps/server/src/services/directoryWalk.test.ts` |
| Routes: sources, stats, listing + `mediaUrl`, read, delete, upload, mkdir, traversal guards | `apps/server/src/routes/api/storage.test.ts` |
| The archived URL and the mount root agreeing | `apps/server/src/services/outputs.test.ts` |

```sh
npm test -w @lofiaistudio/web -- src/components/panels/storage src/stores/storageStore.test.ts
npm test -w @lofiaistudio/server -- src/routes/api/storage.test.ts src/services/directoryWalk.test.ts
npm test -w @lofiaistudio/web -- src/components/panels/dashboard   # the same sources read
```



