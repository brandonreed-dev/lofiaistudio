# Vector indices

The Studio can turn a folder of text or JSON into embeddings and search it by meaning. That is
the whole feature: **one local engine, one folder per collection, real scores**.

The Storage panel's second view — *Vector indices* — is the only UI for it. Nothing else in the
app reads these tables yet.

## What it is, and what it deliberately is not

The redesign mock for the Storage panel showed three vendor databases (LanceDB, ChromaDB, Qdrant)
holding "2.7M vectors across 4 databases", with a Vector-indexing tab that appeared to write to
all three. None of that was real, and building three integrations would have meant three
dependency trees, three failure modes and three places to keep in sync.

So the honest version of that half:

| The mock | This build |
| --- | --- |
| LanceDB · ChromaDB · Qdrant | one engine: **SQLite**, already the app's store |
| "2.7M vectors across 4 databases" | the chunk count the collection's own rows hold |
| an ANN index | a **brute-force scan** under a stated cap (50 000 chunks) |
| a "Vectorized" badge on every file | `Indexed` / `Index stale`, read from real rows |
| a KPI for vectors on the Storage header | none — no collection, no figure |

There is **no vector KPI on the Storage header**, on purpose. A number that appears before any
collection exists is a number that is not measuring anything.

## The model

A **collection** is a folder, an embedding model, a metric and a chunking rule:

```
collection = (sourceId, path) + (runtime, modelId) + metric + (chunkChars, chunkOverlap)
```

Two tables (`migration 0002_vector_index`):

- `vector_collections` — the above, plus `dimensions` (discovered, not declared), `chunks`,
  `files_indexed`, `bytes`, `status`, `last_error`, `last_indexed_at`.
- `vector_chunks` — one row per chunk: `text`, `dim` (its own column, so a query never has to
  parse a blob to know what it is comparing), `embedding` (Float32 BLOB), and the file's `size`,
  `modified_at` and `content_hash`.

`chunks`/`files_indexed`/`bytes` are **denormalised counts**, refreshed by the runs that change
them. They are what makes a listing cheap: the panel never counts rows to draw a card.

### Why the metric is stored per collection

An L2 result is a **distance** — smaller is closer — while cosine and inner product are
similarities where larger is more alike. Storing the metric with the collection is what lets the
panel label a score instead of presenting three incomparable numbers as one scale. `isBetter()`
in `vectorIndex.ts` is the single place that knows the direction.

## The write path

`services/vectors/vectorIndexer.ts`:

1. **Walk** the folder with `resolveInsideSource` (the same traversal guard the Storage routes
   use) and the shared skip table from `services/directoryWalk.ts`.
2. **Read only `text` and `json`.** A `.png` or a `.safetensors` has nothing to chunk. A file
   larger than `VECTOR_LIMITS.maxFileBytes` is left out rather than truncated — indexing half a
   document would store a fragment as if it were the whole thing — and the count of what was
   left out is reported.
3. **Compare, in two steps.** Same `size` + `modified_at` → skipped without reading the file.
   Different times but the same `content_hash` → the vectors are still correct, so only the
   stored size and time are refreshed. This is what stops a `touch` or a `git checkout` from
   costing a full re-embed.
4. **Chunk** (`chunkText`, character-based with overlap) and **embed** in batches of
   `VECTOR_LIMITS.embedBatchSize`, in order — the result is matched positionally to the chunks
   that produced it, and an adapter that returns the wrong count throws rather than shifting
   every embedding by one.
5. **Replace** that file's chunks in one transaction, then refresh the collection's counts.
6. Write `status` as it goes: `indexing` while it runs, then `idle`, or `error` with the message
   the failure produced.

Caps are enforced, not hoped for: `maxFilesPerRun`, `maxFileBytes`, `maxChunksPerCollection`.
Exceeding the chunk cap fails the run with a message that says what to do about it.


## The read path

`POST /api/vectors/collections/:id/query` embeds the query through **the same model the
collection was built with** — the model is a property of the collection, not of the request —
and compares it against every stored chunk. The answer carries `scanned` and `tookMs`, so the
panel can state what a search cost instead of implying an index lookup.

## Embeddings are a capability, not a modality

`Modality` has no `embedding` member, and adding one would ripple through every model picker in
the app (`docs/models.md`). Instead:

```ts
const capable = asEmbedCapable(adapter);   // implements embedTexts()?
```

`GET /api/vectors/models` asks each registered adapter whether it can embed and only then lists
its text models. A runtime that cannot embed simply contributes nothing — the same shape as
`asChatCapable` — so a collection can never be created against a model that would fail on the
first run.

Implemented by:

