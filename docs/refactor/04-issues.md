# Issues — LoFi AI Studio (Phase 3)

> **Pre-refactor snapshot — see `08-completion.md` for current status.**
>
> This is the Phase-3 analysis that *drove* the refactor. Nearly everything below
> has since been fixed by Steps 0–14 of `07-refactor-plan.md`; the CRITICAL and
> HIGH items in particular are all resolved. It is kept as the historical record of
> what was wrong and why each step exists — **not** as a to-do list. The
> still-open items are listed under "Deliberately still open" in
> `08-completion.md`.

Grouped by category, tagged **Critical / High / Medium / Low**. "Bug/risk" marks
real correctness/security/data issues; the rest are style/consistency.

## Security

- **CRITICAL — API keys are not really encrypted.** `services/cloudKeys.ts:9` derives
  its XOR keystream only from `ENCRYPTION_KEY`, which defaults to a hardcoded public
  string (`'lofiaistudio-default-key-change-in-production'`). The generated `iv`
  (line 12) is never used in the keystream — it's only prepended for storage. Anyone
  who reads `~/.lofiaistudio/lofiaistudio.json` (or knows the default) can recover
  every stored cloud-provider API key. *(bug/security)* — Resolution: a `KeyProvider`
  (env override → OS keychain via `@napi-rs/keyring` → `0600` file) with versioned
  ciphertext (`06-conventions.md` §4, `07` Step 1).

- **MEDIUM — `passwordHash` in the public `User` type.** `packages/shared/src/types/users.ts:16`
  documents it "never serialized", but it lives on the shared type returned to clients;
  only `auth.ts` `toPublicUser` strips it. A future serializer that forgets the
  whitelist leaks hashes. *(risk)*

- **LOW — password hashing JSDoc is self-contradictory.** `services/auth/password.ts`
  header says "N=2^15" (line 10) while the code comment says "N=2^14" and `N = 16384`
  (2^14). Doc drift only. *(style)*

## Localhost security gaps (new — not in the first pass)

- **HIGH — the server binds all interfaces and trusts localhost implicitly.**
  `apps/server/src/index.ts` `server.listen(PORT)` passes no host, so it binds
  `::`/`0.0.0.0`, exposing `/api`, the code runner, HTTP skills and file endpoints to the
  LAN. `cors()` in `app.ts` only restricts browser `Origin`; non-browser clients and
  DNS-rebinned origins are unaffected. *(risk)*

- **HIGH — no per-launch bearer token.** Any local process (or any website, via a rebind)
  can call `/api` and `/ws`; only the optional user-account auth gates them. *(risk)*

- **MEDIUM — no `Host` header allowlist.** DNS rebinding is undefended: a request carrying
  `Host: attacker.com` that reaches `127.0.0.1` is served. *(risk)*

- **MEDIUM — no SSRF limits in `httpSkillExecutor`.** A skill can fetch
  `http://127.0.0.1:…`, link-local (`169.254.169.254`), or other internal addresses, and
  follows redirects without re-checking the target. *(risk)*

- **Resolution**: the whole set is addressed by `07` Step 6 (per-launch bearer token,
  Host/Origin allowlists, `127.0.0.1` bind with LAN opt-in, SSRF limits) and `06` §11.

## Data integrity / persistence

- **HIGH — synchronous full-file DB writes on every mutation, with swallowed errors.**
  `db/index.ts` `saveDatabase` (117) does a blocking `writeFileSync` of the entire
  store on *every* `add`/`update`/`delete`, and its `catch` only logs. `loadDatabase`
  (105-114) swallows a corrupt/unparseable file and silently returns an empty DB.
  Risk of data loss and silent reset. *(bug/risk)* — Resolution: SQLite via Drizzle makes
  corruption a hard error, never a silent reset (`06-conventions.md` §14, `07` Step 5).

- **MEDIUM — `touchSession` rewrites the whole DB per authed request.**
  `services/auth/sessions.ts:72` → `updateInCollection` → `saveDatabase` on every
  request through `requireAuth`. *(risk/performance)*

- **LOW — collection persistence "mutate + re-set to force save" hack.**
  `EmailSendService.ts`/`EmailSyncService.ts` `persist()`/`setCollection` re-set the
  same array to trigger `saveDatabase`, instead of using `addToCollection`. *(style)*

## Correctness / bugs

- **HIGH — `routes/api/workflowComfyUI.ts` is half-finished / likely dead.** The
  `req.locals.workflow` path is never populated (line 26), and the fallback does a
  **relative** `fetch('/api/workflows/'+id)` (line 30) which has no origin in Node and
  throws. Comment "Load from DB via adapterRegistry would go here" (24). Mounted as a
  second `/workflows` router in `api.ts:69`. *(bug/dead code)*

- **HIGH — generation routing is inconsistent: some modalities can't use cloud.**
  `text/image/3d` go through `runStudioResponse` (cloud-capable), while `video.ts` and
  `audio.ts` call local adapters directly via `resolveVideoModel`/`resolveAudioModel`
  and have no cloud path. *(behavior/consistency)*

