# Panel Pattern

How the panels under `apps/web/src/components/panels/` are structured. This is a
worked recipe, not a spec — `refactor/06-conventions.md` is the authoritative
convention list and `refactor/07-refactor-plan.md` tracks the migration.

Applied across the panel set: Audio, Text, Image, Video, Model3D, Inbox, the
entity-list panels (Agents, Skills, Users, Projects, Tasks, Models, Storage,
Activity, Settings, Workflows) and the app shell (Layout, CommandPalette,
QuickDrawer).

## The problem this solves

Panels used to grow one "god hook" per domain — a 475-line `useAudioPanel()`
returning ~100 values that the panel root destructured and threaded into tab
components through 45-prop interfaces full of `as any` casts. Most of that state
already lived in the domain zustand store, so the threading was pure overhead.

## The rules

1. **Domain state lives in the zustand store.** Parts subscribe directly with
   narrow selectors (`useStore((s) => s.mode)`), never via props from the panel
   root. Stores are the single public entry point for app state (see
   `apps/web/src/stores/README.md`).
2. **Ephemeral UI state is colocated.** If a value (dialog input, open flag,
   `copiedId`, a card's `tagInput`) is used by exactly one component, it is
   `useState` *inside that component*, not in a shared hook — `AgentCard` owns
   its tag input; the panel root owns only what crosses component boundaries.
3. **Only true cross-component state stays at the panel root** — the active tab,
   the selected entity, and shared dialog flags. The root passes these down as a
   small, fully-typed prop set; if that set starts growing, reach for a context or
   a UI store slice (see `orchestrationUi.ts`).
4. **Shared behavior becomes one focused hook** in the panel's `hooks/`, called
   once from the root when it has effects, or per-consumer when it is pure
   derivation:
   - `useAudioModels` — fetch + auto-select effects (root) and a pure
     `useAudioModelLists` derivation (leaf components)
   - `useAudioRecorder` — MediaRecorder lifecycle and local recording state
   - `useAudioGeneration` — actions via `lib/services/*Service` (never inline
     `fetch` in a component or hook); shared `isProcessing`/`errorMessage` live
     in the store so several flows can read and write them
   - `useAudioPlayback` — module-level singleton `<audio>` element instead of
     ref-drilling
   - `useAudioHotkeys` / `useInboxHotkeys` — keydown effects parameterized by
     callbacks (`c` compose, `r` sync all, `1`-`6` folders, `j`/`k` move,
     `e` archive the open message, `/` focus search, `Esc` close)
5. **Pure logic is extracted and unit-tested** — e.g. `historyFilter.ts` next to
   `historyFilter.test.ts`. Components only wire state into it.
6. **Dead code goes.** State nothing renders, props destructured but never used,
   setters with no UI, commented-out JSX. `tsc --noEmit --noUnusedLocals
   --noUnusedParameters` is the fastest way to find it.
7. **Typing follows the store, not the hook.** Import `AudioResult`, `AudioMode`,
   `AudioParams` etc. from the store / `@lofiaistudio/shared` so no `as any`
   seams are needed anywhere.
8. **Styling is Tailwind utilities over the theme tokens** —
   `bg-[var(--bg-1)]`, `text-[var(--text-2)]`. The legacy `.orch-*` component
   classes are retired; prefer the `ui/` primitives (`Field`, `SubTab`,
   `feedback`, `dialog`, `popover`, …) over new bespoke markup.

## File layout (per panel)

```
panels/<panel>/
  <Panel>Panel.tsx        # root: header, subtabs, hotkeys, cross-component flags
  types.ts                # panel-local types (e.g. tab names)
  hooks/                  # focused hooks (see rule 4)
  parts/
    <Panel>Tab.tsx        # per-tab layout orchestrators (~80 lines)
    <tab>/…               # tab sections, each owning its local state
    shared/…              # small reused controls that own their feedback state
```

## Worked example: the Inbox

The Inbox was redesigned into the three-column, AI-first layout from
`docs/LoFi AI Studio · Inbox redesign.html`, keeping the pattern intact:

```
panels/inbox/
  InboxPanel.tsx          # top bar (search + sync + compose) + 3-col shell
  inboxHelpers.ts         # pure derivations, incl. the smart-view filters
  parts/
    AccountRail.tsx       # sidebar: folders, smart views, accounts
    MessageList.tsx       # All/Unread/Priority tabs + rows (owns load effect)
    MessageDetail.tsx     # reading pane: action bar, summary, reply
    SummaryCard.tsx       # "✦ Summary · On-device" + chip row
    ReplyBox.tsx          # inline quick reply (tone-aware AI draft)
    ScheduledEmails.tsx   # queued mail
  hooks/useInboxHotkeys.ts
```

`InboxPanel.tsx` stays a thin orchestrator over those parts. The only state left
at the root is what is genuinely cross-component: the selected message, the two
modals, and the search-input ref the `/` hotkey focuses. Everything else the
parts read straight from `inboxStore` — including the two filters that drive the
new layout, `smartView` (`needs-reply` | `bills` | `fyi` | `null`) and `listTab`
(`all` | `unread` | `priority`), which the sidebar, the list and the hotkeys all
need, so they live in the store rather than being prop-drilled.

The AI affordances map onto endpoints that already existed — no new backend:
`classifyMessage` feeds the smart-view tags, `summarizeMessage` fills
`SummaryCard`, and `generateSmartReplies` backs `ReplyBox` (the tone picker
selects one of the three returned replies). "Create task" / "Add to calendar"
are honest toasts until those stores are wired.

## Worked example: the Chat panel

The Text panel was redesigned into the three-column, session-first layout from
`docs/LoFi AI Studio · Chat redesign.html` and renamed **Chat** (the route stays
`/text`; only the label changed). The pattern is unchanged:

```
panels/chat/
  ChatPanel.tsx            # root: header, segmented tabs, params/search flags, setup effects
  types.ts                 # ChatPanelTab, TextTemplate, channel types
  chatSessionHelpers.ts    # pure: sessionTitle, sessionPreview, groupSessionsByRecency
  hooks/
    useChatStream.ts       # submit / stop / retry — the generation controller
    useChatHotkeys.ts      # Cmd/Ctrl+K search, Escape
  parts/
    ChatHeader.tsx         # title + segmented tabs (live counts) + search/export/new
    ChatSidebar.tsx        # New chat + Pinned/Today/Earlier + "View all N →"
    ChatThread.tsx         # thread header (model chip → drawer) + hero + messages + composer
    ChatParamsDrawer.tsx   # right overlay wrapping TextParamsPanel
    TextChatTab.tsx        # tab orchestrator: sidebar beside thread
    TextHistoryTab.tsx     # search + grouped list + Rename/Branch/Resume/Delete
    TextTemplatesTab.tsx   # card grid + "New from current setup"
    channels/…             # local-only channels: list, platform grid, add dialog
```

`ChatPanel.tsx` stays a thin orchestrator: the active tab, the params drawer and
the search overlay are the only cross-component state. Everything else the parts
read straight from `chatStore` / `channelsStore`.

Two decisions worth remembering:

- **Session metadata lives in the store.** `hydrateFromServer` uses
  `fetchChatSessions()` (the list endpoint already returns names, timestamps and
  message counts) and keeps them in `sessionMeta`, so the sidebar can group and
  title sessions without an N+1. Pinned sessions are a **client-side** list
  (`pinnedSessionIds`, persisted) rather than a server field.
- **Generation is a hook, not a component.** `useChatStream` owns submit, stop
  and retry so the composer and the per-message Retry action share one path.
  Retry drops the target message *and* everything after it before re-sending, so
  the prompt is never duplicated in the re-sent history.
- **Channels are honest.** `channelsService.verifyChannelToken` returns
  `ok: false` with a reason until real relays ship, so a saved channel shows
  **Local**/**Paused** instead of a fake "Live".

## Worked example: the Workflows panel

The Workflows panel was redesigned into the editor-first layout from
`docs/LoFi AI Studio · Workflows redesign.html`. The pattern is unchanged:

```
panels/workflows/
  WorkflowsPanel.tsx        # thin root: header + tab bodies + the import file input
  types.ts                  # WorkflowTab, InspectorTab, NodeRunStatus, EditorSelection
  nodeCatalog.ts            # pure: node type → category, colour, label, picker entries
  nodeCard.tsx              # ReactFlow half: icons + the node card
  workflowHelpers.ts        # existing pure helpers (import / convert / round-trip)
  workflowEditorHelpers.ts  # pure: run → statuses + log, dirty tracking, last-run map
  hooks/
    useWorkflowEditor.ts    # graph, selection, dirty, save, run (ReactFlow-owned state)
    useWorkflowHotkeys.ts   # f fit · Tab add · Del · Cmd+S · Cmd+Enter · Esc
  parts/
    WorkflowHeader.tsx      # title + SubTabs with live counts + Export / Import / New
    WorkflowCardsView.tsx   # All workflows as cards (Active/Off · nodes · last run)
    editor/
      WorkflowEditorTab.tsx # toolbar + canvas + inspector + log
      EditorToolbar.tsx     # name draft, ● Unsaved, Active switch, Save
      WorkflowCanvas.tsx    # ReactFlow + the mock's floaters + the picker anchor
      NodePicker.tsx        # searchable picker (replaces the old palette dropdowns)
      InspectorPanel.tsx    # overlay: Parameters / Settings / Output
      ExecutionLog.tsx      # run-derived log drawer
```

Three decisions worth remembering:

- **The canvas is not a store slice.** Nodes and edges are ReactFlow's own
  imperative state, so they live in `useWorkflowEditor` — the same reasoning as
  `useAudioRecorder`. `workflowsStore` keeps only the persisted view state (the
  active tab and the open workflow), which the header, the cards and Versions all
  read; `selectedNodeId`, the picker anchor and the inspector tab stay colocated.
- **One visual registry, not three.** `nodeCatalog.ts` owns the category, colour
  and label per node type and derives the picker rows from that same table;
  `nodeCard.tsx` owns only the icons and the card. The old palette, the node head
  gradient and the inspector badge each carried their own colour table.
- **The editor does not fake progress.** `WorkflowRun.output` is keyed by node id,
  so per-node status, the Output tab and the execution log are all derived from the
  returned run record. The log footer says "not a live tail", a node type the
  runner never emits output for says so instead of showing an empty box, and
  "Test step" is absent because the runner has no single-node endpoint — the
  inspector's button reads "Execute workflow" and says why in its tooltip.

## Worked example: the Projects panel

The Projects panel was redesigned into the gallery + editor layout from
`docs/LoFi AI Studio · Projects redesign.html`. The pattern is unchanged:

```
panels/projects/
  ProjectsPanel.tsx          # thin gallery root: filters, cards, bulk actions
  ProjectEditorPage.tsx      # thin editor root + its view (ReactFlowProvider)
  types.ts                   # ProjectGalleryView, ProjectStatusFilter, ProjectEnvFilter, EditorEnvFilter, EditorSelection
  projectCatalog.ts          # pure: node type → category, colour, label; palette entries; REFERENCE_PROJECT_ID
  projectNodeCard.tsx        # ReactFlow half: icons + the node card
  projectGraphHelpers.ts     # pure: flow conversions, nodeEnvironment, card stats, preview, filters
  projectEditorHelpers.ts    # pure: dirty tracking + the export payload
  hooks/
    useProjectEditor.ts      # graph, selection, dirty, save, export (ReactFlow-owned state)
    useProjectEditorHotkeys.ts # f fit · Tab add · Del · Cmd+S · Esc
  parts/
    ProjectGalleryHeader.tsx # PageHeader + grid|list toggle + New project
    ProjectFilterBar.tsx     # status chips with real counts · search · environment select
    ProjectCard.tsx          # preview, hover checkbox, badges, chips, footer actions
    ProjectPreview.tsx       # the thumbnail, from projectPreviewLayout()
    ProjectStatusBadge.tsx   # the status pill (card + editor toolbar)
    ProjectBulkBar.tsx       # Archive / Export / Delete / Clear
    editor/
      ProjectEditorToolbar.tsx   # ← Projects · name · status · ● Unsaved · env seg · health · Save
      ProjectCanvas.tsx          # ReactFlow + the mock's floaters + the picker anchor
      ProjectResourcePicker.tsx  # searchable picker (replaces the old drag palette column)
      ProjectInspectorPanel.tsx  # overlay: name, environment, notes, connections + NodeConfigEditor
      EditorHealthPopover.tsx    # runtime status rows, from the shared runtimes query
```

Four decisions worth remembering:

- **The editor stayed a route, not a tab.** `/projects` is the gallery and
  `/projects/:projectId` is the editor, so "Open editor" and "← Projects" are
  navigations. That is the repo's "the URL is the source of truth for navigation"
  rule (see `routes/routePaths.ts`), and it keeps deep links, refresh and
  back/forward working — which the Workflows panel does not need because its
  editor was never a route. Nothing in `router.tsx` changed.
- **The gallery's view state is a small store, the graph is a hook.**
  `projectsStore` keeps only what crosses component boundaries — the persisted
  grid/list layout, the two filters, the search text and the selection — so the
  header, the filter bar, the cards and the bulk bar subscribe directly.
  `useProjectEditor` owns nodes/edges/selection, which is ReactFlow's own
  imperative state, exactly as `useWorkflowEditor` does.
- **Environment membership is derived, never stored twice.** `ProjectNode` has no
  `env` field: a node belongs to an environment when it *is* an
  `environment.*` node or when its `parentId` points at one.
  `nodeEnvironment()`/`environmentNodeId()` are the single rule, shared by the
  connection guard, the filter's dimming and the inspector's select — which is why
  the inspector moves a node by setting its parent, and disables an environment the
  graph has no node for instead of writing a field nothing reads.
- **The panel does not invent data.** The thumbnail is drawn from the project's own
  nodes and edges (the mock synthesises a graph from the node count, which would
  show a full canvas for a project whose nodes are all stacked at the origin); the
  filter chips show the real collection counts; the health button shows the real
  `connected/total` from `/api/runtimes` (via `useRuntimes`, replacing the old
  hand-rolled `setInterval` cache in `SystemHealthPanel`); and "Reference" is one
  named constant rather than a literal repeated at each call site.

## Verification pass: the Chat and Inbox redesigns

Both were checked against their mocks element by element. They match, with three
deliberate deviations worth keeping:

- **Channels show Local/Paused, not "Live"** — `channelsService.verifyChannelToken`
  returns `ok: false` until real relays ship (see the Chat example above).
- **The Inbox's model pill reads "on-device · local"**, not the mock's
  `llama3.2 · local`: the panel does not assert a model the server has not
  confirmed.
- **The Inbox adds `r` (sync all) and `1`-`6` (folders)** beyond the mock's
  `/ j k e c`.

`MODALITIES.text.label` in `packages/shared/src/index.ts` used to read `Text`
while the app's `VIEW_LABELS.text` read `Chat`; the two now agree. The shared
keyboard predicate moved to `lib/keyboard.ts` (re-exported by `inboxHelpers`) so
the Workflows editor does not import an Inbox module.

## Verification pass: the Projects redesign

Checked against the mock element by element. It matches, with these deliberate
deviations — each one because the mock asserts something the data does not support:

- **The environment filter offers `local` / `staging` / `production`**, not the
  mock's `dev` / `staging` / `prod`: those are the values `Project.environment`
  actually holds. The *node* environment filter in the editor does use
  `dev` / `staging` / `prod`, because that is what `environment.*` node types are
  called.
- **Card counts are real** — the mock's `13 nodes · 2 envs · 0 members` were
  literals; here they come from `projectCardStats`.
- **Create goes through the shared drawer**, not the mock's inline modal, the same
  affordance every other panel uses for "New …". The mock's "Start from: Reference
  project" is not carried over yet: it needs either a template endpoint or a
  client-side copy of the reference project's graph, and it would touch the shared
  `QuickDrawer`.
- **Bulk Delete is kept** (behind `useAppDialog`'s confirm) alongside the mock's
  Archive / Export / Clear, rather than dropping capability the old panel had.
- **The picker lists what the catalogue defines** — the mock's emoji per category
  are Lucide icons here, matching the node card.

## Hotkey/Escape ownership

Each component handles Escape for the overlays *it* renders (e.g. the TTS
template menu). The panel-root hotkey hook only handles overlays it knows about
(selected detail, shared dialogs). Order: topmost-first, checked per owner.
