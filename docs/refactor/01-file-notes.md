# File Notes & Checklist — v0.2.0

Legend: `[x]` reviewed and signed off · `[~]` reviewed, work pending · `[ ]` not yet reviewed.
A file is signed off only when the definition of done below holds.

## Definition of done (per file)

1. Read in full, against the conventions in `06-conventions.md`.
2. Public surface typed; no `any`/`as any` in production code.
3. Behaviour that matters is covered by a test that asserts behaviour, not a mock call.
4. Dead code, dead exports and dead branches removed (`tsc --noUnusedLocals` is the fastest check).
5. Limits and deliberate absences are stated where a reader would otherwise assume more
   (the `Not implemented (deliberate)` rule).
6. `docs/context/<domain>.md` updated if a limit, figure or behaviour changed.
7. Targeted suite green; the per-file coverage pin raised in the same change if it moved.

## How the 957 files are covered

| Tier | Files | Method |
| --- | --- | --- |
| A | `packages/shared/src` — 62 | line-by-line; every module with behaviour has a colocated test |
| B | `apps/server/src` — 176 | line-by-line; the 31 files with no sibling test get a suite first |
| C | `apps/web/src` — 719 | 60 folders; `helpers`/`catalog`/`hooks`/panel roots read line-by-line, `parts/**` read structurally, all 54 zero-coverage files individually |

A `parts/**` file that owns no logic is covered through its panel; one that owns state or a
decision earns its own test. That is the rule `docs/context/panel-refactor-pattern.md` sets.

## Tier A — packages/shared (62 files)

Measured statement coverage at the start of this pass: **84.67 / 68.70 / 81.64 / 87.63**.

| Area | Files | State |
| --- | --- | --- |
| `types/**` (34 files) | type-only | `[x]` no runtime code; stays in the denominator by decision |
| `schemas/**` | `common`, `entities`, `generation`, `index` | `[x]` 100 % — 18 `entities.ts` schemas pin every CRUD body |
| `converters.ts` | ComfyUI/n8n import | `[x]` 97 % |
| `cron.ts` | the one cron rule | `[x]` 97.8 % |
| `defined.ts` | `defined()` / `Patch<T>` | `[x]` 100 % |
| `modelMetadata.ts` | size/quantization per runtime | `[x]` **100 %** — Phase 2 (`modelMetadata.test.ts`) |
| `workflowFormat.ts` | format detection + ComfyUI naming | `[x]` **100 / 95 / 100 / 100** — Phase 2 |
| `responseConverters.ts` | OpenAI-compatible wire shapes | `[x]` **100 / 83 / 100 / 100** — Phase 2 |
| `emailThreadParser.ts` | quote/signature stripping | `[x]` **93 / 68 / 88 / 96** — Phase 2; the two unreachable/discarded arms are named in the suite |
| `authPolicy.ts` | password + email rules | `[x]` **100 %** — Phase 2 |
| `emailProviders.ts` | provider sign-in policy | `[~]` 88.9 % |
| `dashboardRange.ts` | windows + buckets | `[~]` 91.8 % |
| `skillHttp.ts` | placeholder templating | `[~]` 92.3 % (one unreachable guard, named in its test) |
| `roles.ts`, `securityPolicy.ts`, `runtimeServices.ts`, `jobEvents.ts`, `jobTriggers.ts`, `seed.ts`, `skillVersions.ts`, `projectInfo.ts`, `groupChatLimits.ts`, `types.ts`, `index.ts` | — | `[x]` 100 % |

Everything in Tier A is re-read as part of Phase 2, including the 100 % files: a number is not
a review, and `index.ts` barrels are excluded from the coverage floor only because they hold
no logic.

## Tier B — apps/server (176 files)

Measured at the start of this pass: **93.5 / 84.49 / 93.97 / 94.75** (163 files, 2 589 tests).

### Files with no sibling test (31)

These are measured only through an integration suite (excluded from coverage) or not at all.
Each gets a suite in Phase 3, in this order.

