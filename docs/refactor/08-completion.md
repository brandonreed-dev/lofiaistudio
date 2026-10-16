# Refactor Completion Record

Steps 0–14 of `07-refactor-plan.md` are **complete**. This file records what
landed, how each step was verified, and what is deliberately still open — so the
Phase-3 analysis in `04-issues.md` and `05-duplication.md` is not mistaken for a
current to-do list. Those two files are the **pre-refactor** snapshot; where they
describe something as broken, check here first.

## Step status

| Step | Status | Evidence |
|---|---|---|
| 0 — characterization tests + web review | **Done** | `cronParser.test.ts`, `cloudKeys.test.ts`, `db/index.{test,corruption.test,legacyImport.test}.ts`, `workflowRunner.test.ts`, `adapters/sse.test.ts` all exist |
| 1 — `KeyProvider` (AES-256-GCM, versioned) | **Done** | `services/keyProvider.ts`, `services/cloudKeys.ts`; `@napi-rs/keyring ^2` |
| 2 — zod config, `env-paths`, shared utils | **Done** | `config.ts`, `services/paths.ts`, `services/selfOrigin.ts`; `env-paths ^4` |
| 3 — shared type consolidation | **Done** | one `Role` (`types/auth.ts`); `seed.ts`; `Model3DJob` added; `ModelStatusState` gone; `WorkflowVersion` carries a single `versionNumber` |
| 4 — zod validation at the API boundary | **Done** | `packages/shared/src/schemas/*`, used via `createApiRouteHelpers` |
| 5 — SQLite via Drizzle + repositories | **Done** | `db/{schema,migrations,index}.ts`; `drizzle-orm`; `services/repositories/*`; corruption is a hard error, not a silent reset |
| 6 — localhost security | **Done** | `services/transportSecurity.ts`; `127.0.0.1` bind; per-launch token; Host/Origin allowlists; SSRF limits |
| 7 — observability + hardening | **Done** | `pino ^10`, `helmet ^8`, `express-rate-limit ^8`; `passwordHash` off the public `User` |
| 8 — route layer unification | **Done** | every router uses `respond`/`fail`; `routes/api/workflowComfyUI.ts` **deleted** |
| 9 — single model resolution + cloud parity | **Done** | `routes/api/modelResolver.ts`; video/audio route through `runStudioResponse` |
| 10 — adapter deduplication | **Done** | `adapters/sse.ts` shared parser; `SttAdapter`/`TtsAdapter` split |
| 11 — output archiver + full cron | **Done** | `services/outputs.ts`; `scheduler/cronParser.ts` wraps `cron-parser ^5` (5-field only, unsupported expressions throw) |
| 12 — TanStack Query + MSW | **Done** | `@tanstack/react-query ^5`, `msw ^2`, `lib/services/ws.ts`, `stores/shared/comfyWorkflowSlice.ts` |
| 13 — styling migration + dead code | **Done** | ~20 per-panel Tailwind commits; `safeLinkUrl` allowlist in `MarkdownRenderer`; legacy hooks retired |
| 14 — tooling | **Done** | see below |

## Duplication clusters (`05-duplication.md`)

All 17 are closed. Spot-verified: `Role` (one definition), `respond`/`fail` (no
local copies), `lib/services/ws.ts`, `createComfyWorkflowSlice`, `ModelStatus`,
`WorkflowVersion`, `services/outputs.ts`, `adapters/sse.ts`, `selfOrigin.ts`,
`seed.ts` (JAYNE).

## Step 14 detail

Six commits on `refactor/foundation`:

| Commit | What |
|---|---|
| `2f550b4` | ESLint 9 flat config (replacing `.eslintrc.cjs`), Prettier, `lint-staged`, husky pre-commit, **blocking** CI, `.gitattributes` pinning LF |
| `2271056` | `style:` — Prettier across 435 files |
| `05de6bf` | `noImplicitOverride` + `noUncheckedIndexedAccess` (97 sites) |
| `c8b0c90` | `@typescript-eslint/naming-convention` |
| `355c784` | `exactOptionalPropertyTypes` (150 sites) |
| `444ade7` | `npm run test:coverage` made to work at all |

Two helpers in `packages/shared/src/defined.ts` carry the strictness ergonomics:
`defined(key, value)` (spread-to-nothing when undefined) and `Patch<T>` +
`applyPatch` (a merge patch that can *clear* a key — something `Partial<T>` cannot
express under the flag).

## Close-out commits (post-Step-14)

| Commit | What |
|---|---|
| `444ade7` | installed `@vitest/coverage-v8`; coverage thresholds became ratchets at the measured baseline in all three workspaces; `coverage/` gitignored |
| `faaf19d` | all 12 component `fetch('/api/…')` sites routed through `lib/api`; the 2 legitimate exemptions documented |
| `68f9d51` | `CommandPalette` + `QuickDrawer` moved onto the Radix dialog (1/4) |
| `3679e7f` | the five chat modals moved onto the Radix dialog (2/4) |
| `3bb782f` | the three template dialogs + StoragePanel's confirm moved onto Radix (3/4) |
| `fdb4787` | the two inbox modals moved onto Radix (4/4) — migration complete |
| `121175f` | hardcoded `Brandon` replaced with the signed-in user's first name |
| `cd0ee92` | `a1111` / `svd` / `animatediff` removed — runtime ids with no adapter |

## Deliberately still open

Not regressions; scope decisions or deferred work.

**Accessibility — the active track, 6 batches in.** The refactor never touched
it; the roadmap lists it under v0.2.0 Foundation. Landed so far:

