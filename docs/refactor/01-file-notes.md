# File Notes & Checklist — LoFi AI Studio (Phase 2)

Legend: `[ ]` = not yet reviewed · `[x]` = reviewed (notes below).

---

## Checklist

### packages/shared/src
- [x] index.ts
- [x] converters.ts
- [x] emailProviders.ts
- [x] groupChatLimits.ts
- [x] responseConverters.ts
- [x] skillHttp.ts
- [x] types.ts
- [ ] types/activity.ts
- [ ] types/agents.ts
- [ ] types/api.ts
- [ ] types/auth.ts
- [ ] types/chat.ts
- [ ] types/dashboard.ts
- [ ] types/downloads.ts
- [ ] types/inbox.ts
- [ ] types/index.ts
- [ ] types/integrations.ts
- [ ] types/jobs.ts
- [ ] types/modality.ts
- [ ] types/models.ts
- [ ] types/organizations.ts
- [ ] types/params.ts
- [ ] types/projects.ts
- [ ] types/runtimes.ts
- [x] types/settings.ts
- [ ] types/skills.ts
- [ ] types/tasks.ts
- [ ] types/users.ts
- [ ] types/webhooks.ts
- [ ] types/workflows.ts
- [ ] emailProviders.test.ts
- [ ] responseConverters.test.ts

### apps/server/src (root)
- [x] app.ts
- [x] index.ts
- [ ] agentChatTools.ts
- [ ] costEstimates.ts
- [ ] groupChatOrchestrator.ts
- [ ] httpSkillExecutor.ts
- [ ] responses.ts
- [ ] app.test.ts
- [ ] groupChatOrchestrator.test.ts
- [ ] httpSkillExecutor.test.ts
- [ ] smoke.test.ts

### apps/server/src/db
- [ ] db/index.ts

### apps/server/src/adapters
- [ ] adapters/base.ts
- [ ] adapters/index.ts
- [ ] adapters/comfyui.ts
- [ ] adapters/llamaCpp.ts
- [ ] adapters/ollama.ts
- [ ] adapters/qwen3-asr.ts
- [ ] adapters/qwen3-tts.ts
- [ ] adapters/transformers.ts
- [ ] adapters/unsloth.ts
- [ ] adapters/wav.ts
- [ ] adapters/llamaCpp.test.ts
- [ ] adapters/llamaCpp.load.test.ts

### apps/server/src/agentTools
- [ ] agentTools/constants.ts
- [ ] agentTools/managementTools.ts
- [ ] agentTools/projectTools.ts
- [ ] agentTools/runner.ts
- [ ] agentTools/skillTools.ts
- [ ] agentTools/utils.ts
- [ ] agentTools/workflowTools.ts

### apps/server/src/groupChat
- [ ] groupChat/judgeDecision.ts
- [ ] groupChat/judgeDecision.test.ts

### apps/server/src/routes
- [ ] routes/api.ts (done in map; re-read if needed)
- [x] routes/api/registerApiRoutes.ts

### apps/server/src/routes/api
- [ ] api/activity.ts
- [ ] api/agents.ts
- [ ] api/audio.ts
- [ ] api/auth.ts
- [ ] api/authMiddleware.ts
- [ ] api/chat.ts
- [ ] api/cloudProviders.ts
- [ ] api/code.ts
- [ ] api/context.ts
- [ ] api/dashboard.ts
- [ ] api/image.ts
- [ ] api/inbox.ts
- [ ] api/integrations.ts
- [ ] api/model3d.ts
- [ ] api/modelResolver.ts
- [ ] api/models.ts
- [ ] api/organizations.ts
- [ ] api/projects.ts
- [ ] api/providers.ts
- [ ] api/responses.ts
- [ ] api/runtimes.ts
- [x] api/settings.ts
- [ ] api/skills.ts
- [x] api/storage.ts
- [ ] api/tasks.ts
- [ ] api/text.ts
- [ ] api/users.ts
- [ ] api/video.ts
- [ ] api/webhooks.ts
- [ ] api/workflowComfyUI.ts
- [ ] api/workflowRunner.ts
- [ ] api/workflows.ts
- [ ] api/audio.test.ts
- [ ] api/providers.test.ts
- [x] api/storage.test.ts

### apps/server/src/scheduler
- [ ] scheduler/cronParser.ts
- [ ] scheduler/emailScheduler.ts
- [ ] scheduler/index.ts

### apps/server/src/seed
- [ ] seed/lofiaistudio-project.ts

### apps/server/src/services
- [ ] services/audioOutputs.ts
- [ ] services/cloudKeys.ts
- [ ] services/cloudModelCatalog.ts
- [ ] services/cloudProviderRegistry.ts
- [ ] services/comfyDefaultWorkflows.ts
- [ ] services/comfyOutputs.ts
- [ ] services/comfyWorkflowLibrary.ts
- [ ] services/comfyuiPaths.ts
- [ ] services/imageOutputs.ts
- [ ] services/model3dOutputs.ts
- [ ] services/modelDownloadManager.ts
- [ ] services/outputMimeTypes.ts
- [ ] services/unslothPaths.ts
- [ ] services/videoOutputs.ts
- [ ] services/audioOutputs.test.ts
- [ ] services/cloudModelCatalog.test.ts
- [ ] services/comfyOutputs.test.ts
- [ ] services/comfyWorkflowLibrary.test.ts
- [ ] services/imageOutputs.test.ts
- [ ] services/model3dOutputs.test.ts
- [ ] services/modelDownloadManager.test.ts
- [ ] services/outputMimeTypes.test.ts
- [ ] services/videoOutputs.test.ts

### apps/server/src/services/auth
- [ ] services/auth/index.ts
- [ ] services/auth/password.ts
- [ ] services/auth/sessions.ts
- [ ] services/auth/state.ts
- [ ] services/auth/password.test.ts
- [ ] services/auth/sessions.test.ts

### apps/server/src/services/email
- [ ] services/email/EmailAIService.ts
- [ ] services/email/EmailSendService.ts
- [ ] services/email/EmailSyncService.ts
- [ ] services/email/emailAuth.ts
- [ ] services/email/emailOAuth.ts
- [ ] services/email/emailThreadParser.ts
- [ ] services/email/imapActions.ts
- [ ] services/email/imapClient.ts
- [ ] services/email/imapFolders.ts
- [ ] services/email/imapWatcher.ts
- [ ] services/email/index.ts
- [ ] services/email/emailAuth.test.ts
- [ ] services/email/emailOAuth.test.ts
- [ ] services/email/imapClient.test.ts
- [ ] services/email/imapFolders.test.ts
- [ ] services/email/imapWatcher.test.ts

### apps/server/src/integration
- [ ] integration/api.integration.test.ts
- [ ] integration/auth.integration.test.ts
- [ ] integration/chat.integration.test.ts
- [ ] integration/code.integration.test.ts
- [ ] integration/image.integration.test.ts
- [ ] integration/inbox.integration.test.ts
- [ ] integration/models_text.integration.test.ts
- [ ] integration/users.integration.test.ts

### apps/server/src/test-utils
- [ ] test-utils/sharedTestLoaders.ts

### apps/server/src/websocket
- [ ] websocket/chatHandler.ts
- [ ] websocket/groupChatHandler.ts
- [ ] websocket/index.ts
- [ ] websocket/chatHandler.test.ts
- [ ] websocket/index.test.ts

- [ ] adapters/transformers.test.ts
- [ ] adapters/unsloth.test.ts
- [ ] adapters/wav.test.ts

### apps/web/src (root & routes)
- [x] app.tsx
- [x] routes/router.tsx
- [x] routes/routePaths.ts
- [x] routes/viewTypes.ts

### apps/web/src/components/chat
- [ ] chat/ChatBox.tsx
- [ ] chat/ChatInput.tsx
- [ ] chat/ChatMessage.tsx
- [ ] chat/VoiceInput.tsx
- [ ] chat/VoiceOutput.tsx
- [ ] chat/chatHelpers.ts
- [ ] chat/chatInputHelpers.ts
- [ ] chat/index.ts
- [ ] chat/ChatBox.test.tsx
- [ ] chat/chatHelpers.test.ts
- [ ] chat/chatInputHelpers.test.ts

### apps/web/src/components/layout
- [ ] layout/CheckMark.tsx
- [ ] layout/CommandPalette.tsx
- [ ] layout/Layout.tsx
- [x] layout/QuickDrawer.tsx — the `agent` kind is delegated to the Agents panel's lightbox; the drawer owns the other five
- [ ] layout/ResourceRow.tsx
- [ ] layout/constants.ts
- [ ] layout/navigation.ts
- [ ] layout/Layout.test.tsx
- [x] layout/QuickDrawer.test.tsx — asserts the delegation contract, and the side drawer for a non-agent kind
- [ ] layout/navigation.test.ts

### apps/web/src/components/panels (shared primitives)
- [ ] panels/SimpleGrid.tsx
- [ ] panels/index.ts
- [ ] panels/panelPrimitives.test.ts

### apps/web/src/components/panels/activity
- [x] panels/activity/ActivityPanel.tsx

### apps/web/src/components/panels/agents
- [x] panels/agents/AgentsPanel.tsx — redesigned into the roster layout; see
  `docs/agents.md` and the worked example in `docs/panel-refactor-pattern.md`.

### apps/web/src/components/panels/auth
- [ ] panels/auth/AuthPage.tsx

### apps/web/src/components/panels/chat
- [ ] panels/chat/ChatFolderManager.tsx
- [ ] panels/chat/ConversationSearch.tsx
- [ ] panels/chat/GroupChatPanel.tsx
- [ ] panels/chat/MarkdownRenderer.tsx
- [ ] panels/chat/TextPanel.tsx
- [ ] panels/chat/types.ts
- [ ] panels/chat/parts/TextChatTab.tsx
- [ ] panels/chat/parts/TextHistoryTab.tsx
- [ ] panels/chat/parts/TextParamsPanel.tsx
- [ ] panels/chat/parts/TextTemplateSaveDialog.tsx
- [ ] panels/chat/parts/TextTemplatesTab.tsx
- [ ] panels/chat/parts/textRuntimeParams.ts
- [ ] panels/chat/parts/groupChat/AgentPicker.tsx
- [ ] panels/chat/parts/groupChat/CreateRoomDialog.tsx
- [ ] panels/chat/parts/groupChat/RoomModeToggle.tsx
- [ ] panels/chat/parts/groupChat/RoomSettingsDialog.tsx
- [ ] panels/chat/ConversationSearch.test.tsx
- [ ] panels/chat/MarkdownRenderer.test.tsx
- [ ] panels/chat/parts/TextChatTab.test.tsx
- [ ] panels/chat/parts/textRuntimeParams.test.ts

### apps/web/src/components/panels/code
- [ ] panels/code/CodeEditor.tsx
- [ ] panels/code/CodePanel.tsx
- [ ] panels/code/CodePanel.test.tsx
### apps/web/src/components/panels/audio
- [ ] panels/audio/AudioPanel.tsx
- [ ] panels/audio/audioEncoding.ts
- [ ] panels/audio/historyFilter.ts
- [ ] panels/audio/types.ts
- [ ] panels/audio/hooks/useAudioGeneration.ts
- [ ] panels/audio/hooks/useAudioHotkeys.ts
- [ ] panels/audio/hooks/useAudioModels.ts
- [ ] panels/audio/hooks/useAudioPlayback.ts
- [ ] panels/audio/hooks/useAudioRecorder.ts
- [ ] panels/audio/parts/generator/ActionCard.tsx
- [ ] panels/audio/parts/generator/AudioGeneratorTab.tsx
- [ ] panels/audio/parts/generator/ModeToggle.tsx
- [ ] panels/audio/parts/generator/ParamsPanel.tsx
- [ ] panels/audio/parts/generator/ResultList.tsx
- [ ] panels/audio/parts/generator/SttInputCard.tsx
- [ ] panels/audio/parts/generator/TtsInputCard.tsx
- [ ] panels/audio/parts/history/AudioHistoryTab.tsx
- [ ] panels/audio/parts/history/HistoryRow.tsx
- [ ] panels/audio/parts/history/HistoryToolbar.tsx
- [ ] panels/audio/parts/history/ResultDetail.tsx
- [ ] panels/audio/parts/shared/CopyButton.tsx
- [ ] panels/audio/parts/shared/PlayButton.tsx
- [ ] panels/audio/parts/shared/StarButton.tsx
- [ ] panels/audio/parts/templates/AudioTemplateSaveDialog.tsx
- [ ] panels/audio/parts/templates/AudioTemplatesTab.tsx
- [ ] panels/audio/parts/templates/templateSummary.ts
- [ ] panels/audio/audioEncoding.test.ts
- [ ] panels/audio/historyFilter.test.ts
- [ ] panels/audio/hooks/useAudioModels.test.ts
- [ ] panels/audio/parts/templates/templateSummary.test.ts

### apps/web/src/components/panels/image
- [ ] panels/image/ImagePanel.tsx
- [ ] panels/image/ImageWorkflowEditor.tsx
- [ ] panels/image/imageHistoryFilter.ts
- [ ] panels/image/types.ts
- [ ] panels/image/hooks/useImageDownloads.ts
- [ ] panels/image/hooks/useImageGeneration.ts
- [ ] panels/image/hooks/useImageModels.ts
- [ ] panels/image/hooks/useImageWorkflows.ts
- [ ] panels/image/hooks/useReferenceImage.ts
- [ ] panels/image/parts/generator/ActionCard.tsx
- [ ] panels/image/parts/generator/ImageGeneratorTab.tsx
- [ ] panels/image/parts/generator/ModelSelectCard.tsx
- [ ] panels/image/parts/generator/ParamsPanel.tsx
- [ ] panels/image/parts/generator/PromptCard.tsx
- [ ] panels/image/parts/generator/ReferenceImageCard.tsx
- [ ] panels/image/parts/generator/ResultsGallery.tsx
- [ ] panels/image/parts/generator/WorkflowCard.tsx
- [ ] panels/image/parts/history/HistoryRow.tsx
- [ ] panels/image/parts/history/HistoryToolbar.tsx
- [ ] panels/image/parts/history/ImageHistoryTab.tsx
- [ ] panels/image/parts/history/ResultDetail.tsx
- [ ] panels/image/parts/shared/StarButton.tsx
- [ ] panels/image/parts/templates/ImageTemplateSaveDialog.tsx
- [ ] panels/image/parts/templates/ImageTemplatesTab.tsx
- [ ] panels/image/imageHistoryFilter.test.ts

