# Test Coverage Plan — v0.2.0

Read with `docs/context/testing.md` (the conventions) and `07-refactor-plan.md` (when each area
is worked). Every number here was measured, not estimated.

## Where the net stands

| Workspace | Statements | Branches | Functions | Lines | Floors in config | Suites |
| --- | --- | --- | --- | --- | --- | --- |
| `apps/server` | **93.87** | **84.78** | **94.93** | **95.36** | 93 / 84 / 93 / 94 | 238 files + 1 skipped, 3 709 tests |
| `apps/web` | **79.25** | **70.09** | **76.55** | **79.44** | 78 / 69 / 75 / 78 | 264 files, 3 082 tests |
| `apps/desktop` | **100** | **100** | **100** | **100** | 100 / 100 / 100 / 100 | 4 files, 16 tests |
| `packages/shared` | **97.82** | **89.41** | **98.71** | **99.01** | 97 / 86 / 98 / 98 | 32 files, 419 tests |

Measured in the **mobile pass**, on the final v0.2.0 tree. The web branch floor went **red at 69.99**
when the Mobile card landed without a test; it was fixed by writing `MobileSection.test.tsx` rather
than by moving the floor, which is the rule this plan exists to state. Earlier rows here and in the
checklist had drifted apart (93.88/84.75 vs 93.51/84.10 for the same server suite); the figures
above replace both.

Measured after the security pass and the two Tier B tranches (`docs/refactor/16-security-audit.md`),
which added **221 tests across 28 suites** (78 boundary/behaviour, 143 Tier B) and moved **no floor**.
Every figure here is a measurement, and the four workspaces each exit **0** against their pins.

The server and shared floors were ratcheted to the measured figures in v0.2.0 (shared in Phase 2,
server in Phase 3, web at the close of Phase 6, when no source file was left at 0 %). The web floor
had sat at 72 / 64 / 70 / 72 through Phase 6 because it was pinned to a figure a partial net read;
it is now the measured 78.71 / 69.26 / 75.85 / 78.85, rounded down.

## Targets for this release

| Workspace | Now | Target | Where the gain comes from |
| --- | --- | --- | --- |
| server | 93.88 / 84.75 / 95.14 / 95.27 | **95 / 88 / 95 / 96** | the last few no-test files (done, bar `channelService`) + route suites for the new endpoints. **Not met, and not chased:** the remaining gap is branches inside files that already have suites, so closing it means testing arms nobody calls rather than behaviour anyone relies on. The floors stay where the measurement put them |
| web | 78.71 / 69.26 / 75.85 / 78.85 | **80 / 72 / 78 / 80** | the last nine zero files (done); branches are the remaining gap — the query modules and stores still carry unexercised error paths |
| shared | 97.03 / 86.81 / 98.11 / 98.75 | **97 / 86 / 98 / 98 — met** | the five weak modules (done in Phase 2) |

## packages/shared — the five weak modules (closed)

All five are covered and pinned; the measured figures are the pins in `packages/shared/vitest.config.ts`.

| Module | Was | Now | What the tests pin |
| --- | --- | --- | --- |
| `modelMetadata.ts` | **0 %** | **100 %** | fileSize preferred, size fallback, zero/negative/non-numeric ignored, absent → `undefined` |
| `workflowFormat.ts` | **7.1 %** | **100 / 95 / 100 / 100** | ComfyUI vs n8n vs generic (with the negatives), the orchestration shape, category fallback, the ComfyUI slug (including an empty class), distinct class extraction |
| `responseConverters.ts` | **39.5 %** | **100 / 83 / 100 / 100** | every converter's operation name, the absent-parameter rule, both reference-image shapes, audio/3D payloads, and all five extractors (shortcut text, seeds, video defaults, base64 speech, 3D files) |
| `emailThreadParser.ts` | **66.1 %** | **93 / 68 / 88 / 96** | HTML blockquote split, quote-prefix levels, the Outlook header block, and the two known limitations (discarded attribution meta; `> >` counts as one level) |
| `authPolicy.ts` | **78.6 %** | **100 %** | the policy-aware length and mix rules, and `emailProblem`'s accepted/refused shapes |