| Batch | Commit(s) | What |
|---|---|---|
| 1 | `e40d213` | tooling: `eslint-plugin-jsx-a11y` + `axe-core` behind `src/test/axe.ts`; backlog measured rather than guessed |
| 2 | `163ce13` | baseline `:focus-visible` rule in `index.css` |
| 3 | `6361ec5`, `809cb96`, `2045b32`, `5a3815a`, `90863b2`, `2b11902` | the missing `Input`/`Textarea`/`Select` primitives + `Field` label association, then every control site migrated onto them |
| 4 | `e46cf93` | 25 icon-only controls given accessible names |
| 5 | `76070cc` | skip link, `prefers-reduced-motion`, two scoped rule decisions |

Headline: **raw `outline-none` 282 → 7**, and all 7 are correct uses —
`focus-visible:outline-none` paired with a ring in `button.tsx`/`input.tsx`, the
dialog container in `dialog.tsx` (where suppressing it is right, since Radix
focuses it programmatically), and one assertion string. Raw `<select>` in
application code is zero. The lint ceiling ratcheted 221 → 199.

The primitives were the real find: the identical control `className` string
appeared **206 times across 39 files** because `ui/` had no `Input` to reach for,
and every copy carried a bare `outline-none` with no replacement. `Button`
already did it correctly, so the fix was to give inputs what buttons had.

Findings worth keeping, because they cost time to establish:

- **The two tools do not overlap.** `jsx-a11y` reports *nothing* for
  `<button><Icon /></button>`; axe's `button-name` is what catches it. Conversely
  axe does not flag a clickable `div`, which is `jsx-a11y` only. Both are needed.
- **`jsx-a11y` is blind to `Field`.** Probing four label shapes shows
  `label-has-associated-control` reports nothing for
  `<label>{label}</label>{children}` — the shape this codebase uses most — while
  it *does* flag a label beside a literal `<input>`. Only axe sees it.
- **axe must run against `document.body` for portalled content.** Scoped to
  `render(<Dialog />).container` it reports *clean*, because Radix portals
  elsewhere. A silently-passing assertion is worse than none; documented in
  `test/axe.ts`.
- **jsdom applies no CSS**, so `hidden`/`sr-only` classes hide nothing and axe
  reports elements a browser would skip. Also documented in `test/axe.ts`.
- **The `--max-warnings` ratchet earned its keep immediately**: migrating
  controls to `<Input>` pushed `label-has-associated-control` 52 → 73, because
  the rule is syntactic and cannot see a custom component. Caught by the ceiling,
  fixed with the rule's own `controlComponents` option.

The **`no-static-element-interactions` / `click-events-have-key-events` cluster**
is closed: warnings 84 → 0, ceiling 199 → 116, across `4ffebad`, `6b1c96d`,
`1a33da6` and `2e4726a`. It was two shapes, not 42 problems:

- A row whose only action is "activate me" becomes a real `<button type="button">`,
  so the browser supplies Enter/Space, focusability and the role. The two classes
  that always have to be added are `w-full` and `text-left` — buttons shrink to
  fit and centre their text.
- A row that also carries controls (Play/Star/Copy, delete, download) cannot be a
  button, because a button may not contain one. Those keep the `<div>` and the
  *primary* action wraps the content while the secondary controls sit beside it.
  Every `stopPropagation` guard in those rows then became dead code.

About half the flagged elements turned out to have inner controls, so an early
"36 of 42 are simple" scan was wrong — it looked only 12 lines ahead, and the
templates rows put their delete button ~15 lines down. Three tests were pinning
an inline `style.cursor = 'not-allowed'` that `disabled` replaced; they now assert
`.disabled`, which is what they meant.

The last three were the image/video/model3d `ResultsGallery` tiles, deferred twice
and then needing three different answers rather than one (`2e4726a`):

- **image and video** overlays are always visible, so the media simply becomes a
  button and the overlay wrapper goes `pointer-events-none` with
  `pointer-events-auto` on its controls. Strictly better than before: the corner no
  longer swallows clicks meant for the tile, which the old bubbled-click
  arrangement had been quietly relying on.
- **model3d** needed the opposite conclusion. Its media is an interactive
  `<model-viewer>` with `camera-controls`, so wrapping it in a button would swallow
  the orbit drag — and the tile cannot be `role="button"` either, because it
  contains real buttons, which is an axe `nested-interactive` violation. So the tile
  is no longer clickable at all: "open in single view" is the ZoomIn control that
  already existed in the overlay. A deliberate behaviour change, recorded as such.
  Its overlay also had to move for the click target to leave the media — the overlay
  covers the whole tile at `opacity-0`, and opacity does not remove hit-testing, so
  the camera controls were already unreachable in grid view. Hover now lives on the
  container as `hoveredModelId` and the overlay is pointer-transparent, which fixes
  the viewer as well as the warning.

`ui/popover.tsx` was the one case needing a decision rather than a conversion. Its
rows are mention/command options in a combobox, so they became `role="option"` +
`aria-selected` + `tabIndex={-1}` inside a `role="listbox"`, with ChatInput's
textarea owning them through `aria-activedescendant`/`aria-controls`. That is
exactly why they are *not* buttons: an option must not be a tab stop, and the
textarea already handles ArrowUp/ArrowDown/Enter. It also cost the track's third
scoped rule decision — `click-events-have-key-events` cannot express "the owner
handles the keys", so that single warning is suppressed inline with the reason.

### Extending the runtime half

Axe assertions covered six suites when the tooling landed and 29 by the end of
this stretch (`4a53d34`, `4c51ee5`, `32aba00`). Every suite that renders a
component now has one, except `feedback.test.tsx`, which tests pure functions.

That work found **twelve more real violations** — nine `critical`, two `minor`,
one `serious` — none of which the linter had ever reported:

- **Markdown lists.** `MarkdownRenderer` emitted bare `<li>` elements with no
  `<ul>`/`<ol>`, so every list in a chat reply was invalid HTML *and* invisible as
  a list to a screen reader. `wrapList` now groups runs into real lists.
