# Test Coverage Plan — v0.2.0

Read with `docs/context/testing.md` (the conventions) and `07-refactor-plan.md` (when each area
is worked). Every number here was measured, not estimated.

## Where the net stands

| Workspace | Statements | Branches | Functions | Lines | Floors in config | Suites |
| --- | --- | --- | --- | --- | --- | --- |
| `apps/server` | **93.69** | **84.74** | **94.13** | **95.03** | 93 / 84 / 93 / 94 | 174 files, 2 841 tests |
| `apps/web` | **75.60** | **66.23** | **72.66** | **75.60** | 72 / 64 / 70 / 72 | 199 files, 2 516 tests |
| `packages/shared` | **97.10** | **87.02** | **98.19** | **98.78** | 97 / 86 / 98 / 98 | 22 files, 263 tests |

The server and shared floors were ratcheted to the measured figures in v0.2.0 (shared in Phase 2,
server in Phase 3). The web floor still sits at 72 / 64 / 70 / 72: Phase 6's first tranche lifted
the measured figure to 75.60 / 66.23 / 72.66 / 75.60, and the floor will be ratcheted when the
zero files are closed.

## Targets for this release

| Workspace | Now | Target | Where the gain comes from |
| --- | --- | --- | --- |
| server | 93.50 / 84.49 / 93.97 / 94.75 | **95 / 88 / 95 / 96** | the 31 no-test files + route suites for the new endpoints |
| web | 75.60 / 66.23 / 72.66 / 75.60 | **80 / 72 / 78 / 80** | the 39 remaining zero files, 11 query modules, 11 stores |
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

Listed in `01-file-notes.md` (Tier B, 31 files). Grouped by what each suite must pin:

| Group | Files | What the suite proves |
| --- | --- | --- |
| Routes | `text`, `auth`, `channels`, `integrations`, `modelResolver`, `registerApiRoutes` | status codes and refusal ladders; `registerApiRoutes` proves every router is mounted |
| Agents / jobs | `agentTaskRunner`, `aggregateAgentRuns`, `runSchedule` | a schedule runs the agent it names; the aggregation's arithmetic; one run path for tick/route/dispatcher |
| Channels | `channelService` | storage, agent turn, approval hold, token masking |
| Vectors | `vectorRepository` | CRUD + transactional per-file replace |
| Email | `EmailSyncService`, `imapActions` | folder planning, mirror skipping, refused-write outcomes |
| Auth | `securityPolicy`, `state` | defaults are not shared between calls (the recorded bug); the enabled flag |
| Adapters | `qwen3-asr`, `qwen3-tts`, `openaiChat`, `cloud/openaiCompatible` | the wrapper payloads, the shared streaming loop, the base class's defaults |
| Misc | `comfyuiPaths`, `unslothPaths`, `comfyDefaultWorkflows`, `seed/…`, `agentTools/constants`, `agentChatTools` | path resolution, the bundled graphs, the tool-name contract |

## apps/web — progress against the zero files

50 files were still at 0 % when Phase 6 began; eleven are closed, and the headline moved
73.44 / 64.88 / 71.03 / 73.41 → **75.60 / 66.23 / 72.66 / 75.60** (2 422 → 2 516 tests, 50 → 39 files
at 0 %). Every figure below is the measured one.

| File | Was | Now (st / br / fn) | What the suite pins |
| --- | --- | --- | --- |
| `components/panels/workflows/hooks/useWorkflowEditor.ts` | 0 % | **99.0 / 94.2 / 97.5** | the canvas reset keyed on the workflow id, add-node cascading (selection, last node, origin, explicit position) and the trigger rule, delete taking edges with the node, config patching including a node with no config, save-then-run, the failed-run toast, statuses and log lines, and `editorSnapshot`'s rounding |
| `components/panels/workflows/hooks/useWorkflowHotkeys.ts` | 0 % | **100** | every shortcut, the editable-target guard, the overlay owning Escape, Alt ignored, teardown |
| `components/panels/projects/hooks/useProjectEditorHotkeys.ts` | 0 % | **100 / 95.5 / 100** | the same contract for the project editor (pinned separately, so the two cannot drift) |
| `routes/router.tsx` | 0 % | **58.7 / 91.7 / 25.0** | every `APP_ROUTES` entry has a route and a view handle, the `*` fallback, `/login` outside the shell, `useActiveView` from the URL, and — rendered — the auth gate keeping the app open when auth is off, bouncing to `/login` when it is on, the boot placeholder, `/roles` deep-linking into the Users tab |
| `components/panels/image/hooks/useImageDownloads.ts` | 0 % | **100** | blob → object URL → revoke, the id-prefixed filename, the singular toast, empty selections doing nothing, a failed fetch not throwing at the click |
| `lib/services/downloadFile.ts` | 0 % | **100** | an *attached* anchor (Safari), revocation, no anchor left behind |
| `lib/editor/useIsDark.ts` | 0 % | **100** | explicit theme wins, `system` follows the OS, a runtime OS change re-evaluates, no `matchMedia` → dark |
| `layout/CommandPalette.tsx` | 0 % | **76.9 / 85.7 / 62.5** | navigation through `pathForView`, the drawer each create command opens, one run command per stored workflow running *that* workflow, filtering, the empty message, and closing behind every choice |
| `image` / `video` / `model3d` `parts/generator/WorkflowCard.tsx` | 0 % | **98.0 / 94.0 / 80.0** (statements) | Auto plus every saved graph, the Studio-only delete, the import that selects what it imported, the scan error vs the empty hint, and — all three copies — the parse-failure message |

`router.tsx`'s 25 % function figure is the per-page `lazy()` loader — one arrow per view, and the
suite mounts four of them. Rendering all 27 would mean stubbing every panel in a file whose job is
not to test panels; each panel is covered by its own suite, and the route table itself is at 91.7 %
branches. The three remaining arms of `useWorkflowEditor` (97.5 %) are the same story: node/edge
selectors that only differ by `kind`.

Still at zero, in the plan's priority order: `CodeEditor` (85 lines), `WorkflowCanvas` (48),
`ProjectCanvas` (48), `VersionsView` (36), `SkillTestTab` (34), `WorkflowEditorTab` (31), the Skills
and Users lightbox tabs, the template tabs and the history toolbars.

The ComfyUI workflow card's suite found a real bug, and it was in three files: a picked file that is
not JSON surfaced V8's own message (*"Unexpected token 'o', "not json" is not valid JSON"*) because
the `JSON.parse` was inside the `try` whose catch only substituted the friendly text for a *non*-Error
throw. The parse is now wrapped, so the toast names the fix — *Workflow import failed — use ComfyUI
"Export (API)" or "Save" JSON* — while an import the server refuses keeps the server's words.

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
| I-25 | E2E: reinstate or drop? | **reinstate** a three-step smoke (boot → register owner → one chat), opt-in, out of `npm test` |