`emailThreadParser`'s 68 % branch figure is a decision, not a gap: `extractOutlookMeta`'s
from-only and sent-only arms are unreachable through the parser (its only caller matches a pattern
that requires both headers), and the attribution `meta` it computes is discarded by the turns.
Both are named in the suite.

## apps/server — files with no sibling test

Listed in `01-file-notes.md` (Tier B, 31 files). **30 of 31 are closed**; the open one is
`channelService` (see below). The groups, and what each tranche proved:

| Group | Files | Suites | Tests | What the suite proves |
| --- | --- | --- | --- | --- |
| Routes | `text`, `auth`, `channels`, `integrations`, `modelResolver`, `registerApiRoutes` | 6 | 44 | status codes and refusal ladders; a validated body before any dispatch; an unknown model as a 404 rather than a 500; a masked token that can never become the stored secret; `registerApiRoutes` proves every router is mounted |
| Agents / jobs | `agentTaskRunner`, `aggregateAgentRuns`, `runSchedule` | 3 | 20 | a schedule runs the agent it names; a failed attempt is still a run row; the aggregation's arithmetic (a cancellation leaves the rate but not the total, an unmeasured figure is `null` not 0) |
| Channels | `channelService` | — | — | **still open.** `channels.test.ts` drives create/update/redact/approvals through the route; the agent turn and the Telegram/Slack transports have no direct suite |
| Vectors | `vectorRepository` | 1 | 12 | CRUD + transactional per-file replace |
| Email | `EmailSyncService`, `imapActions` | 2 | 16 | real MIME parsing against a stubbed session; one unreadable mailbox is a warning and the inbox is fatal *with diagnostics*; refused write-backs never throw |
| Auth | `securityPolicy`, `state` | 1 | 6 | defaults are not shared between calls (the recorded bug); the enabled flag |
| Adapters | `qwen3-asr`, `qwen3-tts`, `openaiChat`, `cloud/openaiCompatible` | 3 | 25 | the exact payload each external service receives; `include_usage` only when streaming; `tool_call_id` not `name`; a provider that reports nothing produces no usage rather than a zero |
| Misc | `comfyuiPaths`, `unslothPaths`, `comfyDefaultWorkflows`, `seed/lofiaistudio-project`, `agentTools/constants`, `agentChatTools` | 6 | 26 | a stale env override never hides a real install; every bundled graph node is classed and keeps the terminal node its modality needs; reads are not in the mutation set; the façade exports exactly its twelve names |
| Craft (F11) | `services/craft/{craftClient,craftTransport,craftDiscovery,craftRegistry,craftRoots,index}`, `routes/api/craft`, `agentTools/craftTools` | 8 | 122 | the JSON-RPC framing and its error arms; a transport that kills the tree; discovery across case-variant install folders; lazy sessions with an idle close; a grant that may not contain the Studio's own data; the route ladder (200-with-flag, 503, 400, 404, 409 `approval-required`, 502) and a token that never leaves the server; `c_<app>_<tool>` names with the app's own schema, and a read-only app that offers no writing tool |

Two rows were **decided rather than tested**, and the decision is recorded instead of a test: the
barrels (`services/auth/index.ts`, `services/email/index.ts`) re-export and hold no logic, and
`test-utils/**` left the denominator in the same pass (I-19) — it runs *inside* every suite, so
counting it makes the figure a measure of the harness. That exclusion moved the server to
**93.88 / 84.75 / 95.14 / 95.27**; functions gained the most, because the fake loaders' unexercised
alias arms were in the old denominator.

## apps/web — progress against the zero files

50 files were still at 0 % when Phase 6 began. All fifty are closed, across 49 suites and 310 tests,
and the headline moved 73.44 / 64.88 / 71.03 / 73.41 → **78.71 / 69.26 / 75.85 / 78.85** (2 422 → 2 732
tests). No source file is at 0 % any more. Every figure below is the measured one.

### Tranche 1 — the editor, the shell and the generators