- **`LimitSlider`** (four call sites) and `TextParamsPanel`'s sliders were raw
  `<input type="range">` inside a `Field`. `Field` passes its id down by context,
  and a raw input cannot read it — so the labels were orphaned. Both now use
  `useId` + `htmlFor`.
- **`EmailAccountModal`** had unlabelled Port and TLS-toggle inputs, three unnamed
  selects, two icon-only password-reveal buttons, and two `<label>`s that wrapped a
  checkbox while the caption sat in a sibling `span`. `OAuthSignInSection`'s tenant
  select came along with it.
- **`CodePanel`** and **`ModelsPanel`** had unnamed icon-only buttons and filter
  selects.
- **`QuickDrawer`** had two: Radix's `Dialog.Content asChild` on an `<aside>`
  (which does not allow `role="dialog"`) and a `<strong>` title (which does not
  allow the `role="heading"` Radix applies).

The generalisable lesson is that the two halves of the tooling find *different*
things, and this stretch made that concrete rather than theoretical. Every one of
the twelve was invisible to `jsx-a11y` — including the eight placeholder-only
inputs, which axe itself tolerates and which only got fixed because the same shape
was being corrected a few lines away.

**Two of the finds were the assertion measuring the test rather than the
component**, which is worth remembering when adding one:

- Layout's store mock stubbed `VIEW_LABELS: {}`, so every nav link genuinely had no
  accessible name — in the test only. The mock now uses the real map.
- `CodePanel` stubs `CodeEditor` with a bare `<textarea>`, so the unnamed form
  element belonged to the stub.

That is the same trap `test/axe.ts` documents for `color-contrast` and `region`: an
assertion is only as good as what it renders. Both were fixed by making the mock
faithful, not by weakening the assertion.

**All 13 hand-rolled modals are on Radix** — the largest single a11y win in the
close-out, in four commits (`68f9d51`, `3679e7f`, `3bb782f`, `fdb4787`). No
component outside `components/ui/` renders a `fixed inset-0` modal any more, so
every dialog has `role="dialog"`, `aria-modal`, Escape handling and a focus trap.
One concrete bug fixed on the way: `ConversationSearch`'s footer had always said
"Press Esc to close" while nothing handled Escape.

**Coverage — the net is now the whole app.** The chat-surface ratchet reached
**88.61 / 83.69 / 85.52 / 90.38**, past the original 70/60/70/70 target on every
metric, up from the 38.7 / 31.4 / 30.8 / 40.6 baseline. Every file that was at 0%
(`GroupChatPanel`, `TextParamsPanel`, `TextPanel`, `TextHistoryTab`, `VoiceOutput`,
the group-chat dialogs) is now ~100%, in six commits (`d2e561f`, `9195470`,
`b9270a8`, `dead8bf`, `d414865`, `5f162bd`) — 15 new test files, 305 new tests.

That number was a chat-surface figure, not an app-wide one: the net covered 28 of
259 source files and 47 test files sat outside it. `c3f8e05` widened `include` to
all of `src/`, so the honest app-wide figure is **34.62 / 30.47 / 30.76 / 35.43**.

Widening it did not cost the tight ratchet. Vitest applies the most specific
threshold glob *and* still checks the global numbers across the whole app, so both
are enforced: the two chat directories keep per-directory floors (93/90/89/94 and
93/84/92/93), the four stores/services keep their own, and everything else sits on
the baseline.

`4c224e7` then took `chatStore.ts` — the file that had been the pin's headline at
53/46/43/59 — to **100/100/100/100**, and the app-wide figure to
**35.31 / 30.80 / 31.77 / 36.02** across 805 tests. Nothing in it was hard; it had
simply never been done. Every setter and composer field, the template round-trip, the
tool-call updates, session creation, and the `if (!messages) return state` guard on all
seven session-scoped actions.

The template tests are the ones worth having: `saveTemplate` snapshots the *whole*
composer — parameters, system prompt, both speech models, the summary format, the
memory config, and the provider/model selection — so `applyTemplate` has to restore all
of it. A template that restores the parameters but leaves the model picker on whatever
was selected before is not doing its job.

**A real find while writing them: the default jsdom `localStorage` in the web
workspace is a stub with no methods at all** — not `getItem`, not `setItem`, not
`clear`. Every `readJsonStorage`/`writeJsonStorage` call in every test silently takes
its catch branch. So any assertion about persisted state was passing vacuously, and the
first attempt here failed on `localStorage.clear is not a function` rather than on
anything to do with the store. The workspace already had `shared/testStorage.ts` for
exactly this; the tests now install it and check real stored JSON. This is the same
family as the other mock-fidelity finds — the test double was permissive enough to hide
what it was standing in for.

`696636f` then did `groupChatStore.ts`, the other store, and found a **bug**: the Judge
deselect control did nothing. `RoomSettingsDialog` toggles the selected judge off by
passing `null`, and the store ignored it.

The cause is two helpers that are each correct on their own. `withRoomPatch` takes a
`Patch<GroupChatRoom>` and routes it through `applyPatch`, which deletes any key
explicitly set to `undefined` — that is the documented way to clear a key, and the whole
reason `Patch<T>` exists rather than `Partial<T>`. But the call site built the patch
with `...defined('judgeAgentId', judgeAgentId ?? undefined)`, and `defined` returns `{}`
for an undefined value, keeping the key out entirely. `applyPatch` never saw it, so it
never deleted it. Same shape as the `delete job.error` bug above: an attempt to clear a
key defeated by the merge that receives it.

`setRoomMode` had the same defect on its "existing judge is no longer on the roster"
path. That one was masked — `resolveRoomConfig` normalizes a judge who has left the
roster to `null`, so the room behaved correctly — but the stale id stayed in storage,
and re-adding the agent later would have silently made it the judge again.

Why it survived: the panel's own test asserts `setRoomJudge` was *called* with `null`,
which it was. The store's test did not exist. The seam between the two is exactly where
it hid. Both stores are now at 100/100/100/100 and the app-wide figure is
**35.71 / 31.20 / 32.10 / 36.29** across 823 tests.