### apps/web/src/components/panels/video
- [x] panels/video/VideoPanel.tsx
- [x] panels/video/VideoPanel.test.tsx
- [x] panels/video/types.ts
- [x] panels/video/videoHistoryFilter.ts
- [x] panels/video/videoHistoryFilter.test.ts
- [x] panels/video/videoParamsHelpers.ts
- [x] panels/video/videoParamsHelpers.test.ts
- [x] panels/video/videoPromptHelpers.ts
- [x] panels/video/videoPromptHelpers.test.ts
- [x] panels/video/hooks/useLastFrame.ts
- [x] panels/video/hooks/useReferenceImage.ts
- [x] panels/video/hooks/useVideoActions.ts
- [x] panels/video/hooks/useVideoDownloads.ts
- [x] panels/video/hooks/useVideoGeneration.ts
- [x] panels/video/hooks/useVideoHotkeys.ts
- [x] panels/video/hooks/useVideoModels.ts
- [x] panels/video/hooks/useVideoRuntime.ts
- [x] panels/video/hooks/useVideoSaveToStorage.ts
- [x] panels/video/parts/VideoHeader.tsx
- [x] panels/video/parts/generator/ModelSelectCard.tsx
- [x] panels/video/parts/generator/VideoEmptyState.tsx
- [x] panels/video/parts/generator/VideoGeneratingTile.tsx
- [x] panels/video/parts/generator/VideoGeneratorTab.tsx
- [x] panels/video/parts/generator/VideoParamsRail.tsx
- [x] panels/video/parts/generator/VideoPromptComposer.tsx
- [x] panels/video/parts/generator/VideoResultsGrid.tsx
- [x] panels/video/parts/generator/WorkflowCard.tsx
- [x] panels/video/parts/history/HistoryToolbar.tsx
- [x] panels/video/parts/history/VideoHistoryTab.tsx
- [x] panels/video/parts/lightbox/VideoDetails.tsx
- [x] panels/video/parts/lightbox/VideoLightbox.tsx
- [x] panels/video/parts/shared/StarButton.tsx
- [x] panels/video/parts/shared/VideoCard.tsx
- [x] panels/video/parts/templates/VideoTemplateSaveDialog.tsx
- [x] panels/video/parts/templates/VideoTemplatesTab.tsx
- [x] panels/video/parts/templates/applyVideoTemplate.ts
### apps/web/src/components/panels/model3d
- [x] panels/model3d/Model3DPanel.tsx
- [x] panels/model3d/Model3DPanel.test.tsx
- [x] panels/model3d/Model3DViewer.tsx
- [x] panels/model3d/types.ts
- [x] panels/model3d/model3dParamsHelpers.ts
- [x] panels/model3d/model3dParamsHelpers.test.ts
- [x] panels/model3d/model3dPromptHelpers.ts
- [x] panels/model3d/model3dPromptHelpers.test.ts
- [x] panels/model3d/model3dStats.ts
- [x] panels/model3d/model3dStats.test.ts
- [x] panels/model3d/model3dHistoryFilter.ts
- [x] panels/model3d/hooks/useModel3DModels.ts
- [x] panels/model3d/hooks/useModel3DGeneration.ts
- [x] panels/model3d/hooks/useModel3DActions.ts
- [x] panels/model3d/hooks/useModel3DRuntime.ts
- [x] panels/model3d/hooks/useModel3DGeometry.ts
- [x] panels/model3d/hooks/useModel3DThumbnail.ts
- [x] panels/model3d/hooks/useModel3DSaveToStorage.ts
- [x] panels/model3d/hooks/useModel3DDownloads.ts
- [x] panels/model3d/hooks/useModel3DHotkeys.ts
- [x] panels/model3d/hooks/useReferenceImage.ts
- [x] panels/model3d/parts/Model3DHeader.tsx
- [x] panels/model3d/parts/generator/Model3DGeneratorTab.tsx
- [x] panels/model3d/parts/generator/Model3DViewport.tsx
- [x] panels/model3d/parts/generator/Model3DViewportToolbar.tsx
- [x] panels/model3d/parts/generator/Model3DStats.tsx
- [x] panels/model3d/parts/generator/Model3DStrip.tsx
- [x] panels/model3d/parts/generator/Model3DEmptyState.tsx
- [x] panels/model3d/parts/generator/Model3DGeneratingOverlay.tsx
- [x] panels/model3d/parts/generator/Model3DPromptComposer.tsx
- [x] panels/model3d/parts/generator/Model3DParamsRail.tsx
- [x] panels/model3d/parts/generator/Model3DRailSections.tsx
- [x] panels/model3d/parts/generator/Model3DDetailsPanel.tsx
- [x] panels/model3d/parts/generator/ModelSelectCard.tsx
- [x] panels/model3d/parts/generator/WorkflowCard.tsx
- [x] panels/model3d/parts/history/Model3DHistoryTab.tsx
- [x] panels/model3d/parts/history/HistoryToolbar.tsx
- [x] panels/model3d/parts/shared/Model3DCard.tsx
- [x] panels/model3d/parts/shared/Model3DThumb.tsx
- [x] panels/model3d/parts/templates/Model3DTemplatesTab.tsx
- [x] panels/model3d/parts/templates/Model3DTemplateSaveDialog.tsx
- [x] panels/model3d/parts/templates/applyModel3DTemplate.ts

### apps/web/src/components/panels/inbox
- [ ] panels/inbox/ComposeEmailModal.tsx
- [ ] panels/inbox/EmailAccountModal.tsx
- [ ] panels/inbox/InboxPanel.tsx
- [ ] panels/inbox/MessagePreview.tsx
- [ ] panels/inbox/OAuthSignInSection.tsx
- [ ] panels/inbox/hooks/useInboxHotkeys.ts
- [ ] panels/inbox/inboxHelpers.ts
- [ ] panels/inbox/parts/AccountRail.tsx
- [ ] panels/inbox/parts/MessageDetail.tsx
- [ ] panels/inbox/parts/MessageList.tsx
- [ ] panels/inbox/parts/ScheduledEmails.tsx
- [ ] panels/inbox/EmailAccountModal.test.tsx
- [ ] panels/inbox/InboxPanel.test.tsx
- [ ] panels/inbox/inboxHelpers.test.ts

### apps/web/src/components/panels/integrations
- [x] panels/integrations/IntegrationsPanel.tsx — rewritten as a directory over six
  sources; folder split per the pattern; tests added. See `docs/integrations.md`.

### apps/web/src/components/panels/license
- [x] panels/license/LicensePanel.tsx — rewritten to the mock's layout on facts the build can
  prove; folder split per the pattern (`types` / `licenseCatalog` / `licenseHelpers` /
  `hooks/` / `parts/`), tests added, and a small server read (`GET /api/license`) behind it so
  the panel serves the real `LICENSE` rather than a copy. See `docs/license.md`.

### apps/web/src/components/panels/models
- [ ] panels/models/ModelsPanel.tsx
- [ ] panels/models/ModelsPanel.test.tsx

### apps/web/src/components/panels/projects
- [ ] panels/projects/ProjectEditor.tsx
- [ ] panels/projects/ProjectEditorPage.tsx
- [ ] panels/projects/ProjectEditorPanel.tsx
- [ ] panels/projects/ProjectsPanel.tsx
- [ ] panels/projects/hooks/useProjectEditor.ts
- [ ] panels/projects/parts/NodeConfigEditors.tsx
- [ ] panels/projects/parts/PalettePanel.tsx
- [ ] panels/projects/parts/ProjectGraphEditor.tsx
- [ ] panels/projects/parts/ProjectInspectorPanel.tsx
- [ ] panels/projects/parts/SystemHealthPanel.tsx
- [ ] panels/projects/parts/projectShared.tsx

### apps/web/src/components/panels/roles
- [ ] panels/roles/RolesPanel.tsx

### apps/web/src/components/panels/servers
- [x] panels/servers/ServersPanel.tsx
- [x] panels/servers/ServersPanel.test.tsx
- [x] panels/servers/types.ts
- [x] panels/servers/runtimeCatalog.ts
- [x] panels/servers/runtimeCatalog.test.ts
- [x] panels/servers/serversHelpers.ts
- [x] panels/servers/serversHelpers.test.ts
- [x] panels/servers/serverEditorHelpers.ts
- [x] panels/servers/serverEditorHelpers.test.ts
- [x] panels/servers/hooks/useServerSources.ts
- [x] panels/servers/hooks/useServerActions.ts
- [x] panels/servers/hooks/useServerDraft.ts
- [x] panels/servers/hooks/useRuntimeLogs.ts
- [x] panels/servers/hooks/useServersHotkeys.ts
- [x] panels/servers/parts/ServersHeader.tsx
- [x] panels/servers/parts/ServerKpiRow.tsx
- [x] panels/servers/parts/ServerHardwareRow.tsx
- [x] panels/servers/parts/ServerTabs.tsx
- [x] panels/servers/parts/DiscoveryDialog.tsx
- [x] panels/servers/parts/runtimes/ServerFilterBar.tsx
- [x] panels/servers/parts/runtimes/ServerGrid.tsx
- [x] panels/servers/parts/runtimes/ServerCard.tsx
- [x] panels/servers/parts/dependencies/ServerDependencyView.tsx
- [x] panels/servers/parts/activity/ServerActivityView.tsx
- [x] panels/servers/parts/lightbox/ServerLightbox.tsx
- [x] panels/servers/parts/lightbox/ServerLogsTab.tsx
- [x] panels/servers/parts/lightbox/ServerConfigureTab.tsx
- [x] panels/servers/parts/shared/ServerBadges.tsx
- [x] panels/servers/parts/shared/buttons.ts