| File | Was | Now (st / br / fn) | What the suite pins |
| --- | --- | --- | --- |
| `components/panels/workflows/hooks/useWorkflowEditor.ts` | 0 % | **99.0 / 94.2 / 97.5** | the canvas reset keyed on the workflow id, add-node cascading (selection, last node, origin, explicit position) and the trigger rule, delete taking edges with the node, config patching including a node with no config, save-then-run, the failed-run toast, statuses and log lines, and `editorSnapshot`'s rounding |
| `components/panels/workflows/hooks/useWorkflowHotkeys.ts` | 0 % | **100** | every shortcut, the editable-target guard, the overlay owning Escape, Alt ignored, teardown |
| `components/panels/projects/hooks/useProjectEditorHotkeys.ts` | 0 % | **100 / 95.5 / 100** | the same contract for the project editor (pinned separately, so the two cannot drift) |
| `routes/router.tsx` | 0 % | **58.7 / 91.7 / 25.0** | every `APP_ROUTES` entry has a route and a view handle, the `*` fallback, `/login` outside the shell, `useActiveView` from the URL, and — rendered — the auth gate keeping the app open when auth is off, bouncing to `/login` when it is on, the boot placeholder, `/roles` deep-linking into the Users tab |
| `layout/CommandPalette.tsx` | 0 % | **76.9 / 85.7 / 62.5** | navigation through `pathForView`, the drawer each create command opens, one run command per stored workflow running *that* workflow, filtering, the empty message, and closing behind every choice |
| `components/panels/image/hooks/useImageDownloads.ts` | 0 % | **100** | blob → object URL → revoke, the id-prefixed filename, the singular toast, empty selections doing nothing, a failed fetch not throwing at the click |
| `lib/services/downloadFile.ts` | 0 % | **100** | an *attached* anchor (Safari), revocation, no anchor left behind |
| `lib/editor/useIsDark.ts` | 0 % | **100** | explicit theme wins, `system` follows the OS, a runtime OS change re-evaluates, no `matchMedia` → dark |
| `image` / `video` / `model3d` `parts/generator/WorkflowCard.tsx` | 0 % | **98.0 / 94.0 / 80.0** (statements) | Auto plus every saved graph, the Studio-only delete, the import that selects what it imported, the scan error vs the empty hint, and — all three copies — the parse-failure message |

`router.tsx`'s 25 % function figure is the per-page `lazy()` loader — one arrow per view, and the
suite mounts four of them. Rendering all 27 would mean stubbing every panel in a file whose job is
not to test panels; each panel is covered by its own suite, and the route table itself is at 91.7 %
branches. The three remaining arms of `useWorkflowEditor` (97.5 %) are the same story: node/edge
selectors that only differ by `kind`.

### Tranche 2 — the parts nobody rendered

Twenty-nine suites. Where a file reached 100 %, the number says so; the rest name what is left.

| Area | Files (now) | What the suites pin |
| --- | --- | --- |
| `lib` | `syntax.ts` **100 / 75 / 100**, `editor/theme.ts` **100**, `services/authService.ts` **100**, `services/dashboardExport.ts` **100** | the shiki cache keyed on language *and* text and a failure not cached; the theme's four extensions with the dark layer only in dark mode; every auth endpoint's path and verb; the dated CSV name |
| Download hooks | `useVideoDownloads` **100**, `useModel3DDownloads` **100**, `useAudioDownloads` **100** | prompt-slug filenames with each panel's extension, the empty-URL skip, the singular/plural toast, and `downloadText`'s blob → click → revoke |
| Generating tiles | `VideoGeneratingTile` **100**, `ImageGeneratingTile` **100** | the elapsed clock past a minute, the frames/batch suffix, the aspect ratio from the requested size, and the interval cleared on unmount |
| Small parts | `CheckMark` **100**, `ResourceRow` **100**, `SimpleGrid` **100**, `ComingSoonPanel` **100**, `DashboardBanner` **100**, `StarButton` (audio) **100**, `StarButton` (video) **100**, `UserAccessTab` **100**, `UserActivityTab` **100** | the bar width agreeing with its figure, the title ladder on the placeholder panel, the local-first claim derived from `executionMode` (cloud mode replaces the claim, not just the wording), the star toggling *its* id without reaching the card, and the read-only access list saying why it is read-only |
| Runs and diffs | `WorkflowRunsView` **100 / 92.3 / 100**, `CodeDiffView` **100** | the failure text beside the status (not only in the detail pane), the 5 s poll and its teardown, `/roles`-style detail rows appearing only when the run has them; the diff's added/removed counts, its row signs, and its two refusals (over 1 500 lines, nothing changed) |
| History and templates | image `HistoryToolbar` **100**, `ImageHistoryTab` **100 / 87.5 / 100**, image `ImageTemplatesTab` **96.6 / 93.8 / 91.7**, video `VideoTemplatesTab` **100** | batch downloading the *filtered* set, the three distinct empty states, clear-all also dropping the lightbox target, and each template summary line (including `denoise 0` vs absent) |
| Skills | `SkillCategoriesTab` **100**, `SkillGrantDialog` **100 / 91.7 / 100** | grouping derived from the skills (with the `+N more` note and the `Uncategorised` bucket); granting handing back whole agents, the disabled Grant button, and `already has it` only when one skill is being granted |
| Servers | `DiscoveryDialog` **100 / 90.9 / 100**, `ServerDependencyView` **100 / 92.9 / 100** | scanning on open, the pending/failed scan states, `Use this` offered only for a reachable unconfigured row, and the three way a modality's provider can read: nothing selected, a local runtime, or cloud |