`exclude` is now explicit, which mattered: `src/test/**` had been counted, and
`axe.ts`, `msw.ts`, `setup.ts` and `utils.ts` are test infrastructure rather than
application code.

**`shared` — the weakest net, now the strongest.** It was at 38.3 / 26.9 / 46.4 /
40.2 with four files carrying no tests at all, which made it both the weakest net in
the repo and the one everything else depends on. `7ef8122` covered them: 39 → 92
tests, **38.26 → 79.84 / 60.68 / 73.91 / 82.62**.

The bulk of that is `converters.ts` — 380 lines of ComfyUI and n8n import logic at
0%, reached only from the workflow editor. The rest is `skillHttp.ts` (0 → 92),
`defined.ts` (14 → 100) and `seed.ts` (0 → 100).

Two things came out of it beyond the numbers. `N8nWorkflow.connections` was typed
one array level too shallow, so the annotation would have rejected a real n8n
export even though the loop read it correctly — a type that had never been
exercised by an actual fixture. And `skillHttp.ts` line 38 is an *unreachable*
guard: `encodeURIComponent` escapes braces, and anything genuinely unresolved is
already reported by the guard above it. It is left in place and documented in the
test, because removing it would be a behaviour change resting on an argument rather
than on a failing case.

`seed.ts` is covered by change-detectors rather than behaviour tests, and the test
file says so. The constants are a shared contract — the server seeds an agent with
`JAYNE_AGENT_ID` and the web drawer offers the same defaults — so a rename orphans
already-seeded data instead of failing to compile. That is the exact bug the module
was created to fix.

**`server` — the weakest net, and the part of it that was barest.** At 60.5 / 50.7 /
61.8 / 62.2 it took over from `shared` as the weakest net in the repo. Two commits
have taken it to **63.87 / 54.31 / 65.13 / 65.57**, 618 → 712 tests.

`4573a30` covered `src/agentTools/**`, which was the barest part of it at 4.8%.
`utils.ts` (40 → 100) and `skillTools.ts` (5 → 100) are the helpers and the
tool-shape mapping; `managementTools.ts` (0 → 81) is the natural-language front door
for skill management, which matters because the model cannot call Ollama function
tools for those — the user's message is pattern-matched there before the model ever
sees it, so the patterns and their negative cases are load-bearing. Its tests found
that `handleUserMgmtIntent` stripped the "create skill" prefix with
`String.replace`, which leaves the original text in place when the pattern does not
match — so "create skill" with no name created a skill literally called *"create
skill"*. An `exec` + `slice` now.

`ed28c17` covered `services/modelDownloadManager.ts`, the largest single gap in the
server: 767 lines at 23%, 232 of them uncovered. It is 49.4 now. The file already
had tests for the HuggingFace catalog half; what was missing was the job state
machine (queueing, dedup, the three target runtimes, pause/resume/cancel and their
refusal cases, restart recovery) and the on-disk helpers. The manager's existing
`fetchImpl` seam means none of it touches the network.

`6a70f55` then took `adapters/comfyui.ts` from 2.23% to 65.1 — 1283 lines, the
largest gap left. It talks to a local ComfyUI over the global `fetch`, so a stubbed
fetch drives all of it. The interesting half is `getModels`: which checkpoints count
as image models, the Wan-family filter that decides what is a video model, the 3D
keyword list, and the Hunyuan3D checkpoints that only appear under
`ImageOnlyCheckpointLoader`. The rest is the three generation flows end to end and
their failure paths.

`2eaa2ff` finished it at 94.89 / 86.11 / 100 / 95.08, covering the three surfaces
that first pass had left: the Wan image-to-video split, the whole 3D path, and the
saved-workflow branch in all three builders.

Image-to-video is one node's worth of difference from text-to-video, and that is
exactly what the tests pin: `Wan22ImageToVideoLatent.start_image` pointing at a new
`LoadImage` under id `2`. The id matters — it is unused by the text-to-video template,
so the reference can be added without renumbering — and one test asserts the
sampler/decoder wiring did not move as a result.

The saved-workflow path mocks the workflow library singleton for `readWorkflow` only.
`applyWorkflowOverrides` stays real, because the assertion worth making is that the
real injector fills the user's exported placeholders in — a stubbed injector would
have proved nothing.

Two more test-fidelity finds here, both mine:

- The 3D history stub reported its mesh under a `models` key. ComfyUI uses
  `meshes`/`glbs`/`3d`; `models` is the *classifier's* output name, not the wire name.
  Every 3D run therefore polled 900 times and reported a timeout. The failure mode is
  worth remembering: a wrong key here looks like a hung ComfyUI, not a bad test.
- Asserting a model's status via `getModels()` is meaningless, because that call
  re-fetches and rebuilds the list, resetting every status to `unloaded`.

`05a386a` then took `adapters/ollama.ts` — 374 lines with no test file at all, the
largest untouched file left in the server — to **100/100/100/100** in 28 tests. The
server is 73.56 / 63.79 / 74.78 / 75.53 across 878 tests.

Ollama streams newline-delimited JSON over the global `fetch`, so the same stubbed
fetch and real `ReadableStream` body drive every path with no Ollama running. The wire
format is worth pinning because it is not obvious from the call sites: chat streams
`{"message":{"content":…}}` and completion streams `{"response":…}`, which is why
`consumeJsonLines` takes a picker rather than reading one fixed field. A JSON object can
also straddle a chunk boundary — the shared line reader keeps the partial line, and the
per-adapter loops it replaced used to drop such an object silently. Options go out under
Ollama's snake_case names, and keys the caller did not set are omitted rather than sent
as `undefined`, so Ollama applies its own defaults. `chatCompleteRound` omits `tools`
when the list is empty (Ollama rejects `tools: []`) and rebuilds each message so a
tool-call turn's `tool_calls` and a tool result's `tool_name` survive the round trip.