- **Ollama** — `POST /api/embed`.
- **OpenAI-compatible** (LM Studio, vLLM, llama.cpp's server) — `POST /v1/embeddings`, in
  `adapters/openaiEmbed.ts`.
- **`transformers.js` (built-in)** — a `feature-extraction` pipeline (`pooling: 'mean'`,
  `normalize: true`) over a downloaded encoder in `models/embeddings/<repo>/`. Listed as *text*
  models with `type: 'embed'`, which is what lets the filter above see them.
- **llama.cpp (built-in)** — `LlamaEmbeddingContext` on a second model instance, so a chat model
  being unloaded cannot take the evaluator with it mid-index. Any GGUF answers here; a model
  trained for retrieval is the one worth choosing.

So a vector index no longer needs a server running: install an encoder, and the picker offers it.

## API

| Route | What it does |
| --- | --- |
| `GET /api/vectors/collections` | every collection, with its stored counts |
| `POST /api/vectors/collections` | create one (validated: source, path, model, metric, chunking) |
| `GET /api/vectors/collections/:id` | one collection |
| `DELETE /api/vectors/collections/:id` | delete it and its chunks |
| `GET /api/vectors/collections/:id/preview` | what a run would read, before building it |
| `POST /api/vectors/collections/:id/index` | **start** a run → `202` with the row as it stands |
| `POST /api/vectors/collections/:id/query` | search: real top-k, real scores, `scanned`, `tookMs` |
| `GET /api/vectors/models` | the models whose runtime can embed |
| `GET /api/vectors/files?sourceId=&path=` | which files in a folder are indexed, and whether they are stale |

`index` answers **202 rather than waiting**: a folder of documents is a batch of model calls, and
holding the request open would tell the panel nothing until it was over. The run writes its own
`status`, and that row is what the panel polls (1.5 s while `indexing`, not at all otherwise).

A refusal is a `400` with a reason — an unknown source, a path that escapes it, a runtime that
cannot embed, a chunk size outside the bounds, an overlap as large as the chunk. A `500` is
reserved for "this should not have happened".

## The panel

- **`Vector indices`** tab in the source strip, with a real collection count.
- A card per collection: chunks, files, dimensions, model, metric, chunking, bytes on disk,
  last-built time, and the run's own status chip. A collection that has never been built reads
  `0` and `—`, never a plausible-looking total.
- **Build index / Re-index** starts a run. **Query** opens an inline playground that reports the
  metric, the direction to read it in, the scan size and the time.
- **New index** opens a dialog whose model picker is the derived list — and which says so when no
  installed runtime can embed.
- **`Indexed` / `Index stale`** on a file card, row and in the detail rail. `stale` is the honest
  half: a file whose bytes changed since it was indexed is *not* searchable as it is now.

Files themselves are never modified. Deleting a collection deletes only its vectors, and the
confirmation says so.

## Limits

| Limit | Value | Why |
| --- | --- | --- |
| `maxFileBytes` | 2 MiB | a bigger file is left out, not truncated |
| `maxFilesPerRun` | 2 000 | a run that would take an hour says so instead of starting |
| `maxChunksPerCollection` | 50 000 | the brute-force scan stays a scan, not a stall |
| `embedBatchSize` | 32 | both protocols take an array; this keeps a batch bounded |
| `maxQueryChars` | 2 000 | a query is a phrase, not a document |
| `defaultTopK` / `maxTopK` | 5 / 50 | what the panel asks for, and the ceiling it can ask for |
| chunk size | 200 – 4 000 chars | below that a chunk is a word; above it, a document |

## Tests

- `services/vectors/vectorIndex.test.ts` — the pure half: chunking, hashing, the three metrics
  and their directions, top-k ordering, the Float32 round trip, dimension agreement.
- `services/vectors/vectorIndexer.test.ts` — the run's rules, against the real store and a real
  temp source tree: the incremental skip, the hash-only refresh, a changed file's replace, a file
  with no text left, the three caps, both dimension refusals, the walk's bounds and skips, the
  error row a failed run leaves, ranking with the scan cost, and which runtimes can embed. Also
  where two findings are pinned: `options.relativePath` is inert (the walk target and the
  equality filter are the same value), and three walk branches are unreachable on Windows.
- `routes/api/vectors.test.ts` — the whole pipeline end to end against the real SQLite store,
  with a deterministic stub embedder: index → search → real scores, skip-unchanged,
  touched-not-re-embedded, shrink replaces rather than accumulates, stale detection, cascade
  delete, and every refusal.
- `components/panels/storage/parts/vectors/VectorIndicesTab.test.tsx` — the panel against MSW,
  including an L2 collection (to pin the score direction) and a failed run.
