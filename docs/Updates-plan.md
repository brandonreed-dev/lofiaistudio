# Updates.md — implementation plan and status

This file tracks the work described in `docs/Updates.md`. It is a living status page: the
architecture notes live in `docs/context/`, and this page records what shipped, what is left, and
the verification gate for each pass.

## Verification gate (run after every pass)

```bash
npm run typecheck
npm run lint
npm test -w @lofiaistudio/web
npm test -w @lofiaistudio/server -- <affected suites>
npm test -w @lofiaistudio/shared
```

The current tree passes all of them: **285 web test files / 3,184 tests**, the affected server
suites, all workspace typechecks, and ESLint with `--max-warnings 0`.

## Completed in this pass

### Phase 0 — stop the seed from inventing work

- `createDefaults` no longer seeds the two fabricated activity rows.
- The two demo schedules are seeded **disabled** and no longer carry a fabricated
  `lastStatus: 'completed'`.
- Migration `0003_disable_seeded_demo_work` disables only the untouched seeded schedules, removes
  a `lastStatus` only when there is no `lastRunAt`, and deletes only the two seeded activity ids.
- Seeded and default theme is now **dark**.
- Tests: `db/index.test.ts`, `db/migrations.test.ts`.

### Phase 1 — shell and quick fixes

- **Theme persists**: `useThemeSync` hydrates `settings.theme`, caches it in
  `localStorage['localai-theme']`, and the header toggle writes `PUT /api/settings`. The inline
  `public/theme-init.js` applies the cache before first paint. Dark is the default.
- **Notification centre**: the top-bar bell lists real toasts (persisted, capped at 50), marks
  them read on open, shows a red dot only while unread, and links to Activity. `pushToast` now
  records a notification.
- **Code splitting**: `QuickDrawer`'s four panel editors and `AssistantDock` are lazy;
  `AuthPage` and `ProjectEditorPage` are lazy routes. The shell no longer eagerly imports the
  Agents/Integrations/Skills/Jobs editors.
- **Command palette** content now has `z-[90]`, so it paints above its own scrim.
- **Select** defaults to `h-9 py-0`; a caller's `h-8` no longer clips the label (Agents sort,
  Skills filters, Servers "Built-in").
- **`PageHeader` wraps** on narrow screens; Activity and Tasks actions no longer scrunch.
- **Tasks**: `C` hint removed from New task; the integration button is now a stable
  `+ Integration` label instead of a list of connected names.
- **Models catalogue** starts with an empty search, not `qwen`.
- **Code panel**: wheel over the tab strip scrolls it horizontally; the explorer body scrolls
  vertically (`useWheelScroll`).
- **Storage** panel is a height-constrained column, so the detail rail cannot push the page.
- **Inbox summary** polls only when the summary reports a mailbox; **channels** poll only while
  one is enabled. Neither polls in the background.
- **Assistant** resumes a hydrated session by checking `sessionMeta`, not the loaded-message map.
- **Replicate and Fal.ai** removed from `CLOUD_PROVIDERS` (their ids stay in the legacy union).
- **Mobile pairing** is persisted: `GET /api/mobile/devices` and `DELETE /api/mobile/devices/:id`,
  and the Settings card lists/revokes paired devices.

### Phase 2/3/5 — first slice

- **KPI cards** (Dashboard, Agents, Skills) use a real 3 px top border rather than a 2 px strip.
- **System VRAM** is read from `nvidia-smi`/sysfs and shown on Dashboard, Servers and Models;
  Models also shows **System memory**. "Not reported" is gone.
- **Pagination**: shared `Pagination` + `pageSlice`/`pageCountFor`; Activity 10/page, Dashboard
  leaderboard 10/page, Models 10/page, Skills 10/page, Chat previous chats 15/page.
- **Workflows**: `All workflows` is first and the landing tab; `Runs` renamed **History** with a
  persisted `runs` → `history` mapping. New workflow is a focused modal, All workflows has a
  persisted grid/list toggle, and five KPI cards (with a 7-day run chart) sit above the tabs.
- **Skills History** tab lists recorded runs with trigger/status/duration and pages 10 at a time.
- **Agents**: Run buttons removed from card/list/Overview; status is an Available/Disabled
  checkbox and `active` is labelled **Available**; the TTS/STT pickers list every installed
  audio model, not Qwen3 only.
- **Chat** is responsive below `lg` (session rail is an overlay) and memory has explicit
  First / Last / First-and-last modes in addition to the window.
- **Calendar** rail is an overlay below `md`; the view switcher does not shrink. The event modal
  has a Notes field with AI Assist.