The same test-fidelity trap as ComfyUI showed up here, which is why it is worth naming:
asserting `disconnect` cleared the models via `getModels()` proves nothing, because that
call re-fetches and rebuilds the list. It reads the cache directly.

`37ad35a` then covered `costEstimates.ts` (3.1 → 100), 61 uncovered lines whose only
caller is the workflow runner's `model.*` node handling. The numbers are user-visible —
they surface as a cost estimate on a run — so the branches worth pinning are the ones
that decide *which* rate applies: the HD boundary is `>= 1024` on **either** dimension,
`dall-e-2` has no `perImageHD` and must stay on the standard rate at 2048px rather than
fall through to `undefined` and produce `NaN`, and an unpriced provider returns 0. The
tests derive their expected values from `CLOUD_PRICING` rather than hard-coding dollar
figures, so a price update does not fail them but a broken formula does.

**Two files are deliberately left at 0%, and that is the honest position:**

- `src/index.ts` is the process entrypoint. It binds a port and starts schedulers on
  import; the only ways to "test" it are to boot a real server or to mock five modules
  and assert the mocks were called. Neither measures the file.
- `src/services/email/index.ts` is a pure re-export barrel. Its 0% is *downstream* of
  the entrypoint's — nothing loads it in a test, so its re-exports never run.

Both stay in the denominator. Excluding them would lift the headline figure without
adding a single test, which is exactly what the widened `include` was meant to stop.

`68e68a3` started on `src/routes/`, which is the largest remaining block — fourteen
files between 9% and 31%. `activity.ts` went 9.3 → 100 in 13 tests, taking the server to
74.51 / 64.84 / 75.95 / 76.26 across 910 tests. It is a single handler, but a dense one:
nine optional filters, a limit clamp and a sort, all applied to the whole collection in
memory. A wrong filter there does not fail loudly — it silently returns the wrong rows
to the Activity panel — so the tests pin the semantics that are easy to get subtly
wrong: the range bounds are inclusive at *both* ends, filters combine as AND rather than
OR, `type` is a comma-separated list with each entry trimmed, and `q` searches title,
message, type *and* entityType case-insensitively.

One behaviour worth calling out because it reads like a bug and is not: the clamp is
`Math.min(Math.max(Number(limit) || 200, 1), 1000)`, so `limit=0` returns the *default*
rather than an empty list, because `Number('0')` is falsy and takes the fallback.
`limit=-5` clamps up to one. Both are pinned, since either would be easy to "fix" into a
regression.

`src/agentChatTools.ts` — the last file in the agent-tool layer still at 0% — turned out
to be a 13-line pure re-export barrel. It *is* used, by `groupChatOrchestrator` and
`websocket/chatHandler`, but both `vi.mock` it, so the barrel itself never loads. A test
asserting its exports would only check what `tsc` already verifies on every build, so it
joins the email barrel: left at 0% and documented, rather than excluded to lift a
number.

`6c13d7d` took `dashboard.ts` 20.8 → 100. It is the Dashboard's single read, and every
field is an aggregate over a different collection, so a mistake shows up as a wrong tile
rather than an error. The rules worth pinning are the judgement calls the code makes
once: `active` counts `active` *and* `busy`; `running` counts `running` *and* `pending`,
because a queued run has not finished either; `runs24h` is a real rolling window rather
than a calendar day; `nextRunAt` is the earliest among **enabled** tasks only, and is
omitted rather than nulled when there is nothing to report; and `runtimes.models` *sums*
models across runtimes rather than counting runtimes that have any — a one-character
difference with a very different tile. The fixture includes a disabled task with the
earliest next-run time of all, so a filter regression fails rather than passing quietly.

That 24-hour test uses timestamps relative to `Date.now()` rather than fixed dates: a
hard-coded date would silently drift out of the window as the fixture aged.

`be45fed` then did `projects.ts` (26 → 100), and the more valuable half of that was not
`projects.ts` at all — it was `context.ts`. `projects` is the first router to exercise
`createCrudRoutes`, the shared CRUD implementation behind **eight** collections, so the
tests pin behaviour every one of them inherits: the generated-id fallback (generating a
new id when the caller supplied one would silently duplicate a record instead of
updating it), the route-stamped timestamps, `name` being required on create only for the
collections in `NAMED_ON_CREATE`, 404s on update and delete, and the activity
side-effect on all three verbs. `context.ts` is now pinned on its own at 94.5 / 82.4 /
100 / 100, because a regression there is a regression in all eight.

One thing worth knowing for the rest of the route files: a test app must mount
`express.json()` ahead of the router. The first run here failed every create with
"expected object, received undefined" — the routes read `req.body`, and without the
parser it is `undefined`, which zod reports as a body-shape error rather than as a
missing-middleware one.

`b0a9829` took `tasks.ts` 20.8 → 100. It has two things beyond plain CRUD, and both are
why it is worth testing. The first is a validator that refuses to store a cron the
scheduler cannot read — it exists because a stored-but-unreadable expression leaves a
task that can never fire, so the write is rejected at the door rather than accepted and
left to rot. The tests pin that a bad expression is refused with the *parser's* message
rather than a generic one, that an empty string is refused separately from a malformed
one, that a task with no cron at all is allowed (manual-only tasks have no schedule),
and that on update the validator falls back to the *existing* cron when the body does not
carry one — so renaming a task does not silently drop validation.

The second is the run route's failure ladder, pinned in order because each rung is a
different user-facing explanation: 404 unknown task, 400 task with no workflow, 404
workflow deleted out from under the task. Success records `lastRunAt`/`lastStatus`,
preferring `completedAt` over `startedAt`; a run still in flight has no `completedAt`,
which is its own test; a failing run records nothing.

