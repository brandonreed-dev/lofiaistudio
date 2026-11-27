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

The palette offers **21** node types. The runner branches on **19** of them; the other two
(`trigger.manual`, `trigger.schedule`) are entry markers — the trigger is recorded and nothing executes.
Since `logic.loop` landed there is no type the palette draws and the runner ignores, so this is a table
rather than the warning it used to be:

| Node type | Runs? | What it does |
| --- | --- | --- |
| `trigger.manual` · `trigger.schedule` | — | entry markers; the trigger is recorded, nothing executes |
| `model.text` | **yes** | one completion through `resolveTextModel` (local-first) or a named cloud provider; the prompt is **templated** (below), falling back to `input.prompt` |
| `model.image` | **yes** | `textToImage` through the resolved image model; prompt and negative prompt templated |
| `model.video` | **yes** | `textToVideo`; prompt and negative prompt templated |
| `model.audio.tts` | **yes** | `synthesize`; the text is templated |
| `model.audio.stt` | **yes** | `transcribe`; `audioData` (a data URL) is templated, so a node can transcribe what a `tts` node upstream produced |
| `skill` | **yes** | the skill's own `executionType`: HTTP call, nested workflow, or a Studio operation |
| `output.note` · `output.toast` · `output.file` · `output.database` | **yes** | record the run's output; `note`, `toast`, `file`'s filename and `database`'s label are all rendered |
| `utility.http` | **yes** | one guarded `fetch` through `safeFetch` (the same SSRF guard HTTP skills use); `url`, `headers` and `body` are rendered, and `GET`/`POST`/`PUT`/`DELETE` send `Content-Type: application/json` with the body for the last three |
| `utility.subworkflow` | **yes** | runs another workflow **and awaits it**, with `inputMapping` rendered and passed in; records `{ workflowId, runId, status }`, so the next node can use the child's run. Nests at most **5** deep — see the note below |
| `utility.comment` | **yes** | records its rendered `text` as `{ note }`, so the Output tab shows it and `{{c1.note}}` works downstream |
| `output.email` | **yes** | mails the run through the **first connected Inbox account** (or `config.accountId`); `to`, `subject` and `body` are rendered. No recipient or no connected account is a skip that names the gap; a transport failure is recorded on the node |
| `logic.branch` | **yes** | compares two rendered values (`left` *operator* `right`) and records `{ result, operator, left, right }`; the edges leaving it are routed by label (`true` / `false`, unlabelled = the true arm), which the inspector sets when you select the edge |
| `logic.transform` | **yes** | renders `template` once and records it as `{ value }` — a template, **not** JavaScript |
| `logic.merge` | **yes** | the OR-join, recorded: `{ merged, strategy, sources }`, where `sources` are the incoming nodes that were live |
| `agent.ref` | **yes** | one agent turn through `runAgentTask` — the agent's own model, system prompt, skills and workflows; the prompt is rendered, the reply is the node output, and the run is recorded with `trigger: 'workflow'` plus this node as its origin |
| `logic.loop` | **yes** | a bounded map: runs a **named body workflow** once per item, handing it `{{item}}` and `{{index}}`; records `{ iterations, truncated, results }`. Capped at 200 iterations, and it reuses `utility.subworkflow`'s depth guard |

**Loops run a body workflow, not the nodes drawn below them.** `logic.loop` iterates a list by running a
workflow the node names, once per item, with `{{item}}` and `{{index}}` in that run's context. Iterating
the nodes drawn *downstream* would mean re-running part of the graph inside its own execution loop — a
second runner rather than a node — so the body is a separate graph, and each iteration is exactly the
nested run `utility.subworkflow` performs and guards. The list is a JSON array, a rendered JSON array, or
one item per line; a value that renders to JSON that is not an array is a **skip that says so** rather
than one quiet iteration over an object. A loop over an empty list records `iterations: 0` — it ran, zero
times, which is a different fact from "it did not run" — and the runner caps any loop at **200**
iterations whatever the node asks for, because each one is a full nested run.

**One placeholder, no stringification.** An `iterable` of exactly `{{items}}` yields the value at that
path rather than its string form — otherwise `String(['a','b'])` (`"a,b"`) turns two items into one.
That was a real bug, found by running the shipped `batch-summarise` workflow against an array; the
lookup now lives in `lookupTemplatePath` (`packages/shared/src/template.ts`) so the same subtlety cannot
reappear in a second caller.


**Skip propagation is what makes branches mean anything.** A node whose every incoming edge is dead
does **not** run; it records `{ skipped: true, reason: 'No live upstream path' }` and the graph continues.

