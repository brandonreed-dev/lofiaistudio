# Workflows

How a workflow runs, which node types actually execute, and what the editor deliberately does not
draw. Written as the companion to `docs/context/skills.md`, because the two share the one runner.

## Where it lives

| Concern | File |
| --- | --- |
| Panel root | `apps/web/src/components/panels/workflows/WorkflowsPanel.tsx` |
| Tabs, inspector types | `.../workflows/types.ts` |
| Node catalogue (label, colour, category) | `.../workflows/nodeCatalog.ts` |
| Node card (icons) | `.../workflows/nodeCard.tsx` |
| Pure graph logic (import, convert, round-trip) | `.../workflows/workflowHelpers.ts` |
| Pure run logic (statuses, log lines, dirty) | `.../workflows/workflowEditorHelpers.ts` |
| The editor's state machine | `.../workflows/hooks/useWorkflowEditor.ts` |
| Hotkeys (`f` `Tab` `Del` `Cmd+S` `Cmd+Enter` `Esc`) | `.../workflows/hooks/useWorkflowHotkeys.ts` |
| **The runner** | `apps/server/src/routes/api/workflowRunner.ts` |
| Routes (CRUD, run, versions) | `.../routes/api/workflows.ts`, `.../workflowRunner.ts` |
| Node-type list (runtime) | `packages/shared/src/workflowNodes.ts` |
| Format detection (native / ComfyUI / n8n) | `packages/shared/src/workflowFormat.ts` |
| Route | `/workflows` (`routes/routePaths.ts`), nav group **Manage** |

## What actually executes

The palette offers **21** node types; the runner branches on **9**. That is the most important fact
about this subsystem, so it is a table rather than a sentence:

| Node type | Runs? | What it does |
| --- | --- | --- |
| `trigger.manual` · `trigger.schedule` | — | entry markers; the trigger is recorded, nothing executes |
| `model.text` | **yes** | one completion through `resolveTextModel` (local-first) or a named cloud provider; the prompt is **templated** (below), falling back to `input.prompt` |
| `model.image` | **yes** | `textToImage` through the resolved image model; prompt and negative prompt templated |
| `model.video` | **yes** | `textToVideo`; prompt and negative prompt templated |
| `model.audio.tts` | **yes** | `synthesize`; the text is templated |
| `skill` | **yes** | the skill's own `executionType`: HTTP call, nested workflow, or a Studio operation |
| `output.note` · `output.toast` · `output.file` · `output.database` | **yes** | record the run's output; `toast` is the only one of the four that is templated |
| `model.audio.stt` · `logic.*` · `utility.http` · `utility.subworkflow` · `utility.comment` · `output.email` · `agent.ref` | **no** | declared and drawn, executed by nothing — a node of one of these types produces **no output key at all** |

A node type that cannot run is still offered in the picker, and the inspector's Output tab says the
node produced nothing. That is a known gap, not a design: closing it means implementing the node in
the runner (each is its own change) or removing it from `NODE_TYPE_META`.

**Chaining is limited to the prompt.** `model.text`, `model.image` (prompt and negative prompt),
`model.video` and `model.audio.tts` send their text through `resolveTemplate`, so one node's answer can
be a later node's input:

```json
{ "id": "summary", "type": "model.text", "config": { "prompt": "Summarise: {{input.notes}}" } }
{ "id": "french",  "type": "model.text", "config": { "prompt": "Translate to French: {{summary.text}}" } }
```

`buildContextMap` gives each node its **upstream** outputs only — `{{nodeId.field}}` for a specific
predecessor, `{{field}}` for a flattened top-level key, `{{input}}` for the run's own input. Three rules,
all of them `resolveTemplate`'s (shared with `output.toast`, so the two cannot disagree):

1. an **unresolvable** path leaves `{{…}}` visible in the text — a readable bug, not an empty string
   that quietly changes the prompt's meaning;
2. `null` and `undefined` count as unresolved;
3. anything else is stringified, so `{{first.tokens}}` works too.

A template is a **reference, not an expression**: no indexing, no arithmetic, no function calls
(`{{a.text.toUpperCase()}}` is sent verbatim). A `skill` node's `input` values are **not** templated
yet, and neither are `output.note` / `output.file`'s filename — the model nodes and the toast are.

## A run