`3eca315` took `cloudProviders.ts` 14.5 → 100, the largest route gap left. Two things
there matter more than the CRUD. **The API key must never come back out** — `PUT`
encrypts before storing and both read endpoints mask, and the tests assert the *whole
JSON body* does not contain the raw key rather than just checking the `apiKey` field,
since a leak through some other spread would otherwise pass. It is worth being precise
about what the mask is: the stored value is ciphertext, so the `xxxxxxxx...yyyy` shown is
a slice of that, not of the plaintext. It is not a leak, but it is also not a hint; the
property that matters is that the key never round-trips, and `decrypt(stored) === raw`
proves it is still usable. And **a key change has to be usable without a restart** — one
test asserts the effect rather than the call: after a save,
`getCloudAdapterRegistry().get(id)` resolves.

`6692706` did `organizations.ts` (16 → 100), where the interesting half is again not the
CRUD but the member routes. They key off a *composite* (orgId + userId) rather than a row
id, so delete and update both have to tell "not a member" apart from "nothing changed",
and neither may touch the same user's membership in another organization — pinned with
two orgs in the fixture, since a single-org store would let a missing filter pass.

That commit also records a behaviour rather than changing it: in `POST /:orgId/members`,
`...req.body` is spread *after* `orgId: req.params.orgId`, so a caller sending an `orgId`
in the body gets that org rather than the one it addressed. Nothing in the app sends one
and the route is already gated behind owner/admin auth, so the impact is nil — but a path
parameter reading as authoritative while the body silently wins should be a decision
rather than an accident. The test pins the current behaviour so the next person sees it.

This file's branch threshold is 76 where the other routes sit at 88-100, and the reason
is worth stating: the router has eight structurally identical `catch` blocks, one per
handler. Each gets its own case, because each is a distinct line, but the
`instanceof Error` false-branch is proven once rather than eight times. That is a floor
chosen deliberately, not a gap nobody looked at.

`d55cc58`, `2e427b6` and `7763afc` finished the next three: `webhooks.ts` (30 → 100),
`skills.ts` (31 → 100) and `workflows.ts` (23 → 100). The server is 78.00 / 67.26 / 81.06
/ 79.40 across 1050 tests.

Almost all of `webhooks.ts`'s uncovered lines were in `POST /webhooks/trigger/:token` —
the only endpoint in the app meant to be called by another tool, and the only one that
fires a workflow without waiting for it. Its semantics are the tests: a *disabled*
webhook 404s, because disabling has to stop it firing rather than just hide it from the
list; the request body becomes the workflow input verbatim; and **a failing run still
answers `accepted: true`**, because the endpoint acknowledges and gets out of the way.
That asymmetry is the design, so it is a test rather than an oversight. The rate limiter
is mounted but skipped under test — the runner sets `LOFIAISTUDIO_DISABLE_RATE_LIMIT=1`
so a suite's hundreds of requests do not trip their own limiter — and its 429 behaviour
is covered in `services/rateLimit.test.ts`, which mounts the middleware directly.

`skills.ts` was all guard ladder: a disabled skill 404s; a non-HTTP skill and an HTTP
skill with a missing endpoint are refused *separately*, because the caller's mistake is
different; and the endpoint check is `.trim()`, so a whitespace-only endpoint is as
missing as an empty one — a case worth pinning, since `if (skill.endpoint)` would accept
it.

`workflows.ts` has the version logic, which is the part worth reading closely: version
numbers are derived **per workflow** from the highest existing one rather than from a
global counter, and the test saves two versions of one workflow and one of another so a
global counter would fail it. Restore matches on both ids, so a version cannot be pulled
across workflows, and a version can outlive its workflow — a second 404 from the update
rather than the lookup.

One process note worth recording, because the ratchet did its job: `7763afc` failed
`npm run lint` with 99 warnings against a ceiling of 98. The extra one was a stray unused
`WorkflowRun` import in the new test file. A lint budget that only ever gets raised
quietly is not a budget; this one caught a change that had nothing to do with lint.

`581fc31` and `d053f65` then did `comfyWorkflowRoutes.ts` (17 → 100) and `model3d.ts`
(26 → 100), taking the server to 78.74 / 67.91 / 81.50 / 80.13 across 1072 tests.

`comfyWorkflowRoutes.ts` was the worst file in `routes/` and the cheapest to finish: the
handlers had been copy-pasted into the image, video and 3D routers before being extracted
here, so one test file covers all three modalities. Two details are worth knowing.
`comfyWorkflowImportRequestSchema` declares `workflow: z.unknown()`, and `z.unknown()`
accepts `null` — so a *present but falsy* workflow passes the schema and it is the route's
own `if (!workflow)` that rejects it; the test sends `null` rather than omitting the key,
because omitting it would fail validation instead and never reach the guard. And the id
is `<source>/<relative path>`, so it arrives URL-encoded and is decoded before reaching
the library.

`model3d.ts` follows `video.test.ts`'s approach of using the **real** shared converters
rather than stubs — they are pure, and it keeps the test honest about the shape the panel
actually sends. Two behaviours there read as bugs until you follow them back. The runtime
in the activity event is `local`, not the adapter's type, because `runStudioResponse`
takes `runtime` from the *request* and this route does not pass one in, so the
`?? 'local'` fallback always fires. And the text-to-3D message pluralises while the
image-to-3D one does not: the text route counts files, the image route names its source.
Both are pinned, since a shared helper would silently change one of them.

One fixture lesson, the same shape as the webhooks one: the activity repository
accumulates across tests, so `find` returned an *earlier* test's event whenever two tests
recorded the same title — my pluralisation test read "1 3D model" from the test above it.
There is now a `latestEvent(title)` helper that takes the most recent match.