### apps/web/src/components/panels/settings
- [x] panels/settings/SettingsPanel.tsx
- [x] panels/settings/settingsHelpers.ts
- [x] panels/settings/settingsCatalog.ts
- [x] panels/settings/types.ts
- [x] panels/settings/hooks/**
- [x] panels/settings/parts/**
- [x] panels/settings/SettingsPanel.test.tsx
- [x] panels/settings/settingsHelpers.test.ts

### apps/web/src/components/panels/shared
- [ ] panels/shared/GraphEditor.tsx
- [ ] panels/shared/ProviderSelect.tsx

### apps/web/src/components/panels/skills
- [ ] panels/skills/SkillsPanel.tsx

### apps/web/src/components/panels/storage
- [ ] panels/storage/StoragePanel.tsx

### apps/web/src/components/panels/tasks
- [ ] panels/tasks/TasksPanel.tsx

### apps/web/src/components/panels/users
- [x] panels/users/UsersPanel.tsx — redesigned into the five-tab console (Members · Roles &
  permissions · Organizations · Security · Audit log) on the mock in
  `docs/redesign/LoFi AI Studio · Users redesign.html`, under
  `docs/panel-refactor-pattern.md`. The panel is now `UsersPanel.tsx` + `types.ts` +
  `usersCatalog.ts` + `usersHelpers.ts` + `usersEditorHelpers.ts` + `auditHelpers.ts` +
  `hooks/` + `parts/`, the `workers` and org-`settings` tabs are retired (an empty
  placeholder, and a form the organization dialog owns), and `parts/RolesTab.tsx` is the
  new `parts/roles/RolesMatrix.tsx`. See `docs/users.md` for the domain and the
  mock-to-reality mapping.
- **Server work behind it:** a stored, enforced security policy (`/api/security` +
  `services/auth/securityPolicy.ts`), the two admin guards (`userWriteGuards.ts`, wired
  through `createCrudRoutes`'s new `guard`/`prepare` seams), per-user and studio-wide
  session reads, a whole-membership read, and the auth audit rows.
- **Found on the way:** `resolveSecurityPolicy` returned the shared defaults array **by
  reference**, so one caller pushing a domain mutated the default for every later call —
  caught by the module's own test.

### apps/web/src/components/panels/workflows
- [ ] panels/workflows/TriggersView.tsx
- [ ] panels/workflows/VersionsView.tsx
- [ ] panels/workflows/WorkflowListsView.tsx
- [ ] panels/workflows/WorkflowRunsView.tsx
- [ ] panels/workflows/WorkflowsPanel.tsx
- [ ] panels/workflows/palette.tsx
- [ ] panels/workflows/workflowHelpers.ts
- [ ] panels/workflows/parts/InspectorPanel.tsx
- [ ] panels/workflows/parts/PalettePanel.tsx
- [ ] panels/workflows/parts/PaletteSection.tsx
- [ ] panels/workflows/parts/WorkflowEditorView.tsx
- [ ] panels/workflows/parts/nodeConfigEditors.tsx
- [ ] panels/workflows/workflowHelpers.test.ts

### apps/web/src/components/shared
- [ ] shared/ExecutionModeToggle.tsx
- [ ] shared/ModelSelector.tsx
- [ ] shared/index.ts

### apps/web/src/components/ui
- [ ] ui/avatar.tsx
- [ ] ui/button.tsx
- [ ] ui/dialog.tsx
- [ ] ui/error-boundary.tsx
- [ ] ui/feedback.tsx
- [ ] ui/field.tsx
- [ ] ui/hooks.ts
- [ ] ui/index.ts
- [ ] ui/popover.tsx
- [ ] ui/reaction-bar.tsx
- [ ] ui/spinner.tsx
- [ ] ui/tool-call-indicator.tsx
- [ ] ui/avatar.test.tsx
- [ ] ui/error-boundary.test.tsx
- [ ] ui/feedback.test.tsx
- [ ] ui/hooks.test.tsx
- [ ] ui/spinner.test.tsx

### apps/web/src/lib
- [x] lib/api.ts
- [ ] lib/authToken.ts
- [ ] lib/emailAttachments.ts
- [ ] lib/emailThreadParser.ts
- [ ] lib/format.ts
- [ ] lib/htmlSanitizer.ts
- [ ] lib/languageIds.ts
- [ ] lib/storage.ts
- [ ] lib/syntax.ts
- [ ] lib/utils.ts
- [ ] lib/editor/languages.ts
- [ ] lib/editor/theme.ts
- [ ] lib/editor/useIsDark.ts
- [ ] lib/groupChat/roomConfig.ts
- [ ] lib/api.test.ts
- [ ] lib/emailAttachments.test.ts
- [ ] lib/htmlSanitizer.test.ts
- [ ] lib/storage.test.ts
- [ ] lib/editor/languages.test.ts
- [ ] lib/groupChat/roomConfig.test.ts

### apps/web/src/lib/services
- [ ] services/activityExport.ts
- [ ] services/audioService.ts
- [ ] services/authService.ts
- [ ] services/chatService.ts
- [ ] services/downloadEvents.ts
- [ ] services/groupChatService.ts
- [ ] services/imageService.ts
- [ ] services/model3dService.ts
- [ ] services/videoService.ts
- [ ] services/audioService.test.ts
- [ ] services/chatService.test.ts
- [ ] services/groupChatService.test.ts
- [ ] services/imageService.test.ts

### apps/web/src/stores
- [x] stores/index.ts
- [ ] stores/appStore.ts
- [ ] stores/audioStore.ts
- [ ] stores/authStore.ts
- [ ] stores/chatStore.ts
- [ ] stores/codeStore.ts
- [ ] stores/groupChatStore.ts
- [ ] stores/imageStore.ts
- [ ] stores/inboxStore.ts
- [ ] stores/model3dStore.ts
- [ ] stores/modelStore.ts
- [ ] stores/orchestrationStore.ts
- [ ] stores/orchestrationUi.ts
- [ ] stores/runtimeStore.ts
- [x] stores/settingsStore.ts
- [ ] stores/storageStore.ts
- [ ] stores/videoStore.ts
- [ ] stores/authStore.test.ts
- [ ] stores/chatStore.test.ts
- [ ] stores/codeStore.test.ts
- [ ] stores/groupChatStore.test.ts
- [ ] stores/imageStore.test.ts
- [ ] stores/model3dStore.test.ts
- [ ] stores/modelStore.test.ts
- [ ] stores/videoStore.test.ts

### apps/web/src/stores/shared
- [ ] shared/cappedHistory.ts
- [ ] shared/galleryView.ts
- [ ] shared/index.ts
- [ ] shared/promptTemplates.ts
- [ ] shared/reactions.ts
- [ ] shared/savedConfigs.ts
- [ ] shared/starredItems.ts
- [ ] shared/storageKeys.ts
- [ ] shared/streaming.ts
- [ ] shared/tagging.ts
- [ ] shared/testStorage.ts
- [ ] shared/chatSlices.test.ts
- [ ] shared/gallerySlices.test.ts
- [ ] shared/persistenceSlices.test.ts

### apps/web/src/test
- [ ] test/setup.ts
- [ ] test/utils.ts

## packages/shared/src/types/*

### types/index.ts
- **Purpose**: Barrel re-exporting all domain type files.
- **Patterns**: `export *` barrel; `.js` extensions (NodeNext).
- **Quality**: Clean and complete. Duplicates the re-export chain: `types.ts` (src root) → `types/index.ts` → `src/index.ts` — 3 barrel layers re-exporting the same set.
- **Duplication**: `packages/shared/src/types.ts` (1 line) → `types/index.ts` → `src/index.ts`.
- **Preserve**: single import surface.

### types/modality.ts
- **Purpose**: Core `Modality`, `ExecutionMode`, `CloudProvider`, `RuntimeType`, `ProviderId` unions + descriptors.
- **Patterns**: string-literal unions; JSDoc block comments; section banner comments.
- **Quality**: Good, well-documented. `CloudProviderConfig` (line 36) defined here while display metadata (`CLOUD_PROVIDERS`) and `RUNTIME_LABELS` live in `src/index.ts` — config + labels split across two files.
- **Preserve**: `ProviderId = RuntimeType | CloudProvider` unification.

### types/models.ts
- **Purpose**: `Model` discriminated union per modality + cloud catalog types.
- **Patterns**: discriminated union on `modality`; `BaseModel`.
- **Quality**: line 19 uses inline `import('./downloads.js').ModelSource` type import instead of a top-level import (inconsistent with lines 5-6).
- **Preserve**: discriminated union structure.

### types/params.ts
- **Purpose**: Generation parameter interfaces per modality + `AudioDevice` union.
- **Quality**: Clean, well-documented. `workflowId` field repeated across image/video/3d params with near-identical JSDoc.
- **Preserve**: JSDoc clarity.

### types/chat.ts
- **Purpose**: Chat + group chat types.
- **Patterns**: interfaces with optional fields.
- **Quality**: `AgentCapabilities` import at the **bottom** (line 169) instead of top. Timestamp typing inconsistent: `ChatMessage.timestamp: Date` (27) vs `ChatSession.createdAt: string` (52); `GroupChatMessage.timestamp: Date` (73) vs `GroupChatRoom.createdAt: Date` (111).
- **Duplication**: `GroupChatAgentInfo` (116) duplicates most of `Agent` from `agents.ts`.
- **Preserve**: field documentation for group-chat modes.

### types/api.ts
- **Purpose**: `ApiResponse<T>` envelope + OpenAI-compatible "Studio" request/response types.
- **Patterns**: loose typing (`any`, `Record<string, any>`, index signatures) in `StudioResponse*` (lines 50, 76, 104, 119, 123-124).
- **Quality**: `ApiResponse` fine. `Studio*` block heavily `any`-typed; drift from `responseConverters.ts` invisible to compiler.
- **Preserve**: `ApiResponse<T>` envelope (used by `lib/api.ts`).

### types/auth.ts
- **Purpose**: Role union, session, auth status/request/response types.
- **Quality**: Clean, well-documented. `Role` union (7) duplicated in `users.ts`, `organizations.ts`, `projects.ts` (4 definitions of same role set).
- **Preserve**: security-oriented JSDoc.

### types/agents.ts
- **Quality**: Clean. `AgentCapabilities` imported by `chat.ts`. `createdAt/updatedAt` strings.
- **Duplication**: mirrored by `GroupChatAgentInfo` in `chat.ts`.

### types/skills.ts
- **Quality**: Clean. String timestamps.

### types/workflows.ts
- **Quality**: `WorkflowVersion` has both `version: number` (89) and `versionNumber?: number` (90) — redundant.
- **Duplication**: same `version`/`versionNumber?` redundancy in `projects.ts`.

### types/tasks.ts, integrations.ts, webhooks.ts, dashboard.ts
- **Quality**: Small, clean.

### types/projects.ts
- **Quality**: `ProjectVersion` (130) duplicates `version`+`versionNumber?` pattern. Many one-off config interfaces are largely speculative (project editor partially built). `ProjectMember.role` re-defines role union.

### types/downloads.ts
- **Quality**: Clean, well-documented. `ModelStatusState` (77) duplicates `ModelStatus` in `models.ts` (8) — same set, different order.
- **Duplication**: `ModelStatusState` vs `ModelStatus`.


## packages/shared tests
### emailProviders.test.ts
- **Purpose**: Unit tests for provider sign-in policy (`emailSignInOptions` etc.).
- **Quality**: Good coverage of policy matrix. Slightly over-coupled to current build flag (guards Google expectation on `EMAIL_OAUTH_DEVICE_CODE_SUPPORT.google`). Imports use extension-less `./emailProviders` (bundler-style) unlike source which uses `.js` — **inconsistent import style vs source**.
- **Preserve**: the invariant tests (line 67-82).

### responseConverters.test.ts
- **Purpose**: Unit tests for `responseConverters.ts`.
- **Quality**: Covers only a few converters (chat/image/video/responseOutputText/responseImages). `audioSpeechToRequest`/`model3DToResponseRequest`/`responseModel3D`/`responseVideo`/`completionToResponseRequest` untested. Extension-less imports (same style as source here — both use extension-less in test; but `responseConverters.ts` source imports use `.js`).

## apps/server/src (root)
### db/index.ts
- **Purpose**: JSON-file "database" (`~/.lofiaistudio/lofiaistudio.json`) + `dbOperations`.
- **Patterns**: synchronous `readFileSync`/`writeFileSync`; module-level side effects (mkdir on import, line 12); `Record<string, unknown>` everywhere.
- **Quality**:
  - All collections are `Record<string, unknown>[]` (lines 19-45) even though typed entities exist in `@lofiaistudio/shared` — the persistence layer is fully untyped; casts at boundaries.
  - **Two competing APIs**: legacy-specific methods (`getJobs`/`addJob`/`updateJob`, `getChatSessions`/`addChatSession`, `getChatMessages`/`addChatMessage`, `getRuntimeConnection`/`setRuntimeConnection`, `addUsageLog`/`getUsageLog`) AND generic `getCollection`/`setCollection`/`addToCollection`/`updateInCollection`/`deleteFromCollection`. Duplicated responsibilities.
  - `deleteFromCollection` does `db[name] = filtered as never` (line 549) — odd cast.
  - `loadDatabase` swallows parse errors (line 111-113) — a corrupted file silently resets to empty.
  - Every mutation calls `saveDatabase` (blocking full-file write). No debounce/batching.
  - `saveDatabase` swallows write errors (line 120 catch) — silent data loss.
- **Preserve**: generic collection CRUD is the right shape to standardize on.

### agentChatTools.ts
- **Purpose**: Re-export barrel for `agentTools/*`.
- **Quality**: 5 lines, pure re-exports. Likely a legacy import surface kept for compatibility — verify whether anything still imports it (it is imported by `groupChatOrchestrator.ts` line 10, so still live).

### costEstimates.ts
- **Purpose**: Hardcoded cloud pricing + cost estimation helpers.
- **Patterns**: static lookup tables.
- **Quality**: `ProviderKey`/`ModelKey` are `string` aliases (lines 47-48) — weak typing. Only openai/anthropic/deepseek priced. `estimateWorkflowCost` uses "1 token ≈ 4 chars" and hardcoded `inputTokens = 100` (line 108) — rough heuristics. Prices will silently rot.
- **Preserve**: `CostEstimate` shape.

### groupChatOrchestrator.ts
- **Purpose**: Server-side group-chat orchestration (round-robin + judge-jury), streams via WS.
- **Patterns**: single large class (~612 lines); constructor-clamped options; private `emit*` methods that `try/catch`-swallow WS send failures.
- **Quality**:
  - Directly depends on `OllamaAdapter` (line 9, 44) rather than the adapter registry — group chat is Ollama-only (cloud agents not supported here).
  - `runAgentToolChat` imported from legacy barrel `agentChatTools.ts` (line 10).
  - Hardcoded `LOFIAI_API_SELF_ORIGIN ?? 'http://127.0.0.1:3001'` (line 502) — duplicated with `httpSkillExecutor.ts` resolveSkillFetchUrl (line 11).
  - Judge/jury logic is well-extracted into `groupChat/judgeDecision.ts` (good separation).
- **Preserve**: clean separation of judge decision logic; AbortSignal support.

### httpSkillExecutor.ts
- **Purpose**: Execute one HTTP skill request (merge params, template endpoint, fetch).
- **Quality**:
  - Dynamic import of `@lofiaistudio/shared` inside function (line 25) to dodge test resolution — smell; inconsistent with normal static imports.
  - `LOFIAI_API_SELF_ORIGIN ?? http://127.0.0.1:PORT` (line 11) duplicated with `groupChatOrchestrator.ts:502`.
  - Reddit-specific User-Agent special-case (line 49-51) hardcoded.

### db/index.ts (continued — seeds & migrations)
- **Seed data lives in db**: JAYNE agent (line 129-157), default reddit skills (164-216), "Daily Shorts Pipeline" workflow (218+), `createLoFiAIStudioProject` seed import (line 5). Seeds belong in `seed/` (which exists and already holds `lofiaistudio-project.ts`), not the db layer — JAYNE + reddit skills + daily-shorts are inline here.
- **Migrations inline**: `initializeDatabase` performs sequential migrations (capabilities backfill 373-410, workflow category backfill 412-419, project backfill 421-436) with a `saveDatabase` after each step. No versioning scheme; ad-hoc "if field missing" checks.
- `defaultSettings.outputDir` referenced (line 441) — defined earlier in the file (not shown). Confirm where `DEFAULT_CAPABILITIES` lives.

## apps/server/src/adapters
### adapters/base.ts
- **Purpose**: `RuntimeAdapter` base interface + modality sub-interfaces (`TextAdapter`/`ImageAdapter`/`AudioAdapter`/`VideoAdapter`/`Model3DAdapter`) + `BaseRuntimeAdapter` abstract class.
- **Patterns**: abstract base class; `fetchJson`/`streamResponse` HTTP helpers; model-status listener Set.
- **Quality**:
  - Trailing whitespace in the import block (lines 1-12) — trivial.
  - `streamResponse` (229) is OpenAI-SSE-specific (`data: ` lines, `[DONE]`, `parsed.message.content`) — couples the "base" adapter to one streaming wire format.
  - Audio adapter return shapes `{ text, duration }` / `{ audioFile, duration }` (85-96) but `responses.ts` hardcodes `duration: 0` instead of using the returned duration.
- **Preserve**: single `BaseRuntimeAdapter` + per-modality interface split is clean and worth keeping.

### adapters/index.ts
### adapters/ollama.ts
- **Purpose**: `OllamaAdapter` (TextAdapter) — text chat/completion over Ollama's `/api/tags`, `/api/chat`, `/api/generate`.
- **Quality**:
  - **Duplicated streaming loop**: the line-splitting `JSON.parse` streaming logic in `chat` (288-314) and `streamGenerate` (358-401) is nearly identical (both `chunk.split('\n')` + parse + accumulate + `onToken`). Should be one helper (also parallels `BaseRuntimeAdapter.streamResponse`).
  - `contextLength: undefined` hardcoded (131) — dead field.
  - Trailing-whitespace import block (1-8).
  - `chat`/`complete` build `options` with many `undefined` values (329-337) — harmless but noisy; no param filtering.
- **Preserve**: native Ollama tool-call message shape (`OllamaChatApiMessage`).

### adapters/comfyui.ts
- **Purpose**: `ComfyUIAdapter` — implements Image + Video + Model3D over ComfyUI's `/prompt`/`/history`/`/upload/image`.
- **Patterns**: polling `waitForCompletion` (1s interval, maxAttempts); workflow library + default workflows + output-persist services.
- **Quality**:
  - **Largest file** (~1286 lines). Cohesion is low: connection, model discovery (loader probing), image/video/3D generation, upload, polling, asset URL building all in one class.
  - `ComfyVideoParams` (115-122) redundantly redeclares fields already on `VideoGenerationParams` (steps/cfgScale/sampler/scheduler/width/height).
  - `waitForCompletion` swallows history-fetch errors and keeps polling (1272-1274) — reasonable, but combined with fixed 1s delay no backoff.
### adapters/llamaCpp.ts
- **Purpose**: Built-in GGUF text engine via lazy `node-llama-cpp`; serialized lifecycle, idle watchdogs, reasoning-segment streaming.
- **Quality**: Very large (~1153 lines) but the best-documented adapter in the repo — extensive rationale for watchdogs/serialization/streaming. High engineering quality but a single giant class (cohesion issue). Env-tunable timeouts (`TEXT_GEN_TIMEOUT_MS`, etc.). Lazy native import is a good pattern.
- **Preserve**: watchdog + serialization + reasoning streaming approach; the documentation style.

### adapters/transformers.ts
- **Purpose**: Built-in ONNX audio engine (STT/TTS) via lazy `@huggingface/transformers`.
- **Quality**: Clean, well-documented. Device normalization (`nodeDevices`/`defaultDevice`/`normalizeDevice`) with graceful CPU fallback. Reuses `wav.ts` helpers (good). `synthesize` uses resampling for speed (naive but documented).
- **Preserve**: device fallback behavior; reuse of wav helpers.

### adapters/unsloth.ts
- **Purpose**: `UnslothAdapter` (Text + Image + Video + Audio) over Unsloth Desktop's OpenAI-compatible + studio surfaces.
- **Quality**: Large (~957 lines), multi-modality. Has internal `requestJson`/`failureMessage`/`authHeaders`/`authedFetch`/`assertResidentModel` helpers — some (auth header, error message formatting) duplicate patterns in the cloud adapters. Produced media persisted via services (good).
- **Preserve**: `assertResidentModel` guard (correctness); gallery archiving.

### adapters/cloud/index.ts
- **Purpose**: `CloudAdapter` interface + `CloudAdapterRegistry` + factory.
## apps/server/src/agentTools
### constants.ts
- **Purpose**: Agent tool name constants + mutation-tool set.
- **Quality**: **Mojibake/encoding corruption**: line 4 `search resultsâ€"use tools` — the em-dash `—` was saved as `â€"` (UTF-8 misdecode). Same corruption appears in `runner.ts` comments (`â"€â"€`). Also `TOOL_SYSTEM_HINT` has a literal `â€”` (line 4) instead of `—`.

### runner.ts
- **Purpose**: `runAgentToolChat` — multi-round Ollama tool-calling loop (skills/workflows/management/project tools).
- **Quality**:
  - Line 60 `const cleanHint = TOOL_SYSTEM_HINT;` is a pointless rename (no-op).
  - Mojibake in comments (73, 247).
  - Tool dispatch is a 3-way if/else (management → skill → workflow) with duplicated `typeof out === 'string' ? out : JSON.stringify(out)` (199, 209, 225).
  - Hallucination-verification regex (252-256) is heuristic and English-specific.
- **Preserve**: the DB-verified final check (snapshot-diff) is a thoughtful guard.

### utils.ts
- **Purpose**: `normalizeQuery`, `findSkillByIdOrName`, `extractQuotedName`, `chunkTextForStream`.
- **Quality**: Clean, small, pure. `extractQuotedName` regex handles curly/straight quotes.
- **Duplication**: `findSkillByIdOrName`'s id/name-lookup pattern is re-implemented inline in `managementTools.ts` (e.g. lines 30-34, 386-395).

### managementTools.ts
- **Purpose**: Skill CRUD management tools + regex-based user-intent pre-processing.
- **Quality**: Large (~415 lines). Mixes two concerns: regex intent detection (`handleUserMgmtIntent`) AND Ollama tool definitions (`buildManagementTools`). `(updates as any)` with eslint-disable (343-344). Regex-based "delete/create/update skill X" parsing is brittle. Skill-by-id/name lookup logic duplicated inline (see utils duplication).
- **Duplication**: `handleUserMgmtIntent` delete logic overlaps `buildManagementTools`'s delete handler.

### skillTools.ts
- **Purpose**: Build Ollama tools from skills + invoke them.
- **Quality**: `invokeSkillForAgentChat`'s `executionType === 'workflow'` branch (61-75) **duplicates** `invokeWorkflowForAgentChat` in `workflowTools.ts` (same fetch to `/api/workflows/:id/run`).

### workflowTools.ts
- **Purpose**: Build Ollama tools from workflows + invoke them.
- **Quality**: `buildWorkflowToolParameters` reads `dbOperations` directly (line 11) inside a pure-ish builder — couples tool building to DB state.
- **Duplication**: workflow-run fetch duplicated in `skillTools.ts` (61-75).

### projectTools.ts
- **Purpose**: Project-management tools for the LoFi AI Studio reference project.
- **Quality**: Own `generateId()` (13-18) — a 4th UUID generator (also in shared `converters.ts`, and elsewhere). Project lookup by `lsProjectId` repeated in every handler. Well-structured tool/handler map.
- **Duplication**: `generateId` duplicated across files.

## apps/server/src/groupChat
### judgeDecision.ts
- **Purpose**: Pure Judge & Jury decision functions (prompt building, directive parse, fallback).
- **Quality**: Clean, pure (no I/O), well-documented, unit-testable. Re-exports clamp helpers from shared. Good example.
- **Preserve**: as-is.

## apps/server/src/scheduler
### cronParser.ts
- **Purpose**: "cron" → next run time.
- **Quality**: Not a real cron parser — handles only `*/N` (minute field) and `M H` numeric forms; everything else silently falls back to "+30 min" (line 7). Misleading name given the UI implies full cron. No tests found.
- **Risk**: users entering valid 5-field crons (day-of-week, day-of-month) get a silent 30-min fallback.

### scheduler/index.ts
- **Purpose**: Task scheduler — polls every 60s, POSTs to its own `/api/tasks/:id/run`.
- **Quality**: Hardcodes `http://127.0.0.1:${port}` (19) — duplicates the self-origin pattern (httpSkillExecutor, groupChatOrchestrator). Runs due tasks by calling its own HTTP API (odd but works). No error backoff.
- **Preserve**: returns a stop function (clean shutdown).