### Tranche 3 — the editor surfaces

Nine suites, and the two that the plan called the expensive ones turned out to be affordable.

| File | Now (st / br / fn) | What the suite pins |
| --- | --- | --- |
| `code/CodeEditor.tsx` | **95.8 / 87.9 / 100** | against the **real** CodeMirror in jsdom: the document lands in the DOM, the starting cursor is reported, `Mod-s` reaches `onSave`, `goToLine` reports the caret and clamps past the end of the document, an external rewrite is adopted, one view keeps per-buffer state (so undo and selection survive a tab switch), a theme change does not rebuild the document, and unmount destroys the view |
| `workflows/parts/editor/WorkflowCanvas.tsx` | **69.6 / 50.0 / 72.7** | ReactFlow itself is stubbed, but the stage's own decisions are not: node/edge/pane clicks become the tab's selection, the zoom readout rounds the viewport, zoom/fit go through the instance, the picker opens from the toolbar and from `Tab`, a choice is added unconnected and closes the picker, Escape closes it, delete is offered only with a selection, and Execute shows `Running…` |
| `workflows/parts/editor/WorkflowEditorTab.tsx` | **94.1 / 90.9 / 83.3** | the inspector follows the selection (a node opens it, an edge does not, clearing closes it, dismissing clears the selection), rename and Active write through `updateEntity` and report a failure, Save goes through the editor hook |
| `workflows/VersionsView.tsx` | **97.3 / 94.4 / 100** | a failed load reads as an empty history rather than hanging on `Loading`, a snapshot posts its message and refetches (and keeps the form open when it fails), a restore names the version it went back to |
| `storage/parts/browser/StorageGrid.tsx` | **70.0 / 100 / 57.1** | the server's `mediaUrl` or the type icon, a broken thumbnail falling back to the icon, folders never drawn as images, both openers, the bulk checkbox reading the handler, the selected card, the extension+size label, and the vector badge that says *stale* in its own words |
| `skills/parts/lightbox/SkillTestTab.tsx` | **100 / 84.1 / 100** | the form built from the same schema an agent is given, defaults prefilled, the typed POST body, a non-2xx answer reported as a failure, an internal skill reported as *skipped* rather than as a success, and a failed request reaching the output, the list and a toast |
| `skills/parts/lightbox/SkillVersionTab.tsx` | **100 / 80.0 / 100** | only this skill's versions, newest first, the `newest` badge, the dirty-buffer warning, publish naming the version it made and clearing the note (but keeping it when the publish fails), restore naming its version |
| `skills/parts/lightbox/SkillOverviewTab.tsx` | **100 / 97.7 / 100** | `—` rather than `0` for an unrun skill, the caveat behind each figure, the derived `Used by` chips, the unavailable banner with its Servers shortcut only when the skill declares a runtime, and Test run disabled while busy or disabled |
| `skills/parts/installed/SkillGrid.tsx` | **100 / 94.4 / 100** | one card per skill, the name as the only opener (the card is not a click target), the star's `aria-pressed` and label, `—` for unmeasured stats, and a disabled skill faded |