- An output is **live** unless it says `skipped: true` — which is why every skip in the runner writes
  that flag rather than omitting an output. A node skipped for any reason (no model, disabled skill, a
  loop that never ran) therefore stops its own chain: the alternative was a toast built from a
  `{{placeholder}}` that never resolved, which looks like a result and is not one.
- An edge leaving a `logic.branch` is dead when it disagrees with the decision. A labelled edge
  (`'true'` / `'false'`) is routed by its label; an unlabelled one is the **true** arm, so a graph drawn
  before branches executed keeps following the same path it followed then.
- The join rule is "all incoming dead", which makes `logic.merge` an OR-join without the runner needing
  a join algorithm: any live input is enough to run.
- A root node (no incoming edges) always runs. **This behaviour change is the one to know about:**
  before it, a chain whose first step skipped produced a second step anyway.

**Subworkflows are bounded.** `utility.subworkflow` awaits the nested run — composition is the point,
so its result has to be available to the next node — which would turn a cycle (A calls B, B calls A)
into a hang rather than an error. The depth therefore travels in the run input under
`__subworkflowDepth`, and a node at depth 5 skips with `Subworkflow limit reached (5 deep) — is there
a cycle?`. The limit is a guard, not a design: a workflow that legitimately needs six levels is a
signal that the graph should be one graph.

**Chaining works wherever a node reads text.** Every executing node renders `{{…}}`, so today's
`{{summary.text}}` shape is how the graph does its wiring:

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
(`{{a.text.toUpperCase()}}` is sent verbatim).

**Where it applies.** Every place a node sends or records text: the four model nodes (`prompt`,
`negativePrompt`, `text`, `audioData`), a `skill` node's `input` (rendered as a whole object by
`resolveTemplateDeep`, which leaves numbers and booleans alone so a body field stays a number), an
`utility.http` node's `url`, `headers` and `body`, a `utility.subworkflow` node's `inputMapping`, a
`utility.comment` node's `text`, `output.note`, `output.toast`, `output.file`'s filename (rendered
*before* the name is sanitised), `output.database`'s label, `output.email`'s `to`, `subject` and `body`,
and a `logic.branch`'s `left` / `right`, `logic.transform`'s `template`, an `agent.ref`'s `prompt` and a
`logic.loop`'s `iterable`. Every type that runs renders; the two triggers have nothing to render.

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

## All workflows, creation and top figures

- **New workflow** opens its own modal (`WorkflowCreateDialog`), not the shared drawer. It creates
  an empty graph in the current project, then selects it and lands on the editor.
- The All-workflows view has a persisted **grid/list** toggle (the grid is the default); both
  layouts use the same Run / Open / Export actions.
- Five figures sit above the tabs: workflows, active workflows, runs in the last seven days (with
  a seven-bar mini chart), success rate over finished runs, and average duration of timed runs.
  `workflowKpis` is pure, so the figures and the list cannot disagree.

## The editor

- **All workflows is the first tab and the landing view.** The strip is
  `All workflows · Editor · Categories · History · Triggers · Versions`; the old
  `Runs` tab is now **History** (a persisted `runs` value is mapped to `history` on
  load). A newly created workflow still opens the editor, because that is where its
  graph can be seen.
- **The canvas is ReactFlow's state, not a store slice.** `useWorkflowEditor` owns nodes, edges,
  selection and dirty tracking; `workflowsStore` keeps only the persisted view (the open tab and the
  open workflow), and both are re-validated on load so a stale value falls back instead of rendering
  nothing.
- **One node registry.** `nodeCatalog.ts` owns label, colour and category per type; the palette, the
  canvas and the inspector all read it, so a type cannot exist in one and be missing in another.
- **A branch's arm is authored on the edge.** Selecting an edge whose source is a `logic.branch` gives
  the inspector an `if true` / `if false` control; the label travels with the edge (`workflowToFlow` /
  `flowToWorkflow` carry it) and `isFlowDirty` counts a changed arm as an edit — without that the canvas
  would call itself clean and leave Save disabled, losing the change. Any other edge says it always
  carries, because labels only route branch arms.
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

- **Iterating nodes drawn below a loop.** A loop's body is a named workflow (see above); the graph under
  the loop node still runs once. Closing that gap means an execution loop that re-enters a subgraph —
  a different runner, not another node.
- **`logic.merge`'s `strategy`.** It is recorded, not applied: the join rule (any live input) is what
  merges, and every arm still writes its own key in `output`.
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