`b9cbcc4` and `387fa54` then did `image.ts` (63 → 100, with no test file at all) and
`models.ts` (34 → 100), taking the server to 79.60 / 68.86 / 82.30 / 81.08 across 1121
tests. `image.ts` mirrors `model3d.ts` except in one way worth testing: it forwards the
request's `runtime` into the converter, so the `studioResponse.runtime ?? 'local'`
fallback has *both* branches reachable there, while `model3d.ts` never passes one and its
fallback always fires. That asymmetry between two files that otherwise read identically is
exactly what a shared helper would quietly erase.

`models.ts` is mostly delegation to the download manager, which is already at 100%, so
the manager is stubbed and what is covered is the route layer. **The most valuable test
there is not about behaviour at all.** The file carries a load-bearing comment: the
`/:modality` route is registered *after* the literal `/catalog`, `/repo-files`,
`/downloads` and `/local` paths, because Express matches in order and a parameterised
route registered first would shadow every one of them. That is a property no type-checker
can see and no unit test of a handler can catch — it only breaks at the wiring level. So
one test hits each literal path and asserts it reached its own manager method rather than
falling through.

That is the third accumulating-fixture incident this session, after the webhooks one and
the 3D one. It is worth stating as a convention, because the failure mode is silent: in
this codebase's route tests, repositories and mock objects both persist across tests, so
**a lookup by key returns the first match ever recorded, and a call count is a running
total.** Assertions that read "the most recent match" and a `beforeEach` that resets every
stub are the two fixes.

`0d63bca` and `aa65a5e` then did `storage.ts` (27 → 100) and `workflowRunner.ts` (60 → 99),
taking the server to 81.94 / 72.39 / 83.33 / 83.62 across 1183 tests.

`storage.ts` was a lesson in import order. `SOURCE_DIRS` is computed at module load from
`LOFIAISTUDIO_CONFIG_DIR`, so pointing that at a temp dir makes the `lofiaistudio` source a
real directory the suite owns — **but only if the import is dynamic.** My first version
kept a static `import { getMimeCategory } from './storage.js'`, which evaluated the module
before `beforeAll` set the variable, so the suite was browsing the dev machine's real
outputs directory. The route tests also pin all three path-traversal guards separately
(`list`, `upload`, `mkdir`), because a guard that works in one handler and not another is
the failure mode.

`workflowRunner.ts` is the largest module in `routes/` and the biggest single gap left. It
now covers every node type past `model.text`, the four cloud-provider paths, the skill
node's three execution types, `output.file` in json and csv, and the per-node cost loop.
Three behaviours there read as bugs until you follow them: `resolveTtsModel` is the one
resolver that *also* filters on `model.type` (so a fixture without it silently takes the
"no speech runtime" branch); a cyclic graph still runs every node, because
`topologicalSort`'s final pass appends whatever the queue never reached; and a
`dataSelector` pointing past the end of a path fails the run, because
`JSON.stringify(undefined)` is `undefined` and `writeFileSync` rejects it.

Two statements there stay uncovered and both are *unreachable* rather than missed — a node
lookup whose id came from the same node set, and a falsy-selector guard behind a call site
that already tests truthiness. The file's threshold is 99 statements with a comment saying
so, rather than a contrived test that pretends to reach them.

`33ea680` and `54e30a9` then did `audio.ts` (50 → 95) and `inbox.ts` (61 → 100), taking the
server to 84.45 / 74.32 / 85.30 / 85.93 across 1297 tests. `inbox.ts` is 657 lines and
**31 routes with no test file at all** — the largest untested module left. Everything that
touches a real mailbox is stubbed; what is covered is the route layer, which is where the
rules are.

Two of those rules are worth reading. **An `oauth2` account for a provider with no OAuth
path is downgraded and its orphaned tokens dropped** — only Outlook has an OAuth path, so
the modal used to offer "Sign in with Microsoft" on Gmail and write tokens nothing could
renew. The fields are *deleted* rather than blanked, because `undefined` would leave the
keys present and `exactOptionalPropertyTypes` treats that as a different thing. And
**`starred` is a flag, not a folder**: most servers have no Starred mailbox, so asking for
that folder means "flagged mail wherever it lives" rather than for one that would always be
empty. The counterpart is that the mailbox push is best-effort — a server refusing the
change must not cost the user their click, so the local update is kept and the outcome
travels back with the message as `mailbox: { applied, warning }`.

Writing `inbox.ts`'s tests turned up a distinction worth naming, because it applies to
every route module here. Each of the 31 handlers wraps its body in the same try/catch, so
the catch is its own line and the only way to reach it is to make the dependency fail — 25
near-identical tests, so they are a table. **That table exposed that six of the routes call
their dependency *synchronously*, and `mockRejectedValue` hands a sync caller a rejected
promise, which is truthy.** Those six answered 200 with an unhandled rejection until the
stub was changed to throw. A test that stubs a rejection against a sync call is not testing
the catch at all.

`cc4b6a5` and `59de0ce` then did `chat.ts` (72 → 99) and `authMiddleware.ts` (77 → 100),
taking the server to 85.15 / 75.05 / 85.96 / 86.64 across 1350 tests.

`chat.ts` had no unit test file at all — the 72% it showed came entirely from
`integration/chat.integration.test.ts`, which drives the message paths. What that left
uncovered was the session CRUD, the search endpoint, the summarize guards and the whole
folder router. Three of those guards are rules rather than plumbing: `PUT /sessions/:id`
filters to an allow-list, so a rename cannot rewrite `messageCount` or re-parent a branch;
a message can be added to a session that does not exist, because an out-of-order write is
kept rather than dropped; and the message count never underflows below zero.

`authMiddleware.ts`'s uncovered lines were all the refusal paths, which are the whole
reason the file exists. Two are worth keeping: the bearer scheme is compared
case-insensitively (clients do send `bearer`), and a disabled account is refused even
though its token is still valid — revoking access has to work without hunting down every
live session, which is why the lookup filters on `status === 'active'` rather than trusting
the session alone.