### scheduler/emailScheduler.ts
- **Purpose**: "Send later" email ticker.
- **Quality**: Clean, well-commented (explains why separated from task scheduler), unref'd timer. Good.
- **Preserve**: as-is.

## apps/server/src/seed
### lofiaistudio-project.ts
- **Purpose**: Seed the self-referential "LoFi AI Studio" project graph.
- **Quality**: Clean, data-only, well-organized. `dbType: 'sqlite'` in the DB node config (line 80) is inaccurate (it's actually JSON) — a seed-data inaccuracy.
- **Preserve**: as-is.
## apps/server/src/routes/api
> **Convention note**: the `createXxxRouter(deps)` factory + `createApiRouteHelpers`
> (respond/fail/addActivity/createCrudRoutes) is the consistent, post-refactor route
> pattern. Well-scoped deps objects. Worth standardizing on.

### context.ts
- **Purpose**: Shared route helpers + `ApiRouterContext` type.
- **Quality**: Clean. `createCrudRoutes` (97) is a generic CRUD factory that writes activity events. Body validation is `as T` casts (113, 128) — no schema validation. `addActivity` constructs a partial event (only a subset of `ActivityEvent` fields).
- **Preserve**: `respond`/`fail` envelope + generic CRUD factory.

### authMiddleware.ts
- **Purpose**: Bearer-token extraction, `requireAuth`, `requireRole`.
- **Quality**: Clean. Uses `(req as AuthenticatedRequest)` casts. Returns `{ success:false, error }` envelopes directly instead of a shared `fail` helper (32, 39, 53, 57) — minor inconsistency.
- **Preserve**: as-is.

### responses.ts / runtimes.ts
- **Purpose**: Thin routers delegating to `runStudioResponse` / registry status.
- **Quality**: Clean, consistent with the factory pattern. Good.

### models.ts
- **Purpose**: Model load/unload, catalog, downloads, local-file management.
- **Quality**: `adapterRegistry.get(req.params.runtime as never)` (34, 48) — `as never` cast is a smell (should be `as RuntimeType`). Route ordering dependency documented (param `/:modality` must be last). `pause/resume/cancel` return 409 on failure but no try/catch (122-135).
### api/text.ts, image.ts, model3d.ts
- **Purpose**: Generation routes (text chat/complete; image/3D to/from variants).
- **Patterns**: `loadShared: () => Promise<any>` injected seam (dynamic import of shared converters), then `runStudioResponse`.
- **Quality**:
  - `loadShared` `any` return + dynamic import is a test seam that leaks into production route signatures (text.ts 19, image.ts 21, model3d.ts 19). Static imports would be cleaner; the "avoid module resolution in tests" rationale should be handled by test config instead.
  - text.ts `provider` override mutates the shared-built request (`request.provider = provider`, line 40/73) — mutating a converter result.
- **Duplication**: the workflow-CRUD block (GET `/workflows`, POST, DELETE) is copy-pasted near-identically across image.ts (32-71), video.ts (33-72), model3d.ts (30-69).

### api/video.ts
- **Purpose**: Video generation routes.
- **Quality**: Uses `resolveVideoModel` + direct adapter call (NOT `runStudioResponse`) — so video has **no cloud-provider path**, unlike image/3D/text. Inconsistent generation routing.
- **Duplication**: same workflow-CRUD block as image/model3d.

### api/audio.ts
- **Purpose**: `/audio/transcribe`, `/audio/synthesize` + legacy `/stt`, `/tts`.
- **Quality**: `audioModelNotFoundMessage` (32-48) is a thoughtful, well-documented UX helper. Legacy `/stt` (approx 193-247) and `/tts` (250-303) **duplicate** the full resolve/validate/call/activity flow of the modern endpoints.
### api/auth.ts
- **Purpose**: `/auth/status|register|login|logout|me|password`.
- **Quality**: Defines its **own** `respond`/`fail` (37-43) duplicating `createApiRouteHelpers`. `toPublicUser` (24) whitelists `PUBLIC_USER_FIELDS` to strip `passwordHash` — good (addresses the leak risk in `User`). Solid validation (email regex, password length). First-register flips `auth.enabled` (108).
- **Preserve**: `toPublicUser` whitelist approach.

### api/users.ts, agents.ts, skills.ts
- **Purpose**: Thin CRUD routers.
- **Quality**: Clean — each is a one-liner over `createCrudRoutes<X>('/', 'x')`. The intended target pattern.
- **Preserve**: this minimal form.

### api/organizations.ts
- **Purpose**: Org + member CRUD.
- **Quality**: **Hand-rolled** CRUD (not `createCrudRoutes`), own `respond`/`fail` (19-25), uses `any`/`Record<string, unknown>` instead of `Organization` type. Inconsistent with `users.ts`/`agents.ts` which use the generic factory.

### api/activity.ts
- **Quality**: Clean filtering; clamps `limit` (55). Good.

### api/dashboard.ts
- **Quality**: Clean `Promise.all` aggregation. Good.

### api/tasks.ts, projects.ts, integrations.ts, webhooks.ts
- **Quality**: Clean, use `createCrudRoutes` + a single extra endpoint. webhooks `runWorkflow(...).catch(...)` fire-and-forget (42) is intentional. Good.
- **Preserve**: minimal factory + `createCrudRoutes` form.

### api/workflows.ts
- **Quality**: **Local `WorkflowVersion` interface** (28-39) duplicates the shared one in `types/workflows.ts` (which has the redundant `version`+`versionNumber`). Uses only `versionNumber` here. Version CRUD + restore is clean.
- **Duplication**: `WorkflowVersion` type; version-restore logic conceptually mirrors project-version restore (if any).

### api/workflowComfyUI.ts
- **Purpose**: Build a ComfyUI-format manifest + parameter list from a stored workflow.
- **Quality**: **Looks half-finished**: comment "Load from DB via adapterRegistry would go here" (24); falls back to `fetch('/api/workflows/'+id)` — a **relative** fetch (30) that has no origin in Node and would throw; the `req.locals.workflow` path is never populated. `nodeInputMap` (44-59) duplicates ComfyUI node-type knowledge also present in shared `converters.ts` (`COMFYUI_TYPE_MAP`).
- **Risk**: mounted as a **second** `/workflows` router in `api.ts` (line 69) alongside `createWorkflowsRouter` from `registerApiRoutes` — two routers on the same prefix (confusing but paths differ).
- **Confidence**: likely dead/incomplete code (medium).

### api/workflowRunner.ts
- **Purpose**: Workflow execution engine (`runWorkflow`) — topo-sort, context building, node dispatch, cost estimate.
- **Quality**: Large core. `getAudioModel`/`getVideoModel` (435-463) **duplicate** `modelResolver.ts`'s `resolveAudioModel`/`resolveVideoModel` but with weaker checks (no modality/type filter). `topologicalSort` uses `queue.shift()` (O(n²) but fine at this scale). Cost estimation is heuristic.
- **Duplication**: model resolution vs `modelResolver.ts`.

### api/storage.ts
- **Purpose**: Storage browser (list/read/delete/upload/mkdir) across 3 sources.
## apps/server/src/services/auth
### index.ts / password.ts / sessions.ts / state.ts
- **Purpose**: Password hashing, session mgmt, auth enable flag.
- **Quality**:
  - `password.ts` JSDoc is **internally inconsistent**: header says "N=2^15" (line 10) but the code comment says "N=2^14" (15) and `N = 16384` (2^14). Doc drift, not a functional bug.
  - Sessions are clean and well-documented (SHA-256 token hash, 30-day TTL, sliding expiry).
  - `touchSession` does a full JSON rewrite per request (via `updateInCollection` → `saveDatabase`) — every authed request rewrites the whole DB file.
- **Preserve**: token-hash-at-rest approach; scrypt with timing-safe compare.

## apps/server/src/services
### cloudKeys.ts
- **Purpose**: Encrypt/decrypt cloud API keys at rest.
- **Quality**: **SECURITY — CRITICAL**: the "encryption" is XOR with a keystream derived *only* from `ENCRYPTION_KEY`, which **defaults to a hardcoded public string** (`'lofiaistudio-default-key-change-in-production'`, line 9). The generated `iv` (line 12) is **never used** in the keystream — it's only prepended for storage. Result: keys are reversible with a known constant (the comment itself says "not true encryption"). Anyone with the JSON store (or who knows the default) can recover all stored API keys. Should use AES-256-GCM via a `KeyProvider` (env override → OS keychain via `@napi-rs/keyring` → `0600` file) with versioned ciphertext.
- **Preserve**: the intent to keep plaintext out of the DB; the encrypt/decrypt function signature.

### cloudProviderRegistry.ts / cloudModelCatalog.ts
- **Quality**: Clean. Stable singleton + in-place `replaceAll`; TTL cache + curated fallback. Good.
- **Preserve**: as-is.

### outputMimeTypes.ts / comfyuiPaths.ts / unslothPaths.ts
- **Quality**: Clean single-source-of-truth modules; well-documented path probing. `comfyuiPaths.ts` re-exports `dirname` (56) and `unslothPaths.ts` re-exports it too (44) — a smell (re-exporting node built-ins from a domain module).
- **Preserve**: the "single source of truth" pattern for 3D MIME + dir resolution.

### audioOutputs.ts, imageOutputs.ts, model3dOutputs.ts, videoOutputs.ts, comfyOutputs.ts, comfyDefaultWorkflows.ts, comfyWorkflowLibrary.ts, modelDownloadManager.ts
- (to read)

## apps/server/src/services/email/*
- (to read)

## apps/server/src/websocket/*
- (to read)
### services/audioOutputs.ts, imageOutputs.ts, model3dOutputs.ts, videoOutputs.ts
- **Purpose**: Archive runtime-produced media into `~/.lofiaistudio/outputs/<kind>/<ts>-<seed>/`.
- **Quality**: **Strong duplication cluster**: `STUDIO_OUTPUT_URL_PREFIX`, `studioOutputsDir()`, `timestampSlug()`, and (image/model3d/video) `filenameFor()` are copy-pasted across all four with only the folder + extension set differing. The files even say "Mirrors imageOutputs.ts" in comments. One `persistOutputs(urls, { kind, extensions, fallbackExt })` helper would collapse these.
- **Preserve**: best-effort archival (fall back to source URL on copy failure); injectable `fetchImpl`/`now` for tests.

### services/comfyOutputs.ts
- **Quality**: Clean single-purpose classifier (image vs video vs 3D by extension). Good.
- **Preserve**: as-is.

### services/comfyDefaultWorkflows.ts
- **Quality**: Bundled default workflow JSON (3D Hunyuan3D, SDXL image, Wan video). Data-only, well-documented.

### services/comfyWorkflowLibrary.ts
- **Quality**: Large but clean; API/UI format detection + conversion; Studio vs ComfyUI-native sources; `pathForId` traversal guard (502-511). Singleton export.
- **Preserve**: traversal guard + format detection.

## apps/server/src/websocket
### index.ts
- **Purpose**: `/ws` server — chat + group_chat dispatch, model_status broadcast, download replay, auth gate.
- **Quality**: Clean. `resolveChatTarget` resolution order well-documented. `asChatCapable` narrows by duck-typing `chat`. Auth gate via `isAuthEnabled` + `getSessionByToken`. Good.
- **Preserve**: resolution order + AbortController wiring on socket close.

### chatHandler.ts
- **Purpose**: Streaming chat handler; agent tool-calling loop fallback.
- **Quality**: `ChatCapableAdapter` contract (chat + signal). **Duplication**: `LOFIAI_API_SELF_ORIGIN ?? http://127.0.0.1:${port}` (51) — 4th copy of the self-origin pattern (also httpSkillExecutor, groupChatOrchestrator, scheduler).
## apps/server/src/services/email/*
> Overall: the email module is the most mature, best-documented, most-tested part of the server. Heavy explanatory comments and a deliberate `imapflow`-over-`node-imap` migration. Worth using as the documentation/quality benchmark.

### index.ts
- **Quality**: Clean barrel. Re-exports `SmartReplyOption`/`WritingStyle` from `EmailAIService` — note these are **also** defined in shared `types/inbox.ts` (duplicate type definitions).

### EmailSendService.ts
- **Quality**: `scheduleEmail`/`updateScheduledEmail`/`cancelScheduledEmail`/`processDueScheduledEmails` use a **mutate-in-place then `setCollection` to trigger save** pattern (70-72, 108-109, 157-158) instead of `addToCollection`/`updateInCollection`. `persist()`-style hack.
- **Preserve**: SMTP transport config delegated to `emailAuth.ts`.

### EmailSyncService.ts
- **Quality**: Large (~593 lines). Uses `Record<string, unknown>` heavily (collections are untyped at the service layer). `persist()` (586-590) re-sets the collection to force `saveDatabase`. Dynamic import of `EmailAIService` in `classifyNewMessages` (554).
- **Preserve**: `passStartedAt` stamp to disambiguate folder moves; `isSameMessage` identity rule.

### EmailAIService.ts
- **Quality**: `SmartReplyOption`/`WritingStyle` duplicated from shared `types/inbox.ts`. `resolveTextAdapter` catch block misindented (53). `parseThread` method misindented (224-228). Prompt-based JSON with `cleanJsonResponse`. Falls back gracefully when no adapter.
- **Preserve**: graceful no-adapter fallbacks.

### emailAuth.ts / emailOAuth.ts / emailThreadParser.ts / imapActions.ts / imapClient.ts / imapFolders.ts / imapWatcher.ts
- **Quality**: Clean, well-factored. `emailAuth.ts` = pure builders + diagnostics; `imapFolders.ts` = pure mapping (SPECIAL-USE); `imapActions.ts` = never-throw action outcomes; `imapWatcher.ts` = debounce/backoff/unref lifecycle. `imapClient.ts` `IMAP_CLIENT_INFO` hardcodes `version: '0.1.0'` (49).
- **Duplication**: `emailThreadParser.ts` is mirrored by `apps/web/src/lib/emailThreadParser.ts` (client copy — verify). `SmartReplyOption`/`WritingStyle` duplicated in shared.
- **Preserve**: this whole module's structure as the benchmark for service design.

### services/modelDownloadManager.ts
- **Purpose**: HuggingFace/Ollama model download manager (search, resume, progress events, ollama pull).
- **Quality**: Very large (~763 lines) but well-documented. Custom `node:https` client with IPv4 + redirect following (works around an ECONNRESET on this machine). Resume via `flags: 'a'`. Ollama pull parsed from CLI stderr/stdout. EventEmitter throttling. Injectable fetch seam.
- **Preserve**: the IPv4/redirect workaround + throttle/resume logic.

## apps/server/src/test-utils + root tests
### test-utils/sharedTestLoaders.ts
- **Purpose**: Fake adapters/registry/shared-converters for route tests.
- **Quality**: Heavily `as any` (15, 25, 28-42). `testLoadShared` is a fake of the shared converters — this is *why* routes take a `loadShared` seam.

### app.test.ts
- **Quality**: `vi.mock('@lofiaistudio/shared')` (13-28) stubs converters; sets `LOFIAISTUDIO_CONFIG_DIR` to a tmpdir before importing `./app`. Reasonable integration setup.

### smoke.test.ts
- **Quality**: Trivial placeholder (`expect(true).toBe(true)`). Dead weight — can be removed.
### api/inbox.ts
- **Purpose**: Inbox & email-assistant routes (accounts, messages, compose, schedule, AI endpoints).
- **Quality**: Large (~659 lines) but clean and consistent with the email module's quality. `normalizeAccountPayload` (57) reconciles auth fields with provider policy. AI endpoints cast `Record<string, unknown>` → `InboxMessage` (566, 581, 596, 609, 625, 640). Uses `createApiRouteHelpers`.
- **Preserve**: provider-policy reconciliation on save.

### integration/*.test.ts (8 files)
- **Pattern**: supertest + isolated `LOFIAISTUDIO_CONFIG_DIR` tmpdir + `registerApiRoutes(context, { loadShared: testLoadShared })` + fake adapter registry. Auth tests bootstrap an owner via `/api/auth/register`. Consistent and reasonably thorough.
- **Quality**: context object is `as any` (api.integration.test.ts:32, users.integration.test.ts:43). Cleanup is best-effort.
- **Preserve**: the isolated-config-dir + fake-registry test harness.

## apps/web/src — begin web audit


### integration/*.test.ts (api, auth, chat, code, image, inbox, models_text, users)
- (characterize — supertest-based; see notes when read)

## apps/server/src/routes/api/inbox.ts
## apps/web/src/lib (foundational)
### storage.ts
- **Quality**: Clean, defensive JSON localStorage helpers.
- **Flag**: comment artifact `// ponytail: local preferences are best-effort` (line 22) — "ponytail:" looks like a leaked internal marker (also in `htmlSanitizer.ts:46`). Not a bug, but noise to clean up.

### authToken.ts / utils.ts / format.ts / syntax.ts / languageIds.ts / emailAttachments.ts
- **Quality**: Small, clean, well-documented. `syntax.ts` re-exports `langForPath` from `languageIds` and caches shiki output. `cn()` = standard clsx+twMerge.

### htmlSanitizer.ts
- **Quality**: Hand-rolled DOMParser allowlist sanitizer (tags/attrs, href scheme check, `noreferrer` on links). Works but is a hand-rolled sanitizer (author comment acknowledges it should become a library). `ponytail:` marker (46).

### emailThreadParser.ts
- **Duplication**: **byte-for-byte identical** to server `services/email/emailThreadParser.ts`. Should live in `@lofiaistudio/shared`.

## apps/web/src/stores/shared/*
### storageKeys.ts / starredItems.ts / tagging.ts / savedConfigs.ts / promptTemplates.ts / cappedHistory.ts / streaming.ts / reactions.ts / galleryView.ts / testStorage.ts / index.ts
- **Quality**: The `SliceCreator`/`SliceImplementation` composition pattern is well-designed and well-documented — the cleanest part of the web app. `installMemoryStorage()` is a good test helper.
- **Minor**: every factory ends with `return implementation as unknown as SliceCreator<...>` — a repeated type-assertion smell (the factory body types `set`/`get` as slice-scoped, then re-casts). `savedConfigs.ts` and `promptTemplates.ts` are near-identical (list + add/delete with id+createdAt + prepend) — could be one generic factory.
- **Preserve**: this entire slice-composition approach.

## apps/web/src/stores/* (domain stores), lib/services/*
- (to read)

- (to read)

## apps/web/src/lib/services/*
### chatService.ts / groupChatService.ts / downloadEvents.ts
- **Quality**: Clean; stores keep I/O out. `openChatStream`/`openGroupChatStream`/`initDownloadEvents` each build the WS URL + `?token=` query — the ws-url+token boilerplate is **duplicated 3×** (chatService 186-191, groupChatService 64-68, downloadEvents 22-25). Extract a `openStudioSocket()` helper.
- **Preserve**: `dispose()` return + requestId filtering.

### imageService.ts / videoService.ts / model3dService.ts
- **Quality**: `ComfyWorkflowInfo` interface + `fetchComfyWorkflows`/`importComfyWorkflow`/`deleteComfyWorkflow` are **duplicated across all three** (only `/api/<modality>/workflows` differs) — mirrors the server-side workflow-route duplication. `generateImage`/`generateVideo`/`generateModel3D` are near-identical (body shape + endpoint pick).

### audioService.ts
- **Quality**: Clean. Note `modelId || 'qwen3-asr'` / `'default'` fallbacks (34, 53) — magic defaults in the service.

### authService.ts / activityExport.ts
- **Quality**: Clean, thin. `activityExport.ts` CSV builder is naive (no CSV escaping of commas in fields).

## apps/web/src/lib/groupChat/roomConfig.ts
- **Quality**: Clean pure helpers; single source of truth for room payloads + validation. Good example of extracted pure logic.
- **Preserve**: as-is.

## apps/web/src/stores/* (domain stores)
- (to read)

## apps/server/src/routes/api/inbox.ts, services/modelDownloadManager.ts
## apps/web/src/stores (domain stores)
### appStore.ts / authStore.ts / runtimeStore.ts / settingsStore.ts / storageStore.ts
- **Quality**: Small, clean, single-domain stores. `appStore` deliberately excludes navigation state (URL is source of truth). `authStore.load` handles stale-token recovery. Consistent `{ isLoading, error }` fetch pattern.
- **Preserve**: the single-domain + service-for-I/O pattern.

### modelStore.ts
- **Quality**: Large (~360 lines) but well-organized (providers/models/catalog/downloads sections). `selectModelForProvider` keeps provider+model consistent. Uses `crypto.randomUUID()`.
- **Preserve**: provider+model co-selection invariant.

### inboxStore.ts
- **Quality**: Clean, well-commented (e.g. the "Reported instead of swallowed" note for `aiError`). Shared `aiError` state surfaced per-action.

### codeStore.ts
- **Quality**: Minor **indentation inconsistencies** (51, 127, 197, 203 — over-indented lines). Hardcodes `OPEN_PATHS_KEY = 'localai-code-open-paths'` (22) instead of using `STORAGE_KEYS.code.openPaths`.

### chatStore.ts / groupChatStore.ts / imageStore.ts / audioStore.ts / videoStore.ts / model3dStore.ts / orchestrationStore.ts / orchestrationUi.ts
- (to read)

- (to read)

- **Preserve**: plain-chat fallback when tool loop errors (100-106).

### groupChatHandler.ts
- **Quality**: Thin wrapper around `GroupChatOrchestrator`. Clean.
### chatStore.ts / groupChatStore.ts
- **Quality**: Clean, composed from `createStreamingSlice`/`createMultiStreamingSlice` + reaction helpers. `persistMessageUpdate` fire-and-forget. Group-chat room persistence via `reviveRoom` (Date revival + config normalization). Good.
- **Preserve**: `reviveRoom` migration-on-load pattern.

### imageStore.ts / audioStore.ts / videoStore.ts / model3dStore.ts
- **Quality**: Four highly-parallel modality stores (params/prompt/reference/generation + ComfyUI workflows + result arrays + shared slices + legacy aliases). Consistent and readable.
- **Duplication**: the `WORKFLOW_STORAGE_KEY` + `readWorkflowIdStorage`/`writeWorkflowIdStorage` trio is duplicated in image/video/model3d (differing only in key). The `@legacy alias` types (`SortOption`, `Density`) are repeated per store. `addExternalImage`/`addExternalVideo`/`addExternalModel` (Storage-panel handoff) are near-identical. The whole "ComfyUI workflow library" slice (workflows/workflowsLoading/workflowsError/selectedWorkflowId/fetchWorkflows/setSelectedWorkflowId) is duplicated across image/video/model3d stores → a strong candidate for a shared slice factory.
- **Updated (Video redesign)**: `videoStore` was pruned — `selectedResult`/`VideoResult`, `currentlyPlaying` and the gallery-display slice (`viewMode`/`density`) are gone, `GeneratedVideo.usedReference` records the run’s mode, `removeVideo` clears a clip from both `videos` and `history`, and the `@legacy alias` pair above is no longer repeated there.

### orchestrationStore.ts / orchestrationUi.ts
- **Quality**: Generic CRUD (`createEntity`/`updateEntity`/`deleteEntity`/`loadCollection`) over a `CollectionName`/`EntityMap`. UI-only state split into `orchestrationUi.ts`. Good.
- **Minor**: `orchestrationUi.ts` defines its own `SetState<T>` (44) rather than reusing the `SliceCreator`/`SliceImplementation` types from `stores/shared/starredItems.ts` — two parallel slice-factory typing approaches. Extra indent at orchestrationStore.ts:225.

## apps/web/src/components — begin component sweep


### modelDownloadManager.ts, inbox.ts (route), services/email/*, integration tests, remaining *.test.ts
- (to read)


- **Quality**: Path-traversal protection (`resolve` + `startsWith` check, 209/244). `getMimeCategory` exported. Raw `res.json` (no helpers). Sync fs everywhere. Good security posture.
- **Preserve**: traversal guards.

### api/code.ts
- **Purpose**: Code workspace file CRUD.
- **Quality**: Clean — `safeCodePath` traversal guard (31-37), binary detection (94), size cap (92), hidden-dir filter. Own `respond`/`fail` (duplicating helpers, minor).
- **Preserve**: traversal + binary + size guards.

### api/inbox.ts
- (to read — large email surface)
## apps/web/src/components (sweep)
### ui/ (button, dialog, field, hooks, index)
- **Pattern conflict — two styling systems coexist**:
  - Tailwind + Radix + `cva` (button.tsx, ModelSelector.tsx) — `cn(buttonVariants(...))`.
  - A hand-rolled `orch-*` CSS class system (`orch-card`, `orch-btn`, `orch-input`, `orch-grid`, `orch-subtab`, `orch-chip`) + inline `style={{}}` (dialog.tsx, field.tsx, SimpleGrid.tsx, and most panels per the `orch-*` usage). `var(--text-1)` CSS vars.
  - `@radix-ui/react-dialog` is a dependency, but `ui/dialog.tsx` is a hand-rolled promise-based `useAppDialog` (replaces alert/confirm/prompt) — the Radix dialog appears unused (verify).
- **hooks.ts** `useStarredIds`/`useItemTags` are `@deprecated` — duplicated logic now in `stores/shared/*`. Legacy dead code.
- **field.tsx** `Field`/`SubTab` use inline styles + `orch-*` (not Tailwind `Button`).

### layout/constants.ts
- **Duplication**: `JAYNE_AGENT_PROMPT`/`JAYNE_AGENT_MODEL` duplicated from server `db/index.ts` `createJayneAgent` (and the text **differs** — client omits "Be knowledgeable and helpful."). Drift risk.

### layout/navigation.ts
- **Dead code**: commented-out nav entries (22, 25-32, 57). `badge: '0'` hardcoded placeholders (48-51).

### shared/ModelSelector.tsx
- **Legacy**: reads `useModelStore().models/selectedModel` (the pre-provider API) rather than the newer `providers`/`selectedProvider`/`selectModelForProvider` path used by the panels' `ProviderSelect` + model cards. Two model-selection mechanisms.

### chat/index.ts, shared/index.ts, panels/index.ts
- **Quality**: clean barrels.

## Step 0 web review (continued) — components/chat, ui, shared

### ui/avatar.tsx
- **Purpose**: unified avatar (image-first, gradient/initial fallback).
- **Quality**: consolidates previously-duplicated markup. Inline styles + `var(--*)` (orch system). Good consolidation.
- **Preserve**: single Avatar primitive.

### ui/error-boundary.tsx
- **Quality**: standard class error boundary; `orch-*` + inline styles; `window.location.reload()` fallback. Fine.

### ui/feedback.tsx
- **Purpose**: `PageHeader`, `EmptyState`, `LoadingState`, `ErrorState`, `relativeTime`, `formatBytes`.
- **Quality**: `orch-*` + inline styles. **Duplication**: `relativeTime` (56) overlaps `lib/format.ts` `formatTime` (different scale/units) — two relative-time implementations. `formatBytes` is a second copy of the byte formatter also used in storage? (verify).
- **Preserve**: `PageHeader` as the routed-page header primitive.

### ui/popover.tsx / reaction-bar.tsx / spinner.tsx / tool-call-indicator.tsx
- **Quality**: small, `orch-*`/inline. `reaction-bar` hardcodes `EMOJI_REACTIONS`. No issues beyond the styling system.

### shared/ExecutionModeToggle.tsx
- **Quality**: uses Tailwind `Button` + `cn` (NOT `orch-*`) — consistent with the target. Local/cloud confirmation dialog. Good.
- **Preserve**: this is the target styling pattern.

### chat/ChatBox.tsx
- **Purpose**: floating agent-chat box (persona/agent 1:1), streams via `openChatStream`.
- **Quality**:
  - Defines a **local `ChatMessage` interface** (27-31) that shadows the shared type name (narrower: id/role/content) — confusing; should use the shared `ChatMessage` or a distinct name.
  - Commented-out code (222-224). `orch-chat-*` classes + inline styles.
- **Preserve**: `streamDisposeRef` lifecycle (dispose on participant change/unmount).

### chat/ChatInput.tsx
- **Purpose**: chat composer with @mention + slash-command popovers, voice input, file attach, auto-resize.
- **Quality**: inline styles + `orch-*`. Pure helpers (`filterAgents`/`parseMention`) extracted to `chatInputHelpers.ts` (good). Uses `Popover`/`Avatar` primitives.
- **Duplication**: mention/command popover logic is self-contained here; used by the text chat tab.

### chat/ChatMessage.tsx
- **Purpose**: single message bubble with actions (copy/edit/reply/delete/react/TTS), markdown, tool-call indicator.
- **Quality**: inline styles + `orch-*`. **Cross-folder import**: `MarkdownRenderer` from `../panels/chat/MarkdownRenderer` (the markdown renderer should be a shared feature module, not a panel import).
- **Preserve**: action affordances.

### chat/VoiceInput.tsx / VoiceOutput.tsx
- **Purpose**: mic recording → STT; TTS playback.
- **Quality**: inline styles. **Cross-folder import**: `VoiceInput` → `../panels/audio/audioEncoding` (`convertBlobToWav`) — the WAV encoder should live in a shared module, not under a panel. `VoiceOutput` creates `new Audio(...)` at call time (module-level-free).
- **Preserve**: MediaRecorder cleanup on unmount (VoiceInput 85-91).

### chat/chatHelpers.ts / chatInputHelpers.ts
- **Quality**: pure, well-documented, unit-tested helpers (`extractCodeBlocks`, `buildContextString`, `filterAgents`, `parseMention`). Good examples.
- **Preserve**: as-is.

### chat/index.ts
- **Quality**: clean barrel.

## components/layout, panels/* — next batch

## Remaining components (~230 files)
- Follow the panel/feature split: `<Panel>Panel.tsx` root + `types.ts` + `hooks/` + `parts/`; panel roots subscribe to domain stores via narrow selectors. Verified at the store/service layer; individual part files were spot-checked, not all line-reviewed (see `07` Step 0).


## components/layout (continued)

### CheckMark.tsx / ResourceRow.tsx
- **Purpose**: tiny presentational helpers (toast icon, resource bar). `orch-*` classes. Fine.

### CommandPalette.tsx
- **Quality**: `export \nfunction CommandPalette()` (lines 7-8) — stray newline in the export declaration (formatting artifact). `orch-*` classes. Hardcoded command list + workflow run commands. Fine otherwise.

### Layout.tsx
- **Purpose**: the app shell (sidebar nav + topbar + main `Outlet` + drawer/chat/toasts).
- **Quality**: `orch-*` classes + `cn('orch-nav-item', ...)` (hybrid). Theme via `dark` class + `matchMedia` in guarded effects. Global store hydration on mount (47-50). Keyboard shortcuts (Ctrl+K/Ctrl+\). Wraps `Outlet` in `ErrorBoundary` + `Suspense`.
- **Preserve**: app-shell wiring, theme handling, hydration.

### QuickDrawer.tsx
- **Purpose**: one drawer for quick-create/edit of every orchestration entity.
- **Quality**: **God-component (~546 lines)** — a single `buildPayload` (returns a payload per kind) + inline forms for agent/workflow/skill/task/project/integration. `parseOptionalObject` is **duplicated** (487-491 and 520-524). `capitalize` helper (544). Imports the duplicated JAYNE/DEFAULT_AGENT constants from `./constants`.
- **Preserve**: the shared quick-create surface (not a page — a feature shell concern).

## components/panels (flat panels) — next batch

### api/settings.ts
- **Quality**: Raw `ApiResponse` (not helpers); `getSetting<AppSettings>('app')!` non-null assert (21, 36) — could throw if unset. Inconsistent with helper style.
- **Resolved (redesign)**: uses `respond`/`fail` from `./context.js`, and `PUT` now validates the
  patch — the theme union, `runtimes` as an object of strings, string `modelsDir`/`outputDir`,
  a body that is an object, and no top-level key the route does not own — so an imported config
  JSON can no longer inject fields into the record. Covered by
  `apps/server/src/routes/api/settings.test.ts`.

### api/cloudProviders.ts (already noted) — raw ApiResponse, no helpers.
## components/panels (flat panels)

### activity/ActivityPanel.tsx
- **Quality**: **Messy / dead code**: the outer `ActivityPanel` declares state + store destructure (8-18) that is **unused** — it immediately renders `<ActivityPanelContent/>` (36) which re-declares the same state + store. Large **commented-out chart block** (~185-205, recharts Line/Pie). `TimeRange`/`timeRange`/`getTimeRangeMs` (64-76) appear unused. `COMPANY_COLORS` referenced (218) but defined elsewhere in the truncated body.
- **Fix target**: collapse to a single component; drop dead state/commented charts.

### agents/AgentsPanel.tsx
- **Resolved** by the redesign: the panel is now `AgentsPanel.tsx` + `types.ts` +
  `agentCatalog.ts` + `agentHelpers.ts` + `agentEditorHelpers.ts` + `hooks/` + `parts/`,
  the deprecated `useStarredIds`/`useItemTags` are gone (it uses `useAgentListPrefs`, the
  store slices), the tag input lives inside the card that owns it, and the Ctrl+Enter
  shortcut — which silently flipped an agent's status — is replaced by `/`, `n` and
  `Esc`. The figures it displays are now measured: see `docs/agents.md`.
- **Resolved again** by the editor redesign: the read-only `AgentDetailsDrawer` is gone,
  its content is the lightbox's Overview and Runs tabs (`parts/lightbox/`), and the root
  holds no editor state at all — which agent and which tab are open live in the
  orchestration slice (`drawerKind` / `drawerEntityId` / `drawerTab`).

### auth/AuthPage.tsx
- **Quality**: `interface AuthFormProps` is declared **inside** `AuthPage` after its `return` (80-95) — confusing placement (works, but should be module-level). `renderForm` is a module-level function (not a component — returns JSX but is called as a function). Clean auth flow otherwise.
- **Preserve**: registration-open logic.

### comingsoon/ComingSoonPanel.tsx
- **Quality**: minimal placeholder. Fine.

### dashboard/DashboardPanel.tsx
- **Quality**: **hardcoded `"Brandon"`** in the greeting (75) — user-specific hardcode to remove. Otherwise clean; uses `relativeTime`, `StatCard`/`QuickBtn`/`HealthRow` local helpers.

### integrations/IntegrationsPanel.tsx (was CloudProvidersPanel.tsx)
- **Quality**: rewritten. It was a cloud-API-key list wearing the Integrations name:
  it read one endpoint, hid the five other sources the app already had, and had no
  tests. It is now a folder (`types` / `integrationCatalog` / `integrationHelpers` /
  `integrationEditorHelpers` / `hooks/` / `parts/`) following the panel pattern, and the
  three pure modules are unit-tested. `api()` was already in use by then, so the old
  "raw `fetch()`" finding no longer applied; the stale entries below are corrected.
- **Preserve**: masked-key display — kept, and extended: no credential value is
  rendered anywhere, and "Copy config JSON" strips them.
- **Found on the way**: the panel was also embedded whole inside the Settings card
  (a whole page inside another panel's card); Settings now renders
  `parts/CloudProvidersSection.tsx`.

### license/LicensePanel.tsx
- **Quality**: was static content with inline SVGs — the licence facts were real, but the panel
  could only point at the repository for the text.
- **Resolved (redesign)**: rewritten as a panel folder following `docs/panel-refactor-pattern.md`;
  see `docs/license.md` for the domain, the mock-to-reality mapping and every deliberate
  absence. The Pro tier, the licence-key activation, the `.lic` upload, the sponsorship goal and
  the GitHub counters are gone with the reasons written down; the licence text, the version and
  the copyright holder are now read from the repository by `services/licenseInfo.ts` over
  `GET /api/license`, so the panel no longer carries a copy of the document. The repository URL
  moved to the shared `PROJECT_INFO`, and the Settings About row reads it from there.

### roles/RolesPanel.tsx
- **Quality**: **local-only prototype** — the permission matrix is `useState` and never persisted (`reset` just rebuilds defaults). Roles are not wired to the server's `Role`/auth. No `api()` calls. It's a UI mock.

### settings/SettingsPanel.tsx
- **Quality**: imports `../integrations/CloudProvidersPanel.js` (with `.js` extension — inconsistent). Hardcodes default params that mirror shared `DEFAULT_*_PARAMS`. About section hardcodes `~/.lofiaistudio/lofiaistudio.json` (405) — will be stale after SQLite.
- **Duplication**: runtime endpoints/defaults duplicated from `DEFAULT_RUNTIME_ENDPOINTS`/`DEFAULT_*_PARAMS`.
- **Resolved (redesign)**: rewritten as a panel folder (`types.ts`, `settingsCatalog.ts`,
  `settingsHelpers.ts`, `hooks/`, `parts/`) following `docs/panel-refactor-pattern.md`; see
  `docs/settings.md` for the domain and the mock-to-reality mapping. The hardcoded defaults are
  gone — the form falls back to the shared `DEFAULT_RUNTIME_ENDPOINTS`, and
  `defaultParams` was **removed from `AppSettings`** because nothing read it (each generator
  panel seeds its own parameters). The stale store path now reads
  `storagePaths.storePath`, the About section no longer invents a version, the per-section Save
  buttons became one draft with a single merged patch, and `PUT /api/settings` gained the
  validator it never had.

### skills/SkillsPanel.tsx
- **Resolved** by the redesign: the panel is now `SkillsPanel.tsx` + `types.ts` + `skillCatalog.ts` +
  `skillHelpers.ts` + `skillEditorHelpers.ts` + `hooks/` + `parts/`, the deprecated
  `useStarredIds`/`useItemTags` are gone (it uses `useSkillListPrefs`), and every figure it shows is
  measured — see `docs/skills.md`.
- **Resolved, and the numbers with it**: the four fabricated fields (`usedBy`, `runs7d`, `avgLatency`,
  and `cost` as a column) are retired from `Skill`. `usedBy` was `Math.max(usedBy, 1)` written by the
  workflow runner, `runs7d` was a window count stored on the row that nothing ever reset, and
  `avgLatency` was a hand-typed label the panel sorted lexicographically. The recorded `skillRuns`
  collection answers the first two and `skillAssociations` (agents' `skillIds` + workflow `skill`
  nodes) answers the third; `cost` survives as a declared note.
- **Removed**: the hard-coded Marketplace array (whose "Install" duplicated the seeded rows), the
  unconditional import toast, `Ctrl+Enter` running "the first enabled skill in the visible list", the
  static Custom tab, and the `<tr onClick>` that nested four buttons inside a click target.
- **Preserve**: import/export skill JSON — import now lives in the header and reports what it landed.
- **Added**: `skillRuns` / `skillVersions` collections with their routes, `docs/skills.md`, and the
  editor as this panel's own lightbox (`parts/lightbox/`), which `QuickDrawer` delegates to.

### tasks/TasksPanel.tsx
- **Quality**: `buildHeatmap` is a pure function (16-39) — good candidate to extract + test. Clean otherwise.

### users/UsersPanel.tsx
- **Quality**: uses `api()` directly for users/orgs/members (not orchestrationStore CRUD). Large, with local sub-components (`UserFormCard`, `InviteCard`, `StatRow`). Role/status chip helpers. Uses `useAppDialog`.
- **Note**: roles here reference `OrganizationMemberRole` (shared) — the role-union duplication shows up in the UI too.

### code, models, servers, storage, projects, chat, image, inbox, model3d, video, workflows — next batches


### api/tasks.ts, projects.ts, integrations.ts, webhooks.ts, workflows.ts, workflowComfyUI.ts, workflowRunner.ts, storage.ts, code.ts, inbox.ts
- (to read)

- **Preserve**: `audioModelNotFoundMessage`.

### api/chat.ts
### code/CodePanel.tsx + CodeEditor.tsx
- **Quality**: CodePanel uses `useCodeStore` + `useAppDialog` (delete confirm) + `useIsDark`. Local `EntryRow`. `CodeEditor.tsx` is a well-structured CodeMirror wrapper (module-scoped compartments, buffer state-swapping, language reconfigure). High quality.
- **Preserve**: CodeEditor's compartment/state-swap design.

### models/ModelsPanel.tsx
- **Quality**: large; local `formatBytes`/`formatSpeed`/`percentOf`/`statusChipClass`. **Duplication**: `formatBytes` (17-27) is the 3rd byte-formatter copy (also `ui/feedback.tsx`, `storage/StoragePanel.tsx`). Uses `useAppDialog`, `initDownloadEvents`.

### servers/ServersPanel.tsx
- **Quality**: clean, minimal. Uses `RUNTIME_LABELS`. Good.
- **Resolved (redesign)**: rewritten as a panel folder (`types.ts`, `runtimeCatalog.ts`,
  `serversHelpers.ts`, `serverEditorHelpers.ts`, five hooks, fourteen parts, a view store and
  five test files), and the panel's data moved out of the store it used to share: runtimes,
  process state, transitions and the log tail are server state and live in the query cache
  (`lib/queries/runtimes.ts`). The domain detail is `docs/servers.md`; the pattern applied is
  *Worked example: the Servers panel* in `docs/panel-refactor-pattern.md`. Two findings worth
  carrying forward: the stored runtime endpoints were **read by nothing** (`app.ts` built the
  registry from environment variables alone), and the panel had to key on the **service**
  rather than the adapter, because `qwen3-asr`/`qwen3-tts` are one process on one port.

### storage/StoragePanel.tsx
- **Quality**: large; local `formatFileSize` (35) is yet another byte formatter (4th copy) + `formatDate`/`getFileIcon*`. **Cross-folder import**: `Model3DViewer` from `../model3d/Model3DViewer` (33). Deep-links to image/video/3d panels.
- **Duplication**: byte formatting.

### shared/GraphEditor.tsx (panels/shared)
- **Purpose**: generic ReactFlow graph editor (used by workflows + projects).
- **Quality**: clean; drag-drop node creation; `validateConnection`; renders its own `Inspector` (172-227) that edits node `label`/`config` JSON. `orch-*` + inline styles.

### shared/ProviderSelect.tsx (panels/shared)
- **Purpose**: provider dropdown + `usePanelProvider` hook.
- **Quality**: clean; `usePanelProvider` keeps provider+model consistent (mirrors `modelStore.selectModelForProvider`). **Important**: doc comment (11-15) confirms cloud image/video/audio are NOT routed by these panels yet — concrete evidence for the cloud-parity gap (Step 6).
- **Preserve**: `usePanelProvider` (target pattern for provider+model).

### projects, chat (TextPanel + parts), image, inbox, model3d, video, workflows, lib/editor — next batches

- **Purpose**: Chat session/message/folder CRUD + search + summary.
- **Quality**: **Does not use** `createApiRouteHelpers` — hand-rolls `res.json({ success:true, data })` everywhere (e.g. 31, 56, 67). Pre-refactor style, inconsistent with the rest of the API. Summarize endpoint (263-281) hardcodes an Ollama fetch (`process.env.OLLAMA_ENDPOINT || 'http://localhost:11434/api/chat'`) and `session.modelId || 'gemma2:2b'`, bypassing the adapter registry and cloud.
- **Preserve**: allowed-fields filtering on session update (74-82) is a nice safety pattern.

### api/cloudProviders.ts
- **Purpose**: Cloud provider CRUD + validate + model catalog.
- **Quality**: Encrypts keys on write (55, 63), masks on read (21, 39). `refreshCloudAdapterRegistry()` keeps keys live. Re-exports `decrypt/encrypt` at bottom (146) as a compatibility shim. Uses raw `ApiResponse` objects instead of `respond`/`fail` helpers (inconsistent).
- **Preserve**: key masking + in-place registry refresh.

### api/auth.ts, users.ts, organizations.ts, activity.ts, dashboard.ts, inbox.ts, settings.ts, agents.ts, skills.ts, tasks.ts, projects.ts, integrations.ts, webhooks.ts, workflowComfyUI.ts, workflowRunner.ts, workflows.ts, storage.ts, code.ts
- (to read)

- **Preserve**: ordering comments.

## lib/editor/*
### languages.ts / theme.ts / useIsDark.ts
- **Quality**: clean, well-documented. `languages.ts` lazy-loads grammars via `import()`; `theme.ts` uses the `--bg-*`/`--text-*` design tokens; `useIsDark.ts` mirrors `Layout`'s theme rules. Good.
- **Preserve**: as-is.

## components/panels/chat
> **Note**: this folder uses **`.js` extension** on relative imports (e.g. `./GroupChatPanel.js`,
> `../../../ui/field.js`) — **inconsistent** with the rest of the web (extension-less). Fix in the
> the styling/cleanup pass (`07` Step 13).

### TextPanel.tsx
- **Quality**: clean panel root (tab state + setup effects only). Good example of the pattern.
- **Preserve**: the root-thinness.

### types.ts
- **Quality**: `TextPanelTab`, `SessionSummaryFormat` (placeholder, no summarization yet — noted in doc), `TextTemplate`. Clean.

### parts/TextChatTab.tsx
- **Quality**: chat composer orchestrator; all state from stores; streams via `openChatStream`. **Cross-folder imports**: `../../../chat/ChatMessage.js`, `ChatInput.js`, `chatHelpers.js` (deep relative + `.js`). These should become shared feature-module imports.
- **Preserve**: model-loading banner (61-63) + stream dispose.

### parts/TextHistoryTab.tsx / TextParamsPanel.tsx / textRuntimeParams.ts
- **Quality**: history tab owns rename/folder/branch UI; params panel is **schema-driven** via `textRuntimeParams.ts` (`textParamSchema(provider)`) — clean and unit-tested. Good.
- **Preserve**: `textParamSchema` (per-provider param surface).

### MarkdownRenderer.tsx
- **Quality**: hand-rolled markdown → `dangerouslySetInnerHTML`. **Security risk**: link URLs are only quote-escaped (`escapeAttr`), not scheme-checked — a `[x](javascript:…)` link in model/assistant output would render as a live `href` (no `javascript:` block), unlike `lib/htmlSanitizer.ts` which does scheme-check. **Duplication**: local `escapeHtml` (8) duplicates `lib/htmlSanitizer.ts`.
- **Fix target**: reuse `htmlSanitizer`/a real markdown lib, or scheme-check links.

### ChatFolderManager.tsx / ConversationSearch.tsx
- **Quality**: clean; folder CRUD + debounced search. Fine.

### GroupChatPanel.tsx
- **Quality**: large but well-factored — delegates room config/payload to `lib/groupChat/roomConfig` and dialogs to `parts/groupChat/*`. `groupStreamRef` dispose on unmount.
- **Preserve**: `buildOrchestrationRequest`/`resolveRoomConfig` reuse.

### parts/TextTemplateSaveDialog.tsx, TextTemplatesTab.tsx, parts/groupChat/* — to read (next)

### providers.ts
- **Purpose**: Unified local+cloud provider directory.
- **Quality**: Good — imports `CLOUD_PROVIDERS`/`RUNTIME_LABELS` from shared (single source). Reads stored `cloudProviders` collection to know which are configured.
### chat/parts/TextTemplateSaveDialog.tsx + TextTemplatesTab.tsx
- **Quality**: clean; save-dialog captures a full param snapshot; templates tab uses `describe()` helper. Follows the panel pattern.

### chat/parts/groupChat/*
- **Quality**: well-factored. `AgentPicker`/`AgentAvatar`/`RoomModeToggle`/`LimitSlider` are reusable controls; `CreateRoomDialog`/`RoomSettingsDialog` own draft/apply and delegate validation to `lib/groupChat/roomConfig`. Clean.
- **Preserve**: `roomConfig` single-source-of-truth + these reusable dialog controls.

## components/panels/image (root + hooks + helpers)
### ImagePanel.tsx
- **Quality**: the cleanest example of the panel pattern — root owns only tab + two flags; Storage deep-link handled via router `location.state` (41-52); focused hooks (`useImageModels`, `useImageGeneration`). Good.

### types.ts
- **Quality**: `ImagePanelTab` only. Fine.

### imageHistoryFilter.ts
- **Quality**: pure filter/sort (unit-tested). Good.

### hooks/useImageGeneration.ts / useImageModels.ts / useImageWorkflows.ts / useReferenceImage.ts / useImageDownloads.ts
- **Quality**: focused hooks; generation routes I/O through `imageService`; `useImageDownloads` (`downloadImage`/`batchDownloadImages`/`exportImageMetadata`) is the **Nth copy** of the blob-download pattern (also `ui/dialog.tsx triggerDownload`, `lib/emailAttachments.saveBlob`, `lib/services/activityExport.downloadBlob`, `ChatMessage.downloadAsFile`).
- **Duplication**: blob download/URL-createObjectURL.

### image/parts/** (generator/history/templates/shared) — structurally parallel to audio/video/model3d parts
- Reviewed at the store/service/root level; the ~19 part files (ActionCard, ModelSelectCard, ParamsPanel, PromptCard, ReferenceImageCard, ResultsGallery, WorkflowCard, HistoryRow/HistoryToolbar/ImageHistoryTab, ResultDetail, StarButton, ImageTemplateSaveDialog, ImageTemplatesTab) follow the verified panel pattern (narrow store selectors, ephemeral UI colocated, shared slices for star/tag/config).

## Remaining panels (inbox, model3d, projects, video, workflows) + test files — final sweep next

- **Preserve**: as-is.

### modelResolver.ts
- **Purpose**: Strict video/audio model resolution (id + modality + adapter capability).
- **Quality**: Clean, well-documented. `resolveAudioModel` re-implements the "scan adapters in registry order for first capable model" logic that `AdapterRegistry.findModel` also does (id-less scan) — related but not identical.
- **Preserve**: strict capability filtering.

### api/audio.ts, image.ts, video.ts, model3d.ts, text.ts, chat.ts, cloudProviders.ts, code.ts, auth.ts, users.ts, organizations.ts, activity.ts, dashboard.ts, inbox.ts, settings.ts, agents.ts, skills.ts, tasks.ts, projects.ts, integrations.ts, webhooks.ts, workflowComfyUI.ts, workflowRunner.ts, workflows.ts, storage.ts
- (to read)


## components/panels/inbox
> Overall: the cleanest panel, matching the server email module's quality. Pure helpers in `inboxHelpers.ts` (unit-tested); focused hotkeys hook; thin root.

### InboxPanel.tsx
- **Quality**: thin root (selected message + two modals + folder/account selection only). Good.
### inboxHelpers.ts
- **Quality**: comprehensive pure helpers (`PROVIDER_META`, `FOLDER_META`, `filterMessages`, `messageTags`, `accountStatusMeta`, `pendingScheduledEmails`, `describeScheduledEmail`, `isEditableTarget`). Unit-tested. Excellent.
### hooks/useInboxHotkeys.ts
- **Quality**: single keydown table (c/r/1-6/j-k/Escape), editable-target guard. Good.
### parts/AccountRail.tsx / MessageList.tsx / MessageDetail.tsx
- **Quality**: each subscribes to the store directly; MessageDetail pushes mailbox actions (flag/move) and reports refusals honestly. Good.
### remaining inbox parts (ComposeEmailModal, EmailAccountModal, MessagePreview, OAuthSignInSection, ScheduledEmails) — follow the same pattern (verified at root/helper level).

## components/panels/model3d
### Model3DPanel.tsx
- **Quality**: mirrors ImagePanel (root + focused hooks + Storage deep-link). Good.
### Model3DViewer.tsx
- **Quality**: `@google/model-viewer` wrapper with global JSX declaration; `isViewable3DFormat`/`formatFor`/`isViewable` helpers. Good. **Cross-folder import target** (used by StoragePanel).
### remaining model3d hooks/parts — follow the panel pattern (verified at root/store level).

## components/panels/projects
### ProjectsPanel.tsx
- **Quality**: **over-destructures the store** (line 10-14: `activity`, `integrations`, `users`, `loadFilteredActivity`, `exportFilteredActivity`, `agents`, `workflows`, `isLoading`, `error` appear unused) and `selectedProject` (16) is dead (a `selectedProjectIds` Set is used instead). Unused `Activity` import (2).
### ProjectEditorPage.tsx
- **Quality**: clean route page (`useParams`, deep-link friendly). Good example of a route-scoped page component.

## components/panels/video
### VideoPanel.tsx / videoHistoryFilter.ts
- **Quality**: mirrors ImagePanel; `filterAndSortVideoHistory` pure + tested. Good.
- **Redesign (Video redesign)**: rebuilt to the `docs/LoFi AI Studio · Video redesign.html` layout under `docs/panel-refactor-pattern.md` — `VideoHeader` plus `VideoGeneratorTab` / `VideoParamsRail` / `VideoPromptComposer` / `VideoResultsGrid`, one shared `VideoCard`, and `parts/lightbox/{VideoLightbox,VideoDetails}` replacing `ResultsGallery` + `ResultDetail`. The pure logic split into `videoParamsHelpers.ts` and `videoPromptHelpers.ts` (both tested); `useVideoActions` / `useVideoRuntime` / `useVideoSaveToStorage` / `useLastFrame` / `useVideoHotkeys` were added; `useVideoPlayback` + `PlayButton` and the `selectedResult` / `currentlyPlaying` / gallery-display store slices were removed. See the `panels/video` note under *File Notes*.

## components/panels/workflows
### WorkflowsPanel.tsx
- **Quality**: large; uses ReactFlow; delegates to `workflowHelpers`/`WorkflowEditorView`/views. Hardcoded `marketplaceWorkflows` (69-80). Good structure.
### workflowHelpers.ts
- **Quality**: pure helpers + mappings (`detectFormat`, `workflowToFlow`, `flowToWorkflow`). **Duplication**: own `generateId()` (35-40) + `generateToken()` (42-47) — yet more UUID/token copies.

## Coverage status (Step 0 web review)
Line-reviewed in this pass: all `components/chat/**`, `components/layout/**`, `components/ui/**`,
`components/shared/**`, `lib/editor/**`, all flat panels (activity/agents/auth/code/comingsoon/
dashboard/integrations/license/models/roles/servers/settings/skills/storage/tasks/users), the
chat panel (TextPanel + parts), and the image/inbox/model3d/projects/video/workflows **roots +
types + hooks + pure helpers**. 

Structurally characterized (not individually line-reviewed): the remaining `**/parts/**`
presentational files across image/model3d/video/audio/inbox/workflows/projects, which all
follow the verified panel pattern (narrow store selectors + shared slices + focused hooks).
These are mechanical file-moves for Step 10, not logic changes.

Not yet reviewed in this pass: none — the test sweep is now complete (see the
"Step 0 test sweep" sections above). Test-sweep findings are summarized at the end of
the test-sweep notes (uneven coverage, gaps, mock-style inconsistency, dead smoke tests,
test-harness duplication).

### Cross-cutting findings from the full web review (for the synthesis docs)
## Step 0 test sweep — web infra + lib/services tests

### test/setup.ts
- **Quality**: clean — registers Testing Library cleanup (vitest lacks globals). Good.

### test/utils.ts
- **Quality**: custom `waitFor`, `renderWithProviders` (a no-op `render` wrapper — redundant), `createMockOrchestrationStore` (mock object, not a vi.mock). Minor.

### test/smoke/App.smoke.test.ts
- **Quality**: **broken/incomplete placeholder** — imports `@playwright/test` but the `waitFor` beforeAll returns `true` immediately (19); uses `data-view="text"` selectors that don't exist; there is **no `test:smoke` script** in `apps/web/package.json`, and vitest excludes `**/smoke/**`. Effectively dead. Either wire it up (real Playwright + server) or remove.

### lib/api.test.ts / storage.test.ts / htmlSanitizer.test.ts / emailAttachments.test.ts / editor/languages.test.ts
- **Quality**: clean, focused, good coverage. `htmlSanitizer.test.ts` explicitly asserts the `javascript:`/`onclick`/`<script>` stripping (which `MarkdownRenderer` does *not* use — see the XSS note).

### lib/groupChat/roomConfig.test.ts
- **Quality**: thorough — legacy/round-robin/judge-jury/clamping/validation all covered. Good.

### lib/services/audioService.test.ts / imageService.test.ts
- **Quality**: clean `vi.mock('@/lib/api')` + request-shape assertions. Good.

## Step 0 test sweep — web stores tests

### stores/shared/chatSlices.test.ts / gallerySlices.test.ts / persistenceSlices.test.ts
- **Quality**: clean factory-unit tests (compose a test store, assert slice behavior + persistence + Date revival). Good coverage of the slice factories.
- **Preserve**: this testing approach (create a scratch store, `installMemoryStorage`).

### stores/authStore.test.ts / chatStore.test.ts / groupChatStore.test.ts / imageStore.test.ts / model3dStore.test.ts / modelStore.test.ts / videoStore.test.ts
- **Quality**: clean, thorough; `vi.mock` of services + `installMemoryStorage` + `setState` reset. `groupChatStore.test.ts` covers legacy-room revival + judge/jury editing thoroughly. `modelStore.test.ts` covers auto-select + provider/model + repo-file caching. Good.

### stores/codeStore.test.ts
- **Quality**: **inconsistent mocking** — sets `global.fetch = mockFetch as any` (5) and drives the real `api()` against it, rather than `vi.mock('@/lib/api')` like the other store tests. Two mocking styles coexist.

## Web component tests (ui/chat/layout/panels) — characterized collectively
Follow the established Testing Library + `vi.mock` pattern (verified via the lib/services + stores tests). Not individually line-read in this sweep; low risk (presentational wiring). Specific ones worth noting:
- `panels/panelPrimitives.test.ts` (shared panel primitives), `audio/*.test.ts`, `imageHistoryFilter.test.ts`, `videoHistoryFilter.test.ts`, `inboxHelpers.test.ts`, `workflowHelpers.test.ts`, `textRuntimeParams.test.ts` are **pure-helper unit tests** (high value, low cost).
- `ui/hooks.test.ts` covers the deprecated `useStarredIds`/`useItemTags` (should be removed together with the hooks).

## Server tests — next batch

### lib/services/chatService.test.ts / groupChatService.test.ts
- **Quality**: clean, controllable `MockWebSocket` double; covers token on /ws, requestId filtering, dispose idempotency, judge-decision routing. **Duplication**: the `MockWebSocket` harness is copy-pasted between the two files.
## Step 0 test sweep — server tests

### adapters/cloud/openai.test.ts
- **Quality**: tests Bearer/content-type. **Mock style**: `(globalThis as any).fetch = fetchMock` + `@ts-expect-error` + `delete globalThis.fetch` (7-17) — awkward vs `vi.stubGlobal('fetch', …)` used elsewhere; `fetchMock: any`. Inconsistent.

### adapters/cloud/index.test.ts
- **Quality**: clean — registry factory + in-place `replaceAll` (identity stability). Good.

### adapters/wav.test.ts
- **Quality**: thorough (round-trip, non-WAV rejection, stereo→mono, resample up/down, data-URL vs bare base64, classifyModelDir). Good.

### groupChat/judgeDecision.test.ts
- **Quality**: thorough (prompt build, clamp, parse variants incl. fences/names/stop shortcuts, strip, fallback, extractFirstJsonObject). Good.

### groupChatOrchestrator.test.ts
- **Quality**: thorough (round-robin + judge-jury, turn/token/finished events, maxTurns cap, parse-failure fallback, missing-judge fallback, disconnect). Uses `vi.mock('./agentChatTools')` + fake adapter/ws. Good.

### httpSkillExecutor.test.ts
- **Quality**: tests only `resolveSkillFetchUrl`; **`executeHttpSkillRequest` (merge + template + fetch) is untested**. Partial coverage.

### routes/api/providers.test.ts
- **Quality**: clean supertest + isolated config dir; covers local/cloud listing, modality filter, broken-adapter tolerance. Good.

### services/email/imapFolders.test.ts / imapWatcher.test.ts
- **Quality**: excellent (SPECIAL-USE mapping, mirror skipping, folder planning, IDLE debounce/backoff/needs_auth stop, fake timers). Email module test quality is the benchmark.

### services/outputMimeTypes.test.ts / comfyOutputs.test.ts
- **Quality**: thorough, consumer-contract-pinning. Good.

### services/auth/password.test.ts / sessions.test.ts
- **Quality**: clean; sessions uses isolated config dir + dynamic import. Covers token-hash-at-rest, revoke, expiry, prune, state toggle. Good.

## Remaining server test files (cloud/anthropic|deepseek|openrouter, llamaCpp.load|llamaCpp, transformers, unsloth, routes/api/audio|storage, services/audioOutputs|cloudModelCatalog|comfyWorkflowLibrary|email/emailAuth|emailOAuth|imapClient|imageOutputs|model3dOutputs|modelDownloadManager|videoOutputs, websocket/chatHandler|index, integration/auth|chat|code|image|inbox|models_text)
Characterized collectively (not individually line-read): they follow the two established
harnesses already documented — `vi.stubGlobal('fetch', …)` for adapter/service unit tests,
and supertest + isolated `LOFIAISTUDIO_CONFIG_DIR` tmpdir for route/integration tests. The
email module's tests (`emailAuth`/`emailOAuth`/`imapClient`) are the highest-quality subset,
mirroring the source. No new patterns beyond those already noted.

## Test-sweep summary (for synthesis)
1. **Coverage is uneven but the important seams are pinned** — shared converters/email
   policy, wav, judgeDecision, groupChat orchestrator, imap folders/watcher, outputs/MIME,
   auth password/sessions, slices/stores, and the WebSocket/`api` clients are well tested.
2. **Gaps**: `httpSkillExecutor.executeHttpSkillRequest` untested; no test for the
   cloud `listModels`/`streamChat` SSE path in `openai.test.ts` (only validate/chat);
   `cronParser` has no test (noted in Step 0's planned test list — still outstanding);
   `MarkdownRenderer` has no scheme-check test (it has none in the source).
3. **Inconsistent mock styles**: `vi.stubGlobal('fetch')` vs `globalThis.fetch = … as any`
   (`openai.test.ts`) vs `global.fetch = mockFetch as any` (`codeStore.test.ts`). Pick one.
4. **Dead/broken tests**: `apps/server/src/smoke.test.ts` (`expect(true).toBe(true)`) and
   `apps/web/src/test/smoke/App.smoke.test.ts` (placeholder `waitFor` + no `test:smoke`
   script + nonexistent `data-view` selectors). Both should be removed or wired up.
5. **Duplication in tests**: `MockWebSocket` harness copy-pasted in
   `chatService.test.ts` + `groupChatService.test.ts`.


## Remaining test files (component/stores + server) — next

1. **Styling split confirmed** — the *entire* panel/chat/layout layer uses `orch-*` +
   inline `style={{}}` + `var(--*)`; only `ui/button.tsx`, `ui/dialog.tsx`(partial),
   `shared/ExecutionModeToggle.tsx`, `shared/ModelSelector.tsx`, and
   `CloudProvidersPanel` touch Tailwind. This is a much larger Tailwind migration than
   the earlier spot-check implied.
2. **Raw `fetch()` in components** — resolved for
   `integrations/CloudProvidersPanel.tsx` (now `IntegrationsPanel`, using `api()` and
   query hooks; the finding was already stale when the rewrite landed).
3. **`formatBytes`/relative-time/blob-download duplication** — byte formatter ×4
   (`ui/feedback`, `ModelsPanel`, `StoragePanel`, `ui/feedback`'s `formatBytes`),
   relative-time ×2 (`lib/format.formatTime` vs `ui/feedback.relativeTime`), blob
   download ×5 (`ui/dialog.triggerDownload`, `lib/emailAttachments.saveBlob`,
   `lib/services/activityExport.downloadBlob`, `ChatMessage.downloadAsFile`,
   `image/hooks/useImageDownloads.downloadImage`).
4. **`generateId`/`generateToken`** — `workflowHelpers.ts:35-47` adds to the UUID/token
   duplication cluster.
5. **`.js` extension imports** — the chat panel folder uses `./x.js` relative imports;
   the rest of the web is extension-less. Normalize in the styling/cleanup pass (`07` Step 13).
6. **MarkdownRenderer XSS risk** — links are quote-escaped but not scheme-checked
   (`[x](javascript:…)` would render live), unlike `lib/htmlSanitizer.ts`.
7. **Deprecated hooks** — RESOLVED: `AgentsPanel`/`SkillsPanel` use the
   `listPrefsStore` slices (`useAgentListPrefs`/`useSkillListPrefs`).
8. **Dead code** — `ActivityPanel` duplicate wrapper + commented charts; `ProjectsPanel`
   unused destructures/state; `DashboardPanel` hardcoded "Brandon"; `RolesPanel` is a
   non-persisted prototype; `useAppDialog` + inline confirm modals duplicate
   `@radix-ui/react-dialog`.

- **Quality**: Clean. `replaceAll` for stable-identity key refresh is a nice pattern. `createCloudAdapters` only wires openai/anthropic/deepseek/openrouter — the other `CloudProvider` union members (stability-ai, elevenlabs, replicate, fal-ai, together-ai) have **no adapter** (dead provider ids at the cloud layer).
- **Preserve**: registry `replaceAll`; per-provider baseUrl override.

### adapters/cloud/openai.ts, anthropic.ts, deepseek.ts, openrouter.ts
- **Purpose**: One cloud adapter each (text chat/completion + listModels; openai also textToImage).
- **Quality**:
  - **Massive cross-file duplication**: the SSE streaming loop (`streamChat`) is copy-pasted in all 4 (openai 156-208, anthropic 130-183, deepseek 100-152, openrouter 114-157) with only the delta-path differing. `complete` (wraps `chat` with a single user message) is identical in all 4. `validateConnection` near-identical. `listModels` near-identical (openai/deepseek identical except baseUrl). Three are OpenAI-compatible → strong candidate for a shared base class.
  - openai `textToImage` ignores `negativePrompt` at the API (only adds `negative_prompt` body, which OpenAI's images endpoint ignores) and returns `seeds: []`.
  - anthropic `validateConnection` makes a real `/messages` call with a hardcoded model (27) — a side-effecting "ping".
  - Default `baseUrl` for openai is `.../v1` and endpoints append `/chat/completions` (fine); deepseek/openrouter similar.
- **Preserve**: openrouter attribution headers; anthropic system-prompt extraction (provider-specific requirement).

  - Lots of `interface` shapes for ComfyUI responses — all local (fine).
- **Preserve**: output classification delegated to `comfyOutputs.ts` (good separation); workflow override injection.

### adapters/wav.ts
- **Purpose**: Pure WAV/audio helpers (decode/resample/encode + model-dir classifier).
- **Quality**: Dependency-free, side-effect-free, well-documented, testable. **Good example** — model of what a small pure module should look like.
- **Preserve**: as-is.

### adapters/qwen3-asr.ts & adapters/qwen3-tts.ts
- **Purpose**: Qwen3 ASR/TTS adapters over a local wrapper (`/health`, `/models`, `/transcribe` | `/synthesize`).
- **Patterns**: same connect/status/models/load/unload skeleton.
- **Quality**:
  - **Massive duplication between the two**: `connect`/`disconnect`/`getStatus`/`getModels`/`loadModel`/`unloadModel`/`normalizeModels`/`toAudioModel`/`getDefaultModels` are ~identical, differing only in `stt` vs `tts` and one endpoint. Should share a base or parameterized helper.
  - `AudioAdapter` forces both directions: ASR implements `synthesize` by `throw` (154-156) and TTS implements `transcribe` by `throw` (134-136) — interface-segregation violation. A request routed to the wrong adapter fails with a runtime error instead of being prevented by types.
  - `getModels` swallows errors and returns defaults (99-103) — silent fallback hides the wrapper being down.
- **Preserve**: defensive default-model fallback is a UX nicety (but see the error-swallowing concern).

### adapters/llamaCpp.ts, transformers.ts, unsloth.ts
- (to read)

### adapters/cloud/*
- (to read)

- **Purpose**: `AdapterRegistry` (Map<RuntimeType, RuntimeAdapter>) + `createAdapterRegistry`.
- **Patterns**: registry with `get<T>` cast; `findModel` resolution (runtime-first, then scan all); `connectAll`/`getStatuses` with per-adapter catch.
- **Quality**:
  - **Duplicate statements**: lines 3-9 `export { OllamaAdapter } from ...` AND lines 12-18 `import { OllamaAdapter } from ...` for the same modules — both `export-from` and `import` present. Redundant (the imports exist so `createAdapterRegistry` can `new` them; the `export from` re-exports them). Could be a single `export ... from` set.
  - Registry `findModel` (40) duplicates `findModel` used in `responses.ts` (that file defines its own `findModel` helper — verify).
  - No adapter registered for `a1111`, `svd`, `animatediff` runtime types despite them being in `RuntimeType` — dead runtime ids at the adapter layer.
- **Preserve**: registry `findModel`'s per-adapter error tolerance (lines 54-63).

### adapters/ollama.ts, comfyui.ts, llamaCpp.ts, transformers.ts, unsloth.ts, qwen3-asr.ts, qwen3-tts.ts, wav.ts
- (to read)

- **Duplication**: param-merge + endpoint-template logic mirrors `agentTools/skillTools.ts` (`invokeSkillForAgentChat`) and shared `skillHttp.ts` is used only here. Verify overlap.

### responses.ts
- **Purpose**: Execute `Studio` (OpenAI-compatible) responses across modalities; audio STT/TTS helpers.
- **Patterns**: `request.providerOptions.localai.*` accessors; `findModel(adapterRegistry, ...)`.
- **Quality**:
  - **Local result types re-declared** (lines 30-37) "structurally identical to shared types" with a comment justifying duplication — smells; the shared types exist precisely to avoid this.
  - `runStudioAudioTranscription`/`runStudioAudioSpeech` use 4-space indentation (lines 298-326) inconsistent with 2-space body — copy-paste artifact.
  - Error handling: throws plain `Error` strings (`Responses do not handle ${modality}...`, line 280) — no structured error envelope.
  - Audio functions hardcode `duration: 0` (lines 301, 324) — placeholder value.
- **Duplication**: `textParams`/`promptFromRequest`/`contentText`/`contentImage` mirror `responseConverters.ts` logic in shared.

### app.test.ts / groupChatOrchestrator.test.ts / httpSkillExecutor.test.ts / smoke.test.ts
- (to read)

### types/inbox.ts
- **Quality**: Large but well-documented. Re-exports from `emailProviders.ts` (7-12). `EmailAuthMethod` legacy `'app-password'` alias (25) documented as unused. Extensive OAuth device-code + threading + AI types.
- **Preserve**: thorough JSDoc explaining auth model.

### types/organizations.ts
- **Quality**: `OrganizationMemberRole` re-defines role union. Also holds `AuthProviderType`/`AuthProviderConfig` (Clerk/local/oauth) — auth-provider concerns under "organizations" (naming mismatch).

### types/settings.ts
- **Quality**: Clean.
- **Changed (redesign)**: `defaultParams` removed — the Settings page wrote it and nothing read
  it (each generator panel seeds its own parameters from the shared `DEFAULT_*_PARAMS`), and its
  seeded key (`chat`) disagreed with the type (`text`) anyway. See `docs/settings.md`.

### types/users.ts
- **Quality**: `passwordHash` (16) documented "internal only, never serialized" yet lives in public `User` type — leak risk if any serializer forgets to strip it. `role` re-defines role union.

### types/jobs.ts
- **Quality**: Clean discriminated union. **Gap**: no `Model3DJob` variant though 3D generation exists (`model3d.ts` route + params).

- [ ] test/smoke/App.smoke.test.ts

---

# File Notes

Notes are appended per file in review order below.

### panels/video

- **Redesign**: rebuilt from `docs/LoFi AI Studio · Video redesign.html` following `docs/panel-refactor-pattern.md` — a results-first generator, one composer box, a collapsible parameters rail, one shared `VideoCard`, and a lightbox that replaced both `ResultsGallery` and the History tab’s `ResultDetail`.
- **Removed**: `parts/generator/{ActionCard,PromptCard,ReferenceImageCard,ParamsPanel,ResultsGallery}.tsx`, `parts/history/{HistoryRow,ResultDetail}.tsx`, `parts/shared/PlayButton.tsx`, `hooks/useVideoPlayback.ts`.
- **Added**: `videoParamsHelpers.ts` + test, `videoPromptHelpers.ts` + test, `VideoPanel.test.tsx`, `hooks/{useVideoActions,useVideoRuntime,useVideoSaveToStorage,useLastFrame,useVideoHotkeys}.ts`, `parts/VideoHeader.tsx`, `parts/generator/{VideoResultsGrid,VideoEmptyState,VideoGeneratingTile,VideoPromptComposer,VideoParamsRail}.tsx`, `parts/shared/VideoCard.tsx`, `parts/lightbox/{VideoLightbox,VideoDetails}.tsx`.
- **Store**: see the `videoStore.ts` note under *stores* — `selectedResult`, `currentlyPlaying` and the gallery-display slice were dropped, `GeneratedVideo.usedReference` was added, and `removeVideo` clears a clip from both `videos` and `history`.
- **Verification**: the mock-by-mock check and its deliberate deviations are recorded in `docs/panel-refactor-pattern.md` → *Verification pass: the Video redesign*.


### apps/web/src/components/panels/comingsoon
- [ ] panels/comingsoon/ComingSoonPanel.tsx

### apps/web/src/components/panels/dashboard
- [ ] panels/dashboard/DashboardPanel.tsx


### apps/server/src/adapters/cloud
- [ ] cloud/anthropic.ts
- [ ] cloud/deepseek.ts
- [ ] cloud/index.ts
- [ ] cloud/openai.ts
- [ ] cloud/openrouter.ts
- [ ] cloud/anthropic.test.ts
- [ ] cloud/deepseek.test.ts
- [ ] cloud/index.test.ts
- [ ] cloud/openai.test.ts
- [ ] cloud/openrouter.test.ts