- **MEDIUM — `scheduler/cronParser.ts` is not a real cron parser.** Only handles
  `*/N` (minute field) and `M H` numeric forms; any other valid 5-field cron silently
  falls back to "+30 min" (line 7). The UI implies full cron support. *(bug)*

- **MEDIUM — `routes/api/chat.ts` summarize bypasses the adapter registry.** Hardcodes
  `process.env.OLLAMA_ENDPOINT || 'http://localhost:11434/api/chat'` (264) and
  `session.modelId || 'gemma2:2b'` (269) — no cloud, no llama.cpp, no transformers. *(bug)*

- **MEDIUM — qwen3 `getModels` swallows errors and returns defaults.**
  `qwen3-asr.ts:99-103`, `qwen3-tts.ts:107-111` — a down wrapper silently shows a
  default model that isn't actually reachable. *(risk)*

- **MEDIUM — `AudioAdapter` forces both STT and TTS on every audio adapter.**
  `qwen3-asr.ts:154` and `qwen3-tts.ts:134` implement the unsupported direction by
  `throw`. Interface-segregation issue; a misrouted request fails at runtime instead
  of being prevented by types. *(risk)*

- **LOW — Mojibake/encoding corruption in comments and a user-facing constant.**
  `agentTools/constants.ts:4` `TOOL_SYSTEM_HINT` contains `â€"` instead of `—`, and
  `runner.ts` comments (`â"€â"€`, lines 73/247) are corrupted box-drawing chars. The
  `TOOL_SYSTEM_HINT` corruption leaks into the prompt sent to models. *(bug)*

- **LOW — `openai.textToImage` ignores `negativePrompt` at the API** and returns
  `seeds: []` (`adapters/cloud/openai.ts:135,153`). *(behavior)*

- **LOW — `responses.ts` hardcodes `duration: 0`** for audio results (301, 324) instead
  of using the adapter-returned duration. *(bug/placeholder)*

## Duplication (see 05 for full clustering)

- Role union defined 4× (`auth.ts`, `users.ts`, `organizations.ts`, `projects.ts`).
- `SmartReplyOption`/`WritingStyle` duplicated shared vs `EmailAIService.ts`.
- `emailThreadParser.ts` byte-identical server vs web.
- ComfyUI workflow CRUD duplicated 3× (server routes) + 3× (web services).
- SSE streaming loop duplicated 6×.
- `persistXxxOutputs` duplicated 4×.
- `findModel`/`resolveXxxModel` duplicated (registry vs `modelResolver.ts` vs
  `workflowRunner.ts`).
- `generateId`/UUID helpers duplicated 4×.


## Consistency / naming

- **MEDIUM — two styling systems coexist.** Tailwind+Radix+`cva` (`ui/button.tsx`,
  `ModelSelector.tsx`) vs a hand-rolled `orch-*` CSS class system + inline `style={{}}`
  (`ui/dialog.tsx`, `ui/field.tsx`, `SimpleGrid.tsx`, most panels). `@radix-ui/react-dialog`
  is a dependency but `ui/dialog.tsx` is a custom promise-based dialog. *(style)*

- **MEDIUM — two model-selection mechanisms.** Legacy `ModelSelector.tsx`
  (`modelStore.models/selectedModel`) vs the newer `providers`/`selectedProvider`/
  `selectModelForProvider` path used by panel `ProviderSelect` + model cards. *(style)*

- **MEDIUM — error envelope inconsistent.** `respond`/`fail` helpers in refactored
  routes vs hand-rolled `res.json({success,error})` in `chat.ts`/`auth.ts`/
  `organizations.ts`/`settings.ts`/`cloudProviders.ts`/`storage.ts`/`code.ts`. *(style)*

- **LOW — server service naming mixed.** `Email*Service.ts` (PascalCase) vs
  `audioOutputs.ts`/`cloudKeys.ts` (lowerCamel). *(style)*

- **LOW — import style mixed in shared tests** (extension-less `./emailProviders`
  vs `.js` in source). *(style)*

- **LOW — `Date` vs ISO-`string` timestamp typing inconsistent** (`types/chat.ts`,
  `types/models.ts`), requiring `reviveDateFields` on the client. *(style)*

## Dead code / artifacts

- **LOW — `smoke.test.ts`** is `expect(true).toBe(true)` — dead placeholder.
- **LOW — `components/ui/hooks.ts`** `useStarredIds`/`useItemTags` are `@deprecated`
  (logic now in `stores/shared/*`).
- **LOW — `stores/index.ts`** `useNeovimStore` deprecated alias.
- **LOW — commented-out nav entries** in `components/layout/navigation.ts` (22, 25-32, 57)
  and hardcoded `badge: '0'` placeholders.