| File | Why it matters | State |
| --- | --- | --- |
| `routes/api/text.ts` | the text generation surface (chat/complete) | `[ ]` |
| `routes/api/auth.ts` | register/login/logout/password; audit rows | `[ ]` |
| `routes/api/channels.ts` | the relay control surface | `[ ]` |
| `routes/api/integrations.ts` | generic CRUD over the third-party rows | `[ ]` |
| `routes/api/modelResolver.ts` | strict id/modality/capability resolution | `[ ]` |
| `routes/api/registerApiRoutes.ts` | the one place every router is mounted | `[ ]` |
| `services/agents/agentTaskRunner.ts` | one agent task, used by run + schedule | `[ ]` |
| `services/agents/aggregateAgentRuns.ts` | the Dashboard's agent block | `[ ]` |
| `services/channels/channelService.ts` | storage, agent turn, approvals | `[ ]` |
| `services/jobs/runSchedule.ts` | the shared run path for tick/route/dispatcher | `[ ]` |
| `services/vectors/vectorRepository.ts` | the SQL surface under every vector read | `[ ]` |
| `services/email/EmailSyncService.ts` | the sync engine | `[ ]` |
| `services/email/imapActions.ts` | flag/star/move write-back | `[ ]` |
| `services/auth/securityPolicy.ts` | the stored policy + defaults aliasing rule | `[ ]` |
| `services/auth/state.ts` | the auth-enabled flag | `[ ]` |
| `services/repositories/collection.ts` | the layer every route write goes through | `[ ]` |
| `adapters/qwen3-asr.ts`, `adapters/qwen3-tts.ts` | the wrapper adapters (near-identical) | `[ ]` |
| `adapters/openaiChat.ts` | the shared streaming loop for local + cloud | `[ ]` |
| `adapters/cloud/openaiCompatible.ts` | the base class the four providers extend | `[ ]` |
| `services/comfyuiPaths.ts`, `services/unslothPaths.ts` | directory resolution | `[ ]` |
| `services/comfyDefaultWorkflows.ts` | the bundled graphs | `[ ]` |
| `seed/lofiaistudio-project.ts` | the reference project | `[ ]` |
| `agentTools/constants.ts` | tool names + the mutation set | `[ ]` |
| `agentChatTools.ts` | kept façade (2 importers); pin its exports | `[ ]` |
| `services/auth/index.ts`, `services/email/index.ts` | barrels — document as excluded, not "covered" | `[ ]` |
| `src/index.ts` | process entrypoint; deliberately uncovered | `[x]` documented exclusion |
| `test-utils/**` (6 files) | test infrastructure — decide in/out of the denominator | `[ ]` |

### The long tail (reviewed, no action yet)

| File | Lines | Note |
| --- | --- | --- |
| `adapters/comfyui.ts` | 1 279 | image + video + 3D over one HTTP surface; 94/86/100/95 pinned |
| `adapters/llamaCpp.ts` | 1 165 | built-in GGUF engine; watchdogs + serialisation documented inline |
| `adapters/unsloth.ts` | 999 | multi-modality + management; 99/97/100/100 pinned |
| `db/index.ts` | 833 | the store; corruption is a hard error |
| `services/runtimes/processSupervisor.ts` | 805 | spawn/readiness/backoff/logs |
| `services/modelDownloadManager.ts` | 803 | resume, pause, ollama pull |
| `groupChatOrchestrator.ts` | 711 | **hard-typed to `OllamaAdapter`** (F3) |
| `adapters/transformers.ts` | 698 | ONNX STT/TTS |
| `routes/api/inbox.ts` | 687 | 31 routes; the provider-policy reconciliation lives here |
| `routes/api/workflowRunner.ts` | 649 | node dispatch + cost estimate |
| `responses.ts` | 565 | the Studio dispatch surface |

## Tier C — apps/web (719 files)

Measured at the start of this pass: **72.77 / 64.17 / 70.31 / 72.66** (187 files, 2 378 tests).