`WorkflowCanvas`'s 50 % branch figure is the two paths that need a real ReactFlow drag: `onConnectEnd`
with a dropped connection and the node card's `+` handle (`flowToScreenPosition` needs a real
viewport). `StorageGrid`'s 57 % functions are the `⋯` menu's callbacks, which live in `StorageMenu`'s
Radix dropdown and are covered by its own interactions rather than the card's.

### Still at zero

Nothing. `src/app.tsx` — the Vite entry point, which calls `ReactDOM.createRoot(...).render(...)` at
module scope — is the one exclusion, added to `vite.config.ts` with the same reasoning the server
workspace uses for its `src/index.ts`: covering it would mean asserting against a mocked ReactDOM.
Everything it wires up is covered through its own modules (the router suite renders the real route
tree, the query provider and transport interceptor have their own suites).

### Bugs found by these suites

- **The ComfyUI workflow card blamed the parser, not the pick** — in all three panels. The
  `JSON.parse` sat inside the `try` whose catch substitutes its friendly text only for a *non*-Error
  throw, so a picked file that was not JSON surfaced V8's own message (*Unexpected token 'o', "not
  json" is not valid JSON*) instead of naming the fix. The parse is wrapped now; an import the server
  refuses still keeps the server's words.

## apps/web — the zero files at the start of Phase 6

Listed in `01-file-notes.md` (Tier C). Priority order:

1. **Shell** — `routes/router.tsx` (every `View` resolves to a panel) and `layout/CommandPalette`.
2. **Workflows** — the editor (`useWorkflowEditor`, `WorkflowEditorTab`, `WorkflowCanvas`,
   `useWorkflowHotkeys`) and the three views. The editor is the largest untested surface left.
3. **Lightboxes** — Skills (3 tabs + grid + grant dialog) and Users (4 tabs). These carry the
   payload-building decisions, so they deserve body-level assertions rather than snapshots.
4. **Generators** — the three `use*Downloads` hooks, the generating tiles, the history toolbars,
   the template tabs.
5. **lib** — `syntax.ts`, `editor/theme.ts`, `editor/useIsDark.ts`, `authService`,
   `dashboardExport`, `downloadFile`.

## The rules that make the numbers mean something

- **Per-file pins, not one global number.** A gain in one module cannot hide a regression in
  another; vitest applies the most specific matching threshold *and* the global one.
- **Behaviour, not calls.** Assert the request body, the refusal code, the recorded row.
  `docs/context/testing.md` keeps the rule; `refactor_old/08` lists the nine cases where a
  permissive stub hid a real bug.
- **Pin the clock** when an assertion reads it. The one red test in the baseline was exactly
  this (a fixed fixture against a 48-hour window).
- **Name unreachable arms** in the suite and reflect them in the pin. Do not exclude the file.
- **Deliberate exclusions**, identical in both workspaces: `src/index.ts` (binds a port on
  import), barrels (`index.ts`), `types/**` (type-only). `src/test-utils/**` is the open
  question (I-19).
- **A part is covered through its panel.** It earns its own test when it owns state or a
  decision, not because a file exists.

## Commands

```sh
npm run test:coverage                     # all three workspaces, the CI gate
npm test -w @lofiaistudio/server          # one workspace
npm test -w @lofiaistudio/web -- src/stores/workflowsStore.test.ts
npm test -w @lofiaistudio/shared -- src/authPolicy.test.ts
```

The workspace scripts go through `scripts/vitest.mjs`, which normalises Windows drive-letter
casing — without it every file fails with *"Vitest failed to find the runner"*.

## Outstanding decisions

| # | Decision | Default if unopposed |
| --- | --- | --- |
| I-19 | `src/test-utils/**` inside the server denominator? | **count it** (it is measured today) and raise the floor; the web keeps excluding `src/test/**`, with the reason written down |
| I-25 | E2E: reinstate or drop? | **done — reinstated** as `src/e2e/smoke.e2e.test.ts` (`npm run test:e2e`, out of `npm test`): eleven steps rather than three, because the guards are what needed covering — boot, the `/api` token gate, the token-only `/ws` gate, owner registration, the session gate that turns on with it for both transports, one chat message |