- **LOW — `ponytail:` comment artifacts** in `lib/storage.ts:22`, `lib/htmlSanitizer.ts:46`.
- **LOW — trailing whitespace** in adapter import blocks (`base.ts`, `ollama.ts`) and
  misindentation (`responses.ts:298-326`, `EmailAIService.ts:53,224`, `codeStore.ts`,
  `orchestrationStore.ts:225`).
- **LOW — `agentChatTools.ts`** is a 5-line re-export barrel (legacy surface, still
  imported by `groupChatOrchestrator.ts`).
- **INFO — `.kilo/worktrees/popular-cobra`** is a detached-HEAD worktree copy maintained
  by an external tool; out of scope but worth a `.gitignore`/doc note.

## Missing / gaps

- **LOW — `Job` union has no `Model3DJob`** even though 3D generation exists
  (`types/jobs.ts`).
- **LOW — runtime ids `a1111`, `svd`, `animatediff` have no adapter**; cloud ids
  `stability-ai`, `elevenlabs`, `replicate`, `fal-ai`, `together-ai` have no adapter
  (`adapters/index.ts`, `adapters/cloud/index.ts`). Dead union members.
- **LOW — `WorkflowVersion`/`ProjectVersion` have redundant `version` + `versionNumber?`**
  (`types/workflows.ts:89-90`, `types/projects.ts`), and `workflows.ts` redefines a
  local `WorkflowVersion` (28-39).

## Web review additions (Step 0)

- **MEDIUM — `MarkdownRenderer` link XSS risk.** `components/panels/chat/MarkdownRenderer.tsx`
  renders markdown via `dangerouslySetInnerHTML`; link `href`s are only quote-escaped
  (`escapeAttr`, 18), not scheme-checked — a `[x](javascript:…)` link in model/assistant
  output renders as a live `<a href>`. `lib/htmlSanitizer.ts` does the scheme check but
  is not used here. *(security)*

- **MEDIUM — styling migration is larger than the spot-check implied.** The *entire*
  panel/chat/layout layer uses `orch-*` + inline `style={{}}` + `var(--*)`; only
  `ui/button.tsx`, `ui/dialog.tsx`(partial), `shared/ExecutionModeToggle.tsx`,
  `shared/ModelSelector.tsx`, and `integrations/CloudProvidersPanel.tsx` touch Tailwind.
  Step 11 (Tailwind) is effectively a full-UI restyle. *(scope)*

- **MEDIUM — raw `fetch()` in a component.** ~~`integrations/CloudProvidersPanel.tsx`
  (24/46/71/89) bypasses `api()`/a service — violates the documented I/O convention.~~
  **Resolved.** The panel (now `integrations/IntegrationsPanel.tsx`) reads through
  query hooks and writes through `api()` / the channel service; the finding was already
  stale when the rewrite landed. See `docs/integrations.md`.

- **LOW — `formatBytes`/relative-time/blob-download duplicated** — byte formatter ×4,
  relative-time ×2 (`lib/format.formatTime` vs `ui/feedback.relativeTime`), blob-download
  ×5 (`ui/dialog.triggerDownload`, `lib/emailAttachments.saveBlob`,
  `lib/services/activityExport.downloadBlob`, `ChatMessage.downloadAsFile`,
  `image/hooks/useImageDownloads.downloadImage`).

- **LOW — `generateId`/`generateToken` in `workflows/workflowHelpers.ts:35-47`** add to
  the UUID/token duplication cluster.

- **LOW — `.js` extension imports** in the `components/panels/chat/**` folder
  (`./GroupChatPanel.js`, `../../../ui/field.js`) — inconsistent with the extension-less
  web convention.

- **RESOLVED — `useStarredIds`/`useItemTags`** are no longer used: `AgentsPanel` and
  `SkillsPanel` both read the store slices (`useAgentListPrefs` / `useSkillListPrefs`)
  from `stores/listPrefsStore.ts`.

- **LOW — dead code**: `ActivityPanel` duplicate wrapper + commented charts;
  `ProjectsPanel` unused store destructures + dead `selectedProject`; `DashboardPanel`
  hardcoded `"Brandon"`; `RolesPanel` is a non-persisted prototype; `useAppDialog` +
  inline confirm modals duplicate `@radix-ui/react-dialog`.

- **RESOLVED — editing an agent silently erased its project access.** The shared
  drawer's `buildDrawerPayload` returned only four of the six `AgentCapabilities` flags
  (`skillRead`/`Create`/`Update`/`Delete`), and an update merges `{ ...existing, ...patch }`
  — so the patch's `capabilities` object *replaced* the stored one and `projectRead` /
  `projectWrite` were dropped on every save. The runner reads those flags
  (`agentTools/projectTools.ts`), so this was real lost function. Found while writing the
  editor's payload builder; all six are written now, and the Permissions section offers
  all six. Covered by `agentEditorHelpers.test.ts` ("writes every capability the runner
  honours") and `AgentLightbox.test.tsx` (granting project write, then `Ctrl+S`).