One observation about the lint budget: it caught a stray unused symbol in each of the last
three test files written, taking the count to exactly 98 each time. That is a reasonable
argument for keeping it where it is rather than raising it.

`e644c6c`, `05c4087` and `b6a506f` finished `src/agentTools/**`, which is now 98.75%
overall: `projectTools.ts` 0 → 99, `workflowTools.ts` 4.7 → 100,
`managementTools.ts` 81 → 100, and `runner.ts` — the tool-call loop and the last
file at 0.8% — 95.96. The server is 69.91 / 60.55 / 71.34 / 71.69 and the suite is
822 tests.

`managementTools.ts` is a good example of a file that *looks* covered. Its
natural-language half (`handleUserMgmtIntent`) was tested; the half the model
actually calls — the handlers `buildManagementTools` registers — was not, and that
is where the writes happen. The updatable-key filter there is worth knowing about:
`runs7d` is silently dropped rather than written, because that tool edits
definitions rather than usage counters.

`runner.ts`'s tests found one more real bug. Its end-of-loop fallback read
`.pop()?.content ?? 'I exceeded the maximum number of tool call rounds…'`, but every
tool round pushes an assistant message whose content is `''` when the model only
called tools. So `lastText` was never nullish, the explanation written for that case
could not fire, and a model that looped for all eight rounds without producing text
left the user with an empty reply. It is `||` now.

`fa871e6` came back for the transfer loops the job-state-machine pass had left
behind — `runHttpDownload`, `runOllamaPull` and the partial-file cleanup.
`modelDownloadManager.ts` is 82.12 now and the server 71.38 / 61.61 / 72.36 / 73.25
across 836 tests.

The HTTP loop is driven through the same `fetchImpl` seam, with a real
`ReadableStream` body and a temp `configDir`, so the file genuinely lands on disk and
the tests can read it back. The branch worth having is the one that stops a resumed
download from splicing two different revisions together: if the request carried a
`Range` header and the reply is a `200`, the server ignored the range and the partial
file has to be discarded rather than appended to. Cancelling, likewise, has to delete
the partial file.

Both of my first attempts at these failed on *test* fidelity rather than on the
product, which is the same family as the mock-fidelity finds above:

- The cancellation test used a fetch that never settles and ignores its signal, so
  aborting left the job in `downloading` forever and the cancellation path never ran.
  The real fetch rejects on abort, so the fake has to as well.
- The CLI tests emitted `close` and asserted immediately, but the loop's promise
  resolves *inside* the event handler, so the status only changes a microtask later.

And one near-miss worth recording: my first resume test captured the `Range` header
and then asserted it was `undefined` — a placeholder that would have passed while
checking nothing. It asserts the real value now.

**One behaviour recorded rather than fixed:** a `/history` entry that exists but
classifies to no usable asset does *not* fail fast. `waitForCompletion` keeps
polling to `maxAttempts` — 600 for images, 900 for video — and only then throws
"ComfyUI job timed out", so a completed-but-empty run reports a timeout ten minutes
later. It is pinned with fake timers and a comment rather than changed, because I
could not tell from the code whether ComfyUI can legitimately report a partial
history entry, and that is not a decision to make from an inference.

**The tests found a real bug.** `resumeDownload` cleared the previous failure with
`delete job.error`, on the stated assumption that "the spread in `updateJob` clears
it". It does not: `dbOperations.updateInCollection` *merges*
(`{ ...existing, ...updates, id }`), so a key missing from the patch comes straight
back from the stored row. A resumed job kept showing the old error as though the
retry had already failed. The fix is an explicit `error: undefined` in the patch —
which works because the row is written as JSON and `JSON.stringify` drops undefined
— and that in turn needs `updateJob` to take `Patch<ModelDownloadJob>` rather than
`Partial`, since `Partial` cannot express "explicitly undefined" under
`exactOptionalPropertyTypes`. That is exactly what the shared `Patch` type exists
for.

Worth noting how it was caught: my first stub returned the stored rows by
reference, which made `delete` look like it worked. Making the stub return copies
and merge like the real collection is what turned it into a failure.

`4573a30` also pinned a safety gate that is easy to miss — the delete handler refuses
unless `confirm` is true, so the model has to ask the user first. My first draft of
that test asserted the delete happened immediately, which is how it surfaced.

The three covered files are pinned as glob thresholds, because the rest of the
directory is still bare — `projectTools.ts` at 0%, `runner.ts` at 0.8%,
`workflowTools.ts` at 4.7%. The larger untouched files elsewhere are
`services/modelDownloadManager.ts` (232 uncovered lines) and `adapters/comfyui.ts`
(219).

**Small duplications left in place** — each has a behaviour question, not just a
move:

- `formatBytes`: `ModelsPanel.tsx` returns `'—'` for 0/undefined and uses `'kB'`,
  while `ui/feedback.tsx` returns `'0 B'` and `'KB'`, and its behaviour is pinned
  by tests. Merging means choosing one display for 0 bytes.
- the two time formatters (`ui/feedback.relativeTime` vs `lib/format.formatTime`)
  are genuinely different — relative vs absolute
- four blob-download helpers

**Deferred by decision.** `RolesPanel` is routed and reachable but has no
persistence at all — to be fixed in a future Auth/sign-in sprint.
`agentChatTools.ts` stays as a façade (2 importers).

> **Update.** That Auth/sign-in sprint happened: the matrix is now a `roles`
> collection behind `requireAuth`/`requireRole`, the Roles tab lives in the Users
> panel, `/roles` redirects to `/users?tab=roles`, and `panels/roles/RolesPanel.tsx`
> is gone. See `docs/auth.md` for the current state.

**Housekeeping.** `docs/contributors.md` and `docs/credits.md` are empty.
`docs/panel-refactor-pattern.md` and `apps/web/src/stores/README.md` were
refreshed after Step 13.