- **Projects**: a focused **New project** modal (name, description, accent) replaces the shared
  drawer; `Project.color` draws the card's 3 px top border.
- **Shared AI Assist** (`shared/AiAssist.tsx`) is wired into Inbox compose, Socials compose,
  Calendar events and Task descriptions, with per-context options and the shared text model.
- **Tasks** columns use their circle colour as a 3 px top border, and the header has the shared
  Model & parameters pill.
- **First run** is forced owner setup; after sign-in, a four-step first-run tour shows once per
  account per browser.
- **Custom System accent**: a persisted accent colour under System, applied by the shell only
  while the theme follows the machine.
- **Prompts and Tags tabs** on Image, Audio, Video and 3D, using the existing prompt-template
  and tagging slices. `PromptLibraryTab` and `TagsTab` are shared; 3D gained the missing prompt
  and tag slices.
- **Agent avatar picker**: browse Storage images/subfolders, upload into `avatars`, paste a URL,
  or clear. The upload route now returns the server-built `mediaUrl`.
- **Chat prompts**: the Templates tab and composer button are now **Prompts**. A prompt opens in
  an editable dialog (name, description, system prompt) with the shared **AI Assist**, and
  `chatStore.updateTemplate` persists the edit.
- **Shared parameters UI**: `shared/params/ParamsPanel.tsx` owns the rail shell, close button,
  section tokens and the header `ParamsPill`. Image, Audio, Video and 3D all use it, and each
  save-template action lives in the shared footer.
- **Chat tags**: the emoji reaction bar is now a tag control on every message. Tags persist on the
  message (`ChatMessage.tags`, accepted by the chat routes), and the new **Tags** tab searches
  tagged prompts/replies, filters by tag and reopens the conversation.
- **Chat file references**: the composer's **Reference** picker browses Storage sources and sends
  `(sourceId, relativePath)` with the turn. The server reads the text file into that turn's system
  context through `resolveInsideSource`; the path is stored on the user message and no copy is
  uploaded or kept in the store.
- **Chat rich media**: replies render markdown images, video/audio links and glTF models.
  `extractChatMedia` is pure and only trusts markdown image/link URLs; `ChatMediaGallery` renders
  real `<img>`/`<video>`/`<audio>` elements and lazy-loads the 3D viewer for `.glb`/`.gltf`.
- **Chat plan mode**: the composer's **Plan** toggle sends `planMode`; the server adds a
  plan-only system instruction and skips the tool loop, so a plan turn cannot run a skill,
  workflow or Craft app.
- **Chat multiple-choice**: models can end a reply with a `choices` block; Chat renders it as
  buttons, and choosing one sends that label as the next turn. The instruction is only added when
  the web client opts in.
- **Agent ArtCraft/MCP access**: the Configure tab gained an **Integrations** section backed by
  the same `useCraftApps` query as the Integrations panel. `Agent.craftAppIds` is the allow-list;
  the runner intersects it with enabled, connected apps (`craftAppsForAgent`).
- **Chat RAG**: the composer's **Knowledge** picker selects indexed vector collections. The server
  retrieves the top 5 chunks per collection (max 3 collections, 6,000 characters) for the current
  prompt and adds them to the system context; an empty or failing collection contributes nothing.
- **Chat subagents**: an agent's Configure → Integrations section grants other agents as
  subagents. The tool loop offers `_subagent_run`, requires approval, and dispatches through
  `POST /api/agents/:id/run` so the subagent keeps its own model, skills and permissions.
- **Phase 7 / Anthropic tool calling**: `AnthropicAdapter.chatCompleteRound` translates the
  neutral round to `tool_use` / `tool_result` content blocks, merges consecutive tool results into
  one user turn, and reports usage. `asToolCapable` now returns true for it.
- **Phase 7 / llama-cpp tool calling**: `LlamaCppAdapter.chatCompleteRound` uses the engine's
  function grammar; its handler captures the call and aborts generation, so the Studio's approval
  gate still dispatches the tool. Each round gets a fresh session with the prior call/result as
  history.
- **Socials QA**: the composer's post-specific AI Assistant options are now covered by
  `SocialsPanel.test.tsx`; account-level testing still needs real connected accounts.
- **Phase 7 / mmproj hint**: the llama.cpp server discovery candidate now suggests
  `llama-server -m … --mmproj … --port 8080`, so a vision projector can be launched through
  Servers → Add server (the in-process engine still cannot load one).