### Files at 0 % (52) — each gets a test or a documented exclusion

`TriggersView.tsx` left this list in Phase 1 (8 tests, MSW); `panels/shared/GraphEditor.tsx` left
it by being deleted.

| Area | Files |
| --- | --- |
| Shell | `app.tsx`, `routes/router.tsx`, `components/layout/CommandPalette.tsx`, `components/layout/CheckMark.tsx`, `components/layout/ResourceRow.tsx`, `components/panels/SimpleGrid.tsx` |
| Workflows | `VersionsView.tsx`, `WorkflowRunsView.tsx`, `hooks/useWorkflowEditor.ts`, `hooks/useWorkflowHotkeys.ts`, `parts/editor/WorkflowCanvas.tsx`, `parts/editor/WorkflowEditorTab.tsx` |
| Skills | `parts/lightbox/SkillOverviewTab.tsx`, `SkillTestTab.tsx`, `SkillVersionTab.tsx`, `parts/categories/SkillCategoriesTab.tsx`, `parts/installed/SkillGrid.tsx`, `SkillGrantDialog.tsx` |
| Users | `parts/lightbox/UserProfileTab.tsx`, `UserAccessTab.tsx`, `UserSessionsTab.tsx`, `UserActivityTab.tsx` |
| Servers | `parts/DiscoveryDialog.tsx`, `parts/dependencies/ServerDependencyView.tsx` |
| Image | `hooks/useImageDownloads.ts`, `parts/generator/ImageGeneratingTile.tsx`, `WorkflowCard.tsx`, `parts/history/{ImageHistoryTab,HistoryToolbar}.tsx`, `parts/templates/ImageTemplatesTab.tsx` |
| Video | `hooks/useVideoDownloads.ts`, `parts/generator/VideoGeneratingTile.tsx`, `WorkflowCard.tsx`, `parts/shared/StarButton.tsx`, `parts/templates/VideoTemplatesTab.tsx`, `applyVideoTemplate.ts` |
| Audio | `hooks/useAudioDownloads.ts`, `parts/shared/StarButton.tsx` |
| 3D | `hooks/useModel3DDownloads.ts` |
| Code | `CodeEditor.tsx`, `parts/editor/CodeDiffView.tsx` |
| Storage | `parts/browser/StorageGrid.tsx` |
| Projects | `hooks/useProjectEditorHotkeys.ts`, `parts/editor/ProjectCanvas.tsx` |
| Shared / misc | `panels/comingsoon/ComingSoonPanel.tsx`, `panels/dashboard/parts/DashboardBanner.tsx` (`panels/shared/GraphEditor.tsx` was deleted in Phase 1 — nothing imported it and its `as any` hid a ReactFlow type mismatch) |
| lib | `lib/editor/theme.ts`, `lib/editor/useIsDark.ts`, `lib/syntax.ts`, `lib/services/{authService,dashboardExport,downloadFile}.ts` |

`app.tsx` and `routes/router.tsx` are bootstrap: the first is the `createRoot` call and the
second is the lazy route table. Each gets a small assertion (a route table test that every
`View` resolves to a panel) rather than an exclusion.

### Query modules with no direct test (11)

`lib/queries/{calendar,channels,inbox,license,security,settings,skillRuns,skillVersions,storage,users,vectors}.ts`
— the cache key and the invalidation prefix are the hook's own contract, which a panel test
reaches only indirectly.

### Stores with no direct test

`activityStore`, `agentsStore`, `jobsStore`, `tasksStore`, `usersStore`, `calendarStore`,
`integrationsStore`, `appStore`, `settingsStore`, `audioStore`, `orchestrationUi`
(`workflowsStore` was added in Phase 1).

### Folders reviewed as a unit

`components/ui/**`, `components/layout/**`, `components/shared/**`, `panels/*/parts/**`,
`lib/editor/**`, `stores/shared/**`. Each is signed off per folder in the panels' own tests;
the checklist tracks the folder, not its 700 individual presentational files.

