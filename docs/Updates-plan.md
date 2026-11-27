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

The current tree passes all of them: **269 web test files / 3,100 tests**, the affected server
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
  persisted `runs` → `history` mapping.
- **Skills History** tab lists recorded runs with trigger/status/duration and pages 10 at a time.
- **Agents**: Run buttons removed from card/list/Overview; status is an Available/Disabled
  checkbox and `active` is labelled **Available**; the TTS/STT pickers list every installed
  audio model, not Qwen3 only.
- **Chat** is responsive below `lg` (session rail is an overlay).
- **Calendar** rail is an overlay below `md`; the view switcher does not shrink.
- **Projects**: a focused **New project** modal (name, description, accent) replaces the shared
  drawer; `Project.color` draws the card's 3 px top border.

## Remaining

1. **Custom System theme** — a custom accent/surface palette under System (deferred; the
   token-editor decision was not made).
2. **Shared parameters UI** — `ParamsPanel`/`ModelPill` on Calendar and other non-generation
   panels; the existing `ModelParamsChip`/drawer is unchanged.
3. **Calendar** — richer model/parameters surface and mobile month-grid QA.
4. **Tasks** — inline AI assist and the remaining quick-add affordances.
5. **Chat advanced** — memory modes, tags, file references, rich media, thinking, plan mode,
   multiple-choice, RAG, subagents, prompt/tag tabs on Image/Audio/Video/3D.
6. **Onboarding** — forced admin setup and the first-run wizard; JAYNE is still seeded and
   introduced by the existing workspace.
7. **Socials QA** and the full visual regression pass.
8. **Phase 7** — llama-cpp + Anthropic tool calling, mmproj vision, GGUF audio, MCP host
   (stdio; HTTP transport still an open decision).
9. **Phase 8** — remaining doc updates and a final end-to-end pass.

## Assumptions made while implementing

- The manual `POST /api/agents/:id/run` endpoint is **kept** for schedules/API callers; only the
  UI buttons were removed.
- JAYNE is **kept** in the seed; onboarding can introduce it rather than replacing it.
- The prompt library stays local until its storage decision is made.
- MCP starts with stdio; HTTP is deferred with the rest of Phase 7.
- Custom System theme is deferred rather than guessed.