`POST /api/workflows/:id/run` → `runWorkflow(workflow, trigger, input?)`:

1. a `workflowRuns` row is created `running`, and an activity row `workflow.run.started`;
2. the nodes execute in **topological order** (`topologicalSort` over the edges);
3. each node's output is keyed by its id in one `output` record — the editor's per-node status, the
   Output tab and the execution log are all derived from that record, never from a second clock;
4. the run is closed `completed` or `failed`, with an activity row, a `durationMs`, an optional
   `costEstimate` (cloud nodes only) and a `jobEvents` emit (`workflow.run.completed` / `.failed`).

A node that cannot run does **not** fail the run: it writes `{ skipped: true, reason }` and the run
continues. A node that throws writes `{ error }` for itself and the run continues too — only a throw
outside a node's own branch fails the run. So "completed" means *the graph finished*, not *every node
succeeded*; the Output tab is where a skipped node is visible.

`estimateWorkflowCost` sums a per-node estimate for `model.*` nodes that name a cloud provider and
model. Local inference records no cost, so a local workflow's `costEstimate` is absent rather than
`$0.00` — the rule `docs/context/dashboard.md` applies to the Dashboard.

## Versions

`WorkflowVersion` mirrors the skill version: one monotonic `versionNumber` per workflow, published
deliberately (`POST /api/workflows/:id/versions`), never pruned, and never created by saving. A
restore writes the snapshot back; `versionNumber` is the **only** counter — the type no longer carries
a second `version` field.

## The editor

- **The canvas is ReactFlow's state, not a store slice.** `useWorkflowEditor` owns nodes, edges,
  selection and dirty tracking; `workflowsStore` keeps only the persisted view (the open tab and the
  open workflow), and both are re-validated on load so a stale value falls back instead of rendering
  nothing.
- **One node registry.** `nodeCatalog.ts` owns label, colour and category per type; the palette, the
  canvas and the inspector all read it, so a type cannot exist in one and be missing in another.
- **The run is not faked.** There is no progress bar and no live tail: a run produces a record when it
  finishes, and the log says "not a live tail".
- **Test step is absent.** The runner has no single-node endpoint, so the inspector's button reads
  "Execute workflow" and its tooltip says why.

## Import and export

`lib/services/workflowImport.ts` accepts three formats — native, ComfyUI and n8n — detected by
`detectFormat` in `packages/shared/src/workflowFormat.ts`. A ComfyUI graph **materialises a skill per
node class** (`source: 'comfyui'`, `requires: 'comfyui'`), which is why those skills appear in the
Skills panel after an import, and why the seed bundle refuses a ComfyUI graph as a default.

Export writes the native JSON, which is the same shape the bundle loader reads.

## Not implemented (deliberate)

- **Nine of the 21 node types** (see the table above).
- **Templating in a `skill` node's `input`, and in `output.note` / `output.file`'s filename.** The
  model nodes and `output.toast` render; the rest pass their config through as written.
- **`logic.*` control flow.** Nodes execute in topological order with no skip propagation, so a branch
  or a loop has nothing to act on.
- **A live progress channel.** No per-node progress, no streaming, no span timings; node output is
  recorded per node after the node finishes.
- **A marketplace.** There is no registry; Import and the shipped `defaults/` bundle are the two ways a
  workflow arrives.

## Tests

| Area | File |
| --- | --- |
| The runner: order, context, every executing node, skips, failures, cost | `apps/server/src/routes/api/workflowRunner.test.ts` |
| Routes: CRUD, run, versions, validator | `apps/server/src/routes/api/workflows.test.ts` |
| Run → statuses, log lines, dirty compare | `.../workflows/workflowEditorHelpers.test.ts` |
| Import/convert/round-trip | `.../workflows/workflowHelpers.test.ts` |
| The `{{…}}` rule: dotted paths, nulls, non-objects, no expressions | `packages/shared/src/template.test.ts` |
| The editor's state machine, canvas, inspector and hotkeys | `.../workflows/hooks/*.test.ts`, `.../parts/editor/*.test.tsx` |

```sh
npm test -w @lofiaistudio/server -- src/routes/api/workflowRunner.test.ts src/routes/api/workflows.test.ts
npm test -w @lofiaistudio/web -- src/components/panels/workflows
```
