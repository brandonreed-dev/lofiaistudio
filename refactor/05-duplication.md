# Duplication Clusters — LoFi AI Studio (Phase 3)

> **Pre-refactor snapshot — see `08-completion.md` for current status.**
>
> All 17 clusters below are closed by Steps 0–14 of `07-refactor-plan.md`. This is
> kept as the historical record of where each canonical implementation was meant
> to live — **not** as a to-do list.

Each cluster of near-identical logic, the files involved, and where the single
canonical implementation should live.

## 1. Role / permission union (4 copies)
- **Files**: `packages/shared/src/types/auth.ts:7`, `types/users.ts:9`,
  `types/organizations.ts:19`, `types/projects.ts:111` (and `authMiddleware.ts:49`
  uses `Role`).
- **Canonical**: `packages/shared/src/types/auth.ts` — export `Role` once and import
  it in the others.

## 2. Email AI result types (2 copies)
- **Files**: `packages/shared/src/types/inbox.ts` (`SmartReplyOption`, `WritingStyle`)
  and `apps/server/src/services/email/EmailAIService.ts:19-32`.
- **Canonical**: shared `types/inbox.ts`; delete the server duplicates.

## 3. Email thread parser (byte-identical, 2 copies)
- **Files**: `apps/server/src/services/email/emailThreadParser.ts` and
  `apps/web/src/lib/emailThreadParser.ts`.
- **Canonical**: `packages/shared/src/emailThreadParser.ts`; import from both sides.

## 4. ComfyUI workflow CRUD routes (3 copies)
- **Files**: `routes/api/image.ts:32-71`, `video.ts:33-72`, `model3d.ts:30-69`
  (GET `/workflows`, POST import, DELETE — only tone/message differ).
- **Canonical**: a `createComfyWorkflowRoutes(router, { modality })` helper in
  `routes/api/` (or a small shared router factory), reused by all three.

## 5. ComfyUI workflow CRUD services (3 copies)
- **Files**: `lib/services/imageService.ts`, `videoService.ts`, `model3dService.ts`
  (`ComfyWorkflowInfo` + `fetchComfyWorkflows`/`importComfyWorkflow`/`deleteComfyWorkflow`).
- **Canonical**: a single `comfyWorkflowService.ts` parameterized by `/api/<modality>`.

## 6. SSE streaming loop (6 copies)
- **Files**: `adapters/cloud/openai.ts:156-208`, `anthropic.ts:130-183`,
  `deepseek.ts:100-152`, `openrouter.ts:114-157`, `adapters/ollama.ts:288-314` and
  `:358-401`.
- **Canonical**: a shared `parseSseStream(response, onDelta)` helper (in
  `adapters/base.ts` or `adapters/cloud/sse.ts`), with the provider-specific delta
  extraction passed as a callback. `BaseRuntimeAdapter.streamResponse` already exists
  and overlaps.

## 7. Output archivers (4 copies)
- **Files**: `services/audioOutputs.ts`, `imageOutputs.ts`, `model3dOutputs.ts`,
  `videoOutputs.ts` (`STUDIO_OUTPUT_URL_PREFIX`, `studioOutputsDir`, `timestampSlug`,
  `filenameFor`).
- **Canonical**: `services/outputs.ts` `persistOutputs(urls, { kind, extensions,
  fallbackExt, seed, fetchImpl, now })`.

## 8. Model resolution (3 copies)
- **Files**: `adapters/index.ts:40` (`AdapterRegistry.findModel`),
  `routes/api/modelResolver.ts` (`resolveVideoModel`/`resolveAudioModel`),
  `routes/api/workflowRunner.ts:435-463` (`getAudioModel`/`getVideoModel`).
- **Canonical**: `routes/api/modelResolver.ts` — strict modality/type-aware resolvers;
  `workflowRunner` should reuse them instead of a weaker local copy.

## 9. UUID generation (4 copies)
- **Files**: `packages/shared/src/converters.ts` (`generateId`), `agentTools/projectTools.ts:13`,
  plus ad-hoc `crypto.randomUUID()`/`uuidv4()` throughout.
- **Canonical**: a single `newId()` in `packages/shared` (or just use `uuidv4`
  consistently; the hand-rolled `generateId` duplicates it).

## 10. Self-origin URL (`127.0.0.1:${port}`) (4 copies)
- **Files**: `httpSkillExecutor.ts:11`, `groupChatOrchestrator.ts:502`,
  `scheduler/index.ts:19`, `websocket/chatHandler.ts:51`.
- **Canonical**: `services/selfOrigin.ts` `selfOrigin(port)` reading
  `LOFIAI_API_SELF_ORIGIN` once.

## 11. JAYNE agent seed + prompt (2 copies, drifting text)
- **Files**: `apps/server/src/db/index.ts:129-157` (`createJayneAgent`, with
  "Be knowledgeable and helpful.") and `apps/web/src/components/layout/constants.ts`
  (`JAYNE_AGENT_PROMPT`, without that sentence).
- **Canonical**: a shared seed constant (e.g. `packages/shared/src/seed.ts`).

## 12. ComfyUI node-type knowledge (2 copies)
- **Files**: `packages/shared/src/converters.ts` (`COMFYUI_TYPE_MAP`) and
  `routes/api/workflowComfyUI.ts:44-59` (`nodeInputMap`).
- **Canonical**: shared `converters.ts` (or a dedicated `comfyTypes.ts`); the route
  (if kept at all) should read it.

## 13. `respond`/`fail` response helpers (7 copies)
- **Files**: `routes/api/context.ts` (canonical) + local copies in `auth.ts:37-43`,
  `organizations.ts:19-25`, `code.ts:18-24`, plus raw `res.json` in `chat.ts`,
  `settings.ts`, `cloudProviders.ts`, `storage.ts`.
- **Canonical**: `context.ts` `createApiRouteHelpers`; the others should use it.

## 14. WebSocket connect boilerplate (3 copies)
- **Files**: `lib/services/chatService.ts:186-191`, `groupChatService.ts:64-68`,
  `downloadEvents.ts:22-25` (protocol + `?token=` query + `WebSocket`).
- **Canonical**: `lib/services/ws.ts` `openStudioSocket()` returning a connected
  `WebSocket`.

## 15. ComfyUI workflow selection storage (3 copies)
- **Files**: `stores/imageStore.ts`, `videoStore.ts`, `model3dStore.ts`
  (`WORKFLOW_STORAGE_KEY` + `readWorkflowIdStorage`/`writeWorkflowIdStorage` +
  `workflows/workflowsLoading/workflowsError/selectedWorkflowId/fetchWorkflows/
  setSelectedWorkflowId`).
- **Canonical**: a `createComfyWorkflowSlice` slice factory in `stores/shared/`.

## 16. Model status unions (2 copies, same set)
- **Files**: `packages/shared/src/types/models.ts:8` (`ModelStatus`) and
  `types/downloads.ts:77` (`ModelStatusState`).
- **Canonical**: one `ModelStatus`; alias or drop the duplicate.

## 17. Hand-rolled `generateId` vs `crypto.randomUUID` vs `uuidv4` (see 9)