- **Chat thinking dropdown**: `splitThinking` + `ThinkingBlock` render the streamed chain of
  thought as a collapsed, expandable panel; the visible answer, copy, read-aloud, media and the
  choices card all use the answer half. No protocol change was needed.
- **Phase 7 / MCP host**: a new `mcpServers` collection plus `/api/mcp/servers` CRUD, connect /
  disconnect, tools and call routes. `services/mcp/mcpHost.ts` spawns stdio servers over the Craft
  JSON-RPC client/transport. Enabled servers expose their tools to the agent tool loop
  (`mcp_<server>_<tool>`, approval via the Craft annotation rules), and the agent editor lists them.
- **Phase 7 / mmproj vision**: Chat attaches images for one turn (base64, never stored on the
  message). Vision-capable adapters (OpenAI-compatible `llama.cpp --server --mmproj`, OpenAI,
  Anthropic) receive them as `image_url` / `image` blocks; a runtime without vision is told the
  images were attached but cannot see them.
- **Test store isolation**: `apps/server/src/test-utils/isolateStore.ts` now runs as a Vitest setup
  file and pins a per-file `LOFIAISTUDIO_CONFIG_DIR` **before** static imports. Suites that assigned
  it in the test body had been opening the real store and recording fixture agent runs, activity and
  usage there. Existing fixture rows were removed after a database backup, and a full server run now
  leaves the real counts unchanged.
- **Chat follow-up fixes**:
  - llama-cpp tool rounds release the chat session's context sequence before opening the tool
    session and rebuild the chat session afterwards — the context has exactly one sequence, so
    keeping it held made every agent tool round fail with "No sequences left".
  - The composer's **Choices** toggle now owns the structured-choices instruction
    (`chatStore.allowChoices`, default off). It was hard-coded on, so models appended the
    "Choose one" block to every reply; it now only appears when the toggle is on.
  - llama-cpp reasoning is returned as part of the stored reply (`<think>` block + answer), so the
    collapsible Thinking dropdown stays available after streaming ends instead of vanishing.
  - Agent tool rounds (`chatCompleteRound`) now run on the lower-level `LlamaChat.generateResponse`,
    which forwards reasoning segments (the session API silently drops them) and hands finished
    function calls back instead of invoking handlers. Reasoning streams live through the loop's
    `onToken`, the stored reply keeps the `<think>` block, and `streamed` stops the loop from
    sending the text twice.
  - Agent system messages now carry an **`agentCapabilitiesContext`** section: the agent's skills,
    workflows, Craft apps, MCP tools, subagents and Studio permissions, so it can answer "what do
    you have access to?" and pick the right tool on the first round. Descriptions are clamped so
    the section cannot outgrow the prompt.
  - The bundled llama-cpp engine now sizes its context window from the GGUF header (floor 4,096,
    cap 32,768) instead of a flat 4,096: a well-equipped agent's function documentation exceeded
    the old window and every tool round failed with "the default context shift strategy did not
    return a history that fits the context size".
  - **Context length is now user-settable**: a **Context Length** slider in the Parameters panel
    (`TextGenerationParams.contextLength`) and a per-agent Configure → Brain slider
    (`Agent.contextLength`, which overrides the chat value). The llama-cpp engine resizes its
    context in place to honour the request, clamped to the model's declared limit; Auto keeps the
    engine default.
- **Phase 8 final pass**: context docs audited against the shipped code; full workspace gate run.
  Web **285 files / 3,190 tests**, server **245 files (244 passed, 1 skipped) / 3,742 tests**,
  shared **420 tests**, all typechecks, and lint with `--max-warnings 0`.

## Remaining

1. **Socials** — account-level testing with real connected accounts, and the visual regression.
2. **Phase 7** — GGUF audio (the engine exposes no audio APIs). The MCP host and mmproj image
   payloads landed above; an MCP management UI can follow the agent-editor read-only list.
3. **Coverage floors** — `test:coverage` still reports pre-existing branch gaps in
   `adapters/base.ts`, `cloud/anthropic.ts` and `openaiCompatible.ts` after the Phase 7 tool/vision
   work. The tests pass; those per-file floors need cases before the CI coverage gate is green.

## Assumptions made while implementing

- The manual `POST /api/agents/:id/run` endpoint is **kept** for schedules/API callers; only the
  UI buttons were removed.
- JAYNE is **kept** in the seed; onboarding can introduce it rather than replacing it.
- The prompt library stays local until its storage decision is made.
- MCP starts with stdio; HTTP is deferred with the rest of Phase 7.
- Custom System theme ships as the accent colour only; per-theme custom surfaces are not guessed.
