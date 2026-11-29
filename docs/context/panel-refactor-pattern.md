# Panel Pattern

How the panels under `apps/web/src/components/panels/` are structured. This is a
worked recipe, not a spec — `refactor/06-conventions.md` is the authoritative
convention list and `refactor/07-refactor-plan.md` tracks the migration.

Applied across the panel set: Audio, Text, Image, Video, Model3D, Code, Inbox, the
entity-list panels (Agents, Skills, Users, Projects, Tasks, Models, Storage,
Activity, Settings, License, Workflows, Integrations) and the app shell (Layout, CommandPalette,
QuickDrawer — which still owns the drawer for four kinds and delegates `agent` and
`integration` to the panels' own editors).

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
  types.ts                 # ChatPanelTab, TextTemplate, ChatPromptTemplate, channel types
  chatSessionHelpers.ts    # pure: sessionTitle, sessionPreview, groupSessionsByRecency
  chatPromptHelpers.ts     # pure: suggested prompts for the empty state
  hooks/
    useChatStream.ts       # submit / stop / retry — the generation controller
    useChatHotkeys.ts      # Cmd/Ctrl+K search, Escape
  parts/
    ChatHeader.tsx         # title + segmented tabs (live counts) + search/export/new
    ChatSidebar.tsx        # New chat + Pinned/Today/Earlier + "View all N →"
    ChatThread.tsx         # thread header + suggested-prompt hero + messages + composer
    ChatEmptyState.tsx     # four starter prompts that fill the composer
    ChatPromptMenu.tsx     # composer Prompts popup: choose, save current text, manage
    ChatParamsDrawer.tsx   # right overlay positioning the shared ParamsPanel shell
    TextChatTab.tsx        # tab orchestrator: sidebar beside thread
    TextHistoryTab.tsx     # search + grouped list + Rename/Branch/Resume/Delete
    TextTemplatesTab.tsx   # Templates: full setup cards + New template + editable popup
    TextPromptsTab.tsx     # Prompts: prompt-snippet library that fills the composer
    TextTagsTab.tsx        # tagged prompts/replies: search, tag chips, session jump
    ChatFileReferenceDialog.tsx # Storage picker for path-only file references
    chatTags.ts            # pure tag collection + filtering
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
- **Channels are server-backed.** `channelsService.verifyChannelToken` is gone:
  the relay lives on the server (`apps/server/src/services/channels/`) and the
  tab reads it through `lib/queries/channels.ts`. The bot token is encrypted at
  rest and only ever returned masked, so the tab shows the relay's real phase
  (Live / Connecting / Reconnecting / Paused / Error) instead of a local guess.
  See `docs/channels-telegram.md`.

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
- **The Inbox's model pill is the shared `ModelParamsChip`**, not a static
  "on-device · local" label: clicking it opens the same model + parameters drawer
  the Chat panel uses, and the Inbox's AI calls now send that selection (see the
  shared-params note above).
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
  affordance every other panel uses for "New …" (the Agents panel is the one
  exception — its editor is its primary surface, see below). The mock's "Start from:
  Reference project" is not carried over yet: it needs either a template endpoint or a
  client-side copy of the reference project's graph, and it would touch the shared
  `QuickDrawer`.
- **Bulk Delete is kept** (behind `useAppDialog`'s confirm) alongside the mock's
  Archive / Export / Clear, rather than dropping capability the old panel had.
- **The picker lists what the catalogue defines** — the mock's emoji per category
  are Lucide icons here, matching the node card.

## Worked example: the Calendar panel

The Calendar panel was built from `docs/LoFi AI Studio · Calendar.html` as a new
panel (not a refactor), so it is the pattern applied from the start:

```
panels/calendar/
  CalendarPanel.tsx          # thin root: header + rail + view switch + detail + modal
  types.ts                   # CalendarView, CalendarEventView, EventDraft, InboxSuggestion
  calendarHelpers.ts         # pure: dates, lanes, conflicts, free slots, quick-add, agenda, overlays
  calendarCatalog.ts         # pure: source → colour/label/kind, and the honest account status
  hooks/useCalendarHotkeys.ts # / quick-add · t today · n new · d/w/m/a views · Esc
  parts/
    CalendarHeader.tsx       # Today · ‹ › · title · view seg · quick-add · model pill · New event
    CalendarRail.tsx         # composes the three rail sections
    MiniMonth.tsx            # month mini-grid (click focuses the day)
    CalendarList.tsx         # source checkboxes + "Add account in Inbox"
    InboxSuggestions.tsx     # real suggestions: Add to calendar / Dismiss
    WeekGrid.tsx             # day/week time grid: 07–21, lanes, now-line, conflict marker
    MonthGrid.tsx            # 6×7 grid, ≤3 chips + "+N more"
    AgendaList.tsx           # upcoming, grouped by day
    EventDetailPanel.tsx     # conflict + free slot, linked email, prep brief, edit/delete
    EventModal.tsx           # title/date/start/end/calendar + free slot (ui/Field + Input/Select)
```

Four decisions worth remembering:

- **A new collection, not a new store of truth.** Events are a
  `calendarEvents` collection on the server, so `useCollection` /
  `createEntity` / `updateEntity` / `deleteEntity` and the whole panel's write
  side came for free; the panel's own store holds only UI state. The one
  convention cost is that the title is stored as `name` (the generic CRUD
  requires it and uses it in the activity message), which is why `calendarEvents`
  joins `NAMED_ON_CREATE`.
- **Sources are derived.** `calendarSources()` builds the rail from the built-ins
  plus the connected Inbox accounts, and the "Agents & workflows" calendar is an
  overlay computed from the real `tasks` collection — never a second copy of the
  data. `CalendarEventView.readOnly` is what the grid and detail panel branch on,
  so a scheduled run is visibly not editable.
- **The panel does not invent data.** No calendar sync exists, so account
  calendars read *"calendar sync not connected"* and cannot receive events; the
  suggestions come from mail the inbox AI has already read (empty state otherwise);
  "Prep me" reuses the inbox summary of the linked email; and the model pill shows
  the real selected model or "on-device · local".
- **The keyboard stays in one hook.** `useCalendarHotkeys` owns `/ t n d w m a`
  and Escape (Escape is checked before the editable-target guard so it still
  closes the modal from a text field), keeping the root out of the keydown
  business.

### Verification pass: the Calendar redesign

Checked against the mock element by element. It matches, with these deliberate
deviations — each because the mock asserts something the data does not support, or
because the markup would not be accessible:

- **Email-account calendars report their real state**, not the mock's
  `Gmail · live`: the rail reads the server's `CalendarSyncState`, so an account
  shows *"Connect this calendar to sync it"* (Microsoft, which needs a second
  consent), the server's own `lastError`, or `<calendar> · synced` — never a sync
  that has not happened. They also start unticked.
- **The model pill is the shared `ModelParamsChip`** — the same control the Chat
  and Inbox panels render — so clicking it changes the model and its parameters
  everywhere, and the Calendar's on-device brief uses them. (The mock's
  hard-coded `llama3.2 · local` label is not carried over.)
- **Inbox suggestions are derived from real classified/summarized mail**; the
  mock's two cards are literals.
- **"Prep me" reuses the on-device inbox summary**; the mock prints canned bullets
  from a `setTimeout`.
- **Agent/workflow entries are read-only** overlays from `tasks`, not editable
## Shared: the model pill and its parameters

The Chat, Inbox and Calendar panels all run on the same text model, so they share
one control for it — clicking the pill anywhere opens the same model and
parameter controls:

```
panels/shared/params/
  ModelParamsChip.tsx      # the pill (model · provider) that opens the drawer
  ModelParamsDrawer.tsx    # the right-hand overlay: label + close + children
  ParamsPanel.tsx          # generation rail shell, section tokens + header pill
  TextModelParams.tsx      # provider → model → schema-driven sampling fields
  textRuntimeParams.ts     # per-provider parameter surface (pure, moved here)
```

Three decisions:

- **One selection, not three.** The pill reads
  `modelStore.selectedModel/selectedProvider.text` and the fields write
  `chatStore.parameters` — the values the server already receives with a text
  request. A panel-local selection would have made the Inbox and Calendar pills
  decorative, which is exactly what the earlier "on-device · local" label avoided.
- **The panels' AI calls send it.** `inboxStore` builds `{ modelId, params }` from
  the shared selection for summarize / classify / smart-replies / translate, and
  `EmailAIService` merges it over each method's own defaults — so a request with no
  selection behaves exactly as it did before. `sanitizeTextParams` keeps only the
  numeric knobs, because that value goes straight to an adapter.
- **The chat-only extras stay in the chat panel.** Templates, prompts, the system prompt,
  the voice models, the summary format and chat memory are `TextParamsPanel`'s; the
  shared component is only the model + sampling surface. The panel renders them in the
  shared `ParamsPanel` shell, so the drawer has one icon + "Parameters" heading and one
  close button — never a second bordered header around the body.

The pure schema module moved out of `panels/chat/parts/` for the same reason
`lib/keyboard.ts` did: the Inbox and Calendar panels must not import a Chat module
to render a provider dropdown.

The four generation panels use the sibling `ParamsPanel` shell: Image, Audio, Video
and 3D each render their fields inside it, share its section/range/chip tokens, and
put their save-template action in its footer. The header control is the matching
`ParamsPill`, so the rail looks and behaves the same in all four.


  events.
- **Month cells are not click-to-create.** The mock turns a whole cell into a
  create target; here the date is a real button (focus the day), chips select an
  event and "+N more" opens the day, so nothing nests interactive elements.
  Creating happens in Day/Week, or from "New event" (focused date) — and in the
  week grid the create target is a full-size `<button>` *behind* the events, which
  keeps the mock's click-empty-space-to-add while staying keyboard reachable.
- **The event modal closes with Escape or Cancel, not a backdrop click**, because
  the backdrop handler cannot be expressed accessibly without a focus trap.
- **A conflict marker is real** (`hasConflict`) rather than the mock's per-event
  check against the visible set, and "Find a free slot" moves the event through
  the same `findFreeSlot` the modal uses.

## Worked example: the Auth page

`AuthPage` already existed as one 217-line file holding the card shell, the form
markup, the field state, the submit path and a `renderForm` helper declared
*inside* the component. It is now the pattern applied to a page:

```
panels/auth/
  AuthPage.tsx              # thin root: mode, redirect-if-signed-in, ?email= / ?switch= prefill
  types.ts                  # AuthMode, AuthCredentials
  authHelpers.ts            # pure: canRegister, effectiveMode, credentialsProblem, modeCopy
  hooks/useAuthForm.ts      # fields + submit + submitting (one form's local state)
  parts/
    AuthCard.tsx            # card shell: brand mark, title, subtitle
    AuthForm.tsx            # fields, submit, mode toggle, status chips
    ChangePasswordCard.tsx  # current/new/confirm — also used by the account-menu dialog
```

Three decisions worth remembering:

- **The rules are pure and shared.** `effectiveMode` (registration closes → the
  page falls back to sign-in) and `credentialsProblem` (which reads
  `emailProblem`/`passwordProblem` from `packages/shared/src/authPolicy.ts`) are
  unit-tested functions, not conditionals buried in JSX. The form's hint, its
  `minLength` and the server's guard are now one constant — they used to be three
  independent `8`s.
- **Only the tab-crossing state is at the root.** The page owns the redirect
  effects and the query parameters; the fields live in `useAuthForm`, and the
  submit path (which action to call, and the dashboard navigation) lives there
  too, because the form is its only consumer.
- **`AuthCard` is shared with a dialog.** The account menu's change-password
  dialog renders `ChangePasswordCard` — the same component the page would use —
  rather than a second form that could drift from it.

## Worked example: the Users panel (Members + Roles)

The Users panel gained the Roles tab, and `panels/roles/RolesPanel.tsx` — a
`useState` prototype with no persistence — was folded into it and deleted:

```
panels/users/
  UsersPanel.tsx            # thin root: sidebar, tabs, org-scoped sections
  usersPanelHelpers.ts      # pure: the ?tab= contract (parse / write / org-scoped)
  rolesHelpers.ts           # pure: enabledCount, toggleCapability, initialRoleId, selectedRole
  parts/
    RolesTab.tsx            # the matrix: load, optimistic toggle, reset defaults
```

Three decisions worth remembering:

- **The tab is URL state.** `/roles` now redirects to `/users?tab=roles`, which
  only works if the panel *reads* its tab from the URL. So the tab is
  `parseUsersTab(searchParams.get('tab'))` and `setTab` writes the search string
  back — the same "the URL is the source of truth" rule the router follows for
  navigation, applied to one panel's tabs. `usersTabSearch` writes nothing for the
  default tab, so the base URL stays `/users`.
- **Roles are not org-scoped, so the tab never waits on one.** `RolesTab` renders
  from its own fetch, outside the panel's `isLoading`/`loadError` branch — a
  broken `/api/users` must not blank the permission matrix. That branch is
  `tab !== 'roles' && (…)`, which is exactly the shape the first version got
  wrong: `tab !== 'roles' && isLoading ? … : …` bound the guard to the *first*
  arm of the ternary and let the Members content render under the Roles tab.
- **The optimistic write is the whole map, not a delta.** `toggleCapability`
  returns a new permissions record and the panel PUTs it, because the server's
  validator checks every key and a delta would be judged against the stored row
  anyway. The row is then replaced by the server's answer, or reloaded when the
  write is refused.

## Worked example: the Image panel

The Image panel was redesigned into the composer-first layout from
`docs/LoFi AI Studio · Image redesign.html`. The pattern is unchanged:

```
panels/image/
  ImagePanel.tsx             # thin root: tab, parameters flag, prompt ref, Storage deep-link
  types.ts                   # ImagePanelTab
  imageParamsHelpers.ts      # pure: aspect ratio → dimensions, size clamp, swap, seeds
  imagePromptHelpers.ts      # pure: example prompts, style chips, filenames, Enhance cleanup
  imageHistoryFilter.ts      # existing pure filter/sort (unchanged)
  hooks/
    useImageModels.ts        # workflow-library refresh on mount
    useImageGeneration.ts    # generate (+ per-run prompt/seed overrides)
    useImageActions.ts       # reuse / reference / variation / download / save / delete, in one place
    useImageRuntime.ts       # /api/runtimes status + the reconnect mutation
    useImageEnhance.ts       # "✦ Enhance" through the shared local text model
    useImageSaveToStorage.ts # upload a render into a Storage source
    useImageHotkeys.ts       # Ctrl/Cmd+↵ · / · Esc
    useReferenceImage.ts · useImageDownloads.ts
  parts/
    ImageHeader.tsx          # title + runtime pill + reconnect + SubTabs with live counts
    generator/ImageGeneratorTab.tsx   # rail + results + composer
    generator/ImageParamsRail.tsx     # Model & runtime / Size / Sampling / Image-to-image / Seed / Templates
    generator/ImagePromptComposer.tsx # prompt, negative, reference tile, Prompts menu, aspect + style chips, Enhance, Generate
    generator/ImageResultsGrid.tsx    # empty state · in-flight tile · grid (+ starred/batch row)
    generator/ImageEmptyState.tsx · ImageGeneratingTile.tsx
    generator/ModelSelectCard.tsx · WorkflowCard.tsx   # kept, reused inside the rail
    history/ImageHistoryTab.tsx · HistoryToolbar.tsx
    lightbox/ImageLightbox.tsx · ImageDetails.tsx
    templates/ImageTemplatesTab.tsx · ImageTemplateSaveDialog.tsx
    shared/ImageCard.tsx     # the tile both grids render
```

Four decisions worth remembering:

- **One action surface, one tile.** `useImageActions` is called once at the root and
  handed down as a single object; the generator's grid, the history grid and the
  lightbox all render the same `ImageCard`/`ImageDetails`. A per-tile hook would have
  re-created the generate callback and the storage lookup per image, and three
  near-copies of "use as reference" would have drifted.
- **The lightbox replaced two components, not one.** `ResultsGallery` (generator) and
  the History tab's `ResultDetail` card each showed a selected image; there is now one
  `selectedImage` in the store that both grids write and one lightbox that reads it.
  `viewMode`/`density` (a gallery-display slice nothing rendered) and the never-read
  `selectedImage` write on generation went with them — rule 6.
- **Size became real.** `ImageGenerationParams.width/height` existed but had no UI;
  the aspect chips, the W/H inputs, the ⇄ swap and the 16-px clamp now write it, so a
  "16:9" render is an actual 768×432 request rather than a label.
- **Two new services, both one-shot.** `lib/services/textService.ts` wraps
  `POST /api/text/complete` for Enhance (the Chat panel streams over the WebSocket;
  this needs a single answer) and `lib/services/storageUpload.ts` wraps
  `POST /api/storage/upload/:sourceId` for Save to Storage. The latter needed one
  change to the shared client: `api()` now omits `Content-Type` when the body is
  `FormData`, so the browser sets the multipart boundary itself.

### Verification pass: the Image redesign

Checked against the mock element by element. It matches, with these deliberate
deviations — each one because the mock asserts something the endpoint cannot do:

- **The tab strip is `SubTab`, not the mock's pill `.seg`** — the repo standard that
  the sibling Video/Audio panels and the Workflows header already use.
- **"⏻ Start runtime" is "Reconnect runtimes"**, and it only appears while the runtime
  is offline. `POST /api/runtimes/connect` is `adapterRegistry.connectAll()`: it
  re-probes the configured runtimes and does not launch a process, so "Start" would be
  a claim the endpoint cannot keep. The pill's dot is the real `/api/runtimes` state
  for the selected image provider.
- **No step counter and no progress bar.** `POST /api/image/*` answers in a single
  response with no progress channel, so the in-flight tile shows a spinner and the real
  elapsed time and says so. The mock's `~Ns` ETA is gone for the same reason — there is
  no timing data to compute one.
- **"✦ Enhance" is a real local rewrite.** It calls the shared text model
  (`modelStore.selectedModel.text` + `chatStore.parameters`) through
  `/api/text/complete` and normalises the reply (`normalizeEnhancedPrompt`), rather than
  the mock's `setTimeout` that appended a fixed phrase. With no text model selected the
  button explains that instead of failing.
- **"⤓ Save to Storage" uploads for real** to the Storage panel's active source
  (loading the source list if it has not been read yet) and toasts which source received
  the file; with no source configured the button is disabled and its tooltip says why.
- **The examples are examples.** The empty state's four cards are `EXAMPLE_PROMPTS` —
  static starter ideas, not history — and clicking one only fills the prompt.
- **History keeps its capabilities.** The mock's history is search-only; the toolbar's
  sort, starred filter, batch download and clear-all are kept, over the same grid tiles
  the generator renders.
- **Delete removes the session entry, not the file.** Rendered images live in the store
  for the session (favourites, tags, templates and saved configs persist); the
  confirmation says so, and a file already saved to Storage is untouched.
- **The generation mode is recorded, not inferred.** `GeneratedImage.usedReference` is
  what the lightbox's Mode row reads; the first version inferred it from
  `params.strength`, which has a UI default and would have mislabelled a real
  image-to-image run as text-to-image.

## Worked example: the Audio panel

The Audio panel was redesigned into the two-direction, rail-based layout from
`docs/LoFi AI Studio · Audio redesign.html`. The pattern is unchanged:

```
panels/audio/
  AudioPanel.tsx             # thin root: header, 3 tabs, rail flag, the one save dialog
  types.ts                   # AudioPanelTab, HistoryKindFilter
  audioHelpers.ts            # pure: duration / day bucket / device labels, run-mode copy,
                             #   samples, provider options, transcript rows + export
  historyFilter.ts           # existing pure filter/sort (+ the All/Speech/Spoken kind filter)
  hooks/
    useAudioModels.ts        # unchanged: fetch + keep each direction's selection resolvable
    useAudioGeneration.ts    # records the model (+ speed, + segments) on each result
    useAudioRecorder.ts      # capture + wall-clock timer + live RMS meter
    useAudioPlayback.ts      # the shared <audio> element; + progress for the playing card
    useAudioDownloads.ts     # downloadAudio / downloadText (moved out of useAudioPlayback)
    useAudioWaveform.ts      # decode → cached peak buckets
    useAudioRuntime.ts       # the header pill: the active direction's model + /api/runtimes
    useAudioActions.ts       # reuse / download / export / save text / Storage / → Chat / remove
    useAudioSaveToStorage.ts # WAV → Storage source
    useAudioHotkeys.ts       # Ctrl+↵ · Ctrl+S · 1-3 · Esc
  parts/
    AudioHeader.tsx          # PageHeader(actions) + SubTabs with live counts
    generator/
      AudioGeneratorTab.tsx  # orchestrator: cards + input + run row + results + rail
      ModeCards.tsx          # Speech to Text / Text to Speech
      SttInputCard.tsx       # drop zone · recording · ready clip
      TtsInputCard.tsx       # textarea, samples, Prompts menu, Save text
      PromptMenu (shared)    # choose/save/delete prompts; opened from the header row
      RunRow.tsx             # the mode caption + the run button
      AudioResultList.tsx · AudioResultCard.tsx
      AudioParamsRail.tsx    # provider → model → device → language/speed → Save template
    history/                 # AudioHistoryTab (+ kind filter), HistoryToolbar,
                             # HistoryRow, ResultDetail
    templates/               # AudioTemplatesTab (+ "From current settings"), save dialog
    shared/                  # AudioWaveform, PlayButton (+ round), StarButton, CopyButton
```

Four decisions worth remembering:

- **The transcript is built for timing it does not have yet.** No engine in this
  build reports segments — `AudioAdapter.transcribe()` returns `{ text, duration }` —
  so the mock's timestamped lines and `SRT` export could not be honest.
  `TranscriptSegment` is declared in `packages/shared`, `TranscriptionResult.segments`
  is optional, and two pure helpers own the branch: `transcriptLines` renders
  timestamped rows when segments exist and paragraph rows when they do not, and
  `transcriptExport` returns a `.srt` + the label "SRT" in the first case and a `.txt`
  + "TXT" in the second. The card has one render path and one export button, so the
  day an engine reports timing the UI switches itself on — and both branches are
  covered by tests, so the dormant one cannot rot.
- **A result records the model it was made with.** The mock shows
  `whisper-base · m:ss`; `TranscriptionResult` had no model field, and reading the
  *current* selection would relabel yesterday's results whenever the picker moved.
  `modelId`/`modelName` (and `speed` for a synthesis) are written at generation time
  and are optional, so entries persisted before this change simply render without
  them.
- **The waveforms are measured, not drawn.** The mock synthesises bars from a seed.
  `useAudioWaveform` decodes the clip and reduces it to peak buckets, memoised at
  module level so a result card and its history row share one decode; anything
  undecodable (jsdom, a revoked blob URL) renders a flat row rather than a plausible
  shape. The live meter is real too: `useAudioRecorder` reads an `AnalyserNode` on
  the recording's own `MediaStream`, and `levelFromWaveform` is exported so the maths
  is testable without a microphone.
- **The Voice control is new** (the mock has none): the *model* advertises its own
  `voices/*.bin` packs, the rail offers them for the selected TTS model, and
  `useAudioModels` keeps the chosen name valid for that model — so switching models
  cannot send a voice the server would refuse, and a model with no packs clears the
  value rather than passing a stale name as a speaker-embedding path. `docs/models.md`
  documents the Kokoro path (why it is driven through the model class, why the style
  row is per token count, and why its speed preserves pitch).
- **One save dialog, one action surface.** The dialog moved from the Parameters rail
  to the panel root, so the rail's button, the Templates tab's "From current
  settings" and Ctrl/Cmd+S all open the same one — and Ctrl+S no longer has to force
  the rail open to reach it. `useAudioActions` is called once at the root and handed
  down, so the Storage lookup and the Chat prefill exist once rather than per card.

### Verification pass: the Audio redesign

Checked against the mock element by element. It matches, with these deliberate
deviations — each one because the mock asserts something the data does not support,
or because the markup would not be accessible:

- **No timestamped transcript rows and no `SRT` yet** (see the first decision above).
  The export button reads `⤓ TXT` and becomes `⤓ SRT` on its own.
- **The tab strip is `SubTab`**, not the mock's pill `.seg` — the repo standard the
  Image, Chat and Workflows headers already use. The History tab's
  All/Speech/Spoken control *is* a pill group, because it filters a list rather than
  switching views.
- **The header pill is audio-specific**: the active direction's model, plus the
  compute device only for the built-in transformers.js engine, which is the one
  runtime that reads `params.device`. It is not the shared `ModelParamsChip`, which
  is the *text* model control.
- **The provider caption is the shared `ProviderSelect`** (its Connected/Offline chip
  and endpoint come from `/api/providers`), not a second dropdown that could
  disagree with the image/video panels.
- **`Mode: local · nothing leaves this machine` is derived** from `executionMode`; in
  cloud mode the caption says where the audio goes instead of repeating the claim.
- **"→ Chat" prefills the Chat composer** — appending to an existing draft, never
  replacing it — and opens the panel. It does not silently send a message.
- **`⤓ WAV`, `Save text` and `To Storage` are real**: a browser download, a `.txt`
  blob, and an upload into the Storage panel's active source (disabled with an
  explanation when no source is configured).
- **History `Reuse` is TTS-only.** A transcription's source audio is never persisted,
  so those rows offer `Copy` rather than a button that would restore nothing.
- **History keeps search, sort, starred, batch download and metadata export**, none of
  which the mock's filter-only header shows.
- **The snippet menu is kept and relabelled "Snippets"** — a reusable piece of text is
  not the Templates tab's saved settings, and the two used to share the word.
- **`Clear` and `Clear all` ask first** (`useAppDialog`): the session list is the only
  copy of a recording that was never saved anywhere else.

## Worked example: the Video panel

The Video panel was redesigned into the results-first, rail-based layout from
`docs/LoFi AI Studio · Video redesign.html` — the third generator panel
to be converted (the 3D Models panel followed it). The pattern is unchanged:

```
panels/video/
  VideoPanel.tsx             # thin root: tab, rail flag, save dialog, prompt ref
  types.ts                   # VideoPanelTab
  videoParamsHelpers.ts      # pure: size presets, clamp/step, swap, seeds,
                             #   clipDuration / formatClipDuration / describeClip
  videoPromptHelpers.ts      # pure: starter prompts, motion chips, applyMotion, filename
  videoHistoryFilter.ts      # existing pure filter/sort (unchanged)
  hooks/
    useVideoModels.ts        # unchanged: fetch + refresh the workflow library
    useVideoGeneration.ts    # + { prompt, seed } overrides; records usedReference
    useVideoActions.ts       # one action surface: reuse / variation / download /
                             #   saveToStorage / continueFromLastFrame / remove
    useVideoRuntime.ts       # the header pill: /api/runtimes + reconnect
    useVideoSaveToStorage.ts # mp4 → Storage source ('videos')
    useLastFrame.ts          # final-frame extraction (video → canvas → data URL)
    useVideoHotkeys.ts       # Ctrl+↵ · Ctrl+S · / · Esc
    useReferenceImage.ts · useVideoDownloads.ts   # kept
  parts/
    VideoHeader.tsx          # title + runtime pill + reconnect + SubTabs with counts
    generator/
      VideoGeneratorTab.tsx  # orchestrator: results + composer + rail
      VideoResultsGrid.tsx   # empty state · in-flight tile · grid of VideoCard
      VideoEmptyState.tsx · VideoGeneratingTile.tsx
      VideoPromptComposer.tsx# prompt, negative, start frame, Prompts menu, size chips, motion chips, Generate
      VideoParamsRail.tsx    # Model & runtime / Frame / Sampling / Seed / Templates
      ModelSelectCard.tsx · WorkflowCard.tsx   # kept, reused inside the rail
    shared/VideoCard.tsx     # the tile both grids render (hover preview, duration badge)
    history/                 # VideoHistoryTab (grid + toolbar), HistoryToolbar
    lightbox/                # VideoLightbox (native controls) + VideoDetails
    templates/               # VideoTemplatesTab (+ "From current settings"), save dialog
```

Four decisions worth remembering:

- **Nothing is drawn; everything is a real file.** The mock synthesises video by
  painting frames onto a `<canvas>` from an LCG seed. Here a tile renders the actual
  `<video>` element (`muted`, `preload="metadata"`, hover-to-preview) and the lightbox
  plays it with the browser's own `<video controls>` — so the scrubber, the elapsed
  time and the duration are the file's, not a synthetic timeline. Hover previews are
  muted so several tiles can never fight over the audio device.
- **The panel does not fake progress.** `POST /api/video/*` answers in a single
  response with no progress channel, so the in-flight tile shows an indeterminate
  spinner and the real elapsed time rather than the mock's step counter, progress bar
  and `~Ns` ETA. The clock is kept (unlike the Image panel's) because a Wan render is
  measured in minutes.
- **One action surface, one tile, one selection.** `useVideoActions` is called once at
  the root and handed down as a single object; the generator's grid, the history grid
  and the lightbox all render the same `VideoCard`/`VideoDetails`. The lightbox
  replaced *two* components — `ResultsGallery` and the History tab's `ResultDetail`
  card — and the two selection mechanisms (`selectedVideo` **and** the single-member
  `selectedResult` union) collapsed into `selectedVideo`, so `useVideoPlayback`, the
  hidden module-level `<video>` element and `currentlyPlaying` went with them. The
  unused gallery-display slice (`viewMode`/`density`) went too — rule 6.
- **The mode is recorded, not inferred.** `GeneratedVideo.usedReference` is written at
  generation time and is what the lightbox's Mode row reads; inferring it from
  `store.referenceImage` would relabel yesterday's clip as soon as a new start frame
  was attached.

### Verification pass: the Video redesign

Checked against the mock element by element. It matches, with these deliberate
deviations — each one because the mock asserts something the data does not support,
or because the markup would not be accessible:

- **No canvas-drawn frames, and no hand-drawn scrubber** (see the first decision
  above): the mock's `.im canvas` tiles and `.ctl` slider become the real video
  element and the browser's native controls.
- **No step counter, progress bar or `~Ns` ETA** (see the second decision above). The
  in-flight tile reports elapsed time and says why it cannot report steps.
- **"⏻ Start runtime" is "Reconnect runtimes"**, shown only while the runtime is
  offline. `POST /api/runtimes/connect` is `adapterRegistry.connectAll()`: it re-probes
  the configured runtimes and does not launch a process, so "Start" would be a claim
  the endpoint cannot keep.
- **"Continue from last frame" extracts the real final frame.** The mock redraws its
  synthetic frame at `f = 0.999`; here an off-DOM `<video>` is seeked to just before
  the end and drawn to a canvas (`useLastFrame`). The clip is served from this app's
  own origin, so the canvas is not tainted; if the read fails the panel says so rather
  than handing back a blank start frame.
- **The Seed row shows the requested seed or `random`.** Unlike `POST /api/image/*`,
  the video endpoint returns no seed, so `video.params.seed ?? 'random'` is the honest
  value — and "Make variation" steps *that* seed forward.
- **History keeps its capabilities.** The mock's history header is search-only; the
  toolbar's sort, starred filter, tags, batch download and clear-all are all kept, over
  the same tiles the generator renders.
- **The tab strip is `SubTab`**, not the mock's pill `.seg` — the repo standard the
  Image, Audio and Workflows headers already use.
- **No "✦ Enhance".** The mock offers none for video, and adding one would be a
  text-model rewrite step the design does not ask for.
- **Delete clears both lists.** A clip generated this session lives in `videos` *and*
  `history`; `videoStore.removeVideo` drops it from both, so a delete cannot leave the
  clip sitting in the other grid.

## Worked example: the 3D Models panel

The 3D Models panel was redesigned into the viewport-first layout from
`docs/LoFi AI Studio · 3D Models redesign.html` — the last generator panel to be
converted. The pattern is unchanged:

```
panels/model3d/
  Model3DPanel.tsx           # thin root: tab, rail flag, save dialog, prompt ref, Storage deep-link
  Model3DViewer.tsx          # the <model-viewer> wrapper: auto-rotate / shadow-intensity + a typed handle
  types.ts                   # Model3DPanelTab, Model3DFormat (re-exported from shared)
  model3dParamsHelpers.ts    # pure: option tables, seeds, describeParams / describeModel
  model3dPromptHelpers.ts    # pure: starter ideas, model3dFilename
  model3dStats.ts            # pure: GLB/glTF JSON chunk → { vertices, triangles }
  model3dHistoryFilter.ts    # pure: search / sort / starred filter
  hooks/
    useModel3DModels.ts      # workflow-library refresh (was useModel3DCatalog)
    useModel3DGeneration.ts  # + { prompt, seed } overrides; sends the runtime; records usedReference
    useModel3DActions.ts     # one action surface: open / reuse / variation / download / Storage / remove
    useModel3DRuntime.ts     # the header pill: /api/runtimes + reconnect
    useModel3DGeometry.ts    # measured verts/faces (glTF JSON) + file size (HEAD), cached per URL
    useModel3DThumbnail.ts   # `toDataURL()` snapshot → the store
    useModel3DSaveToStorage.ts · useModel3DDownloads.ts · useModel3DHotkeys.ts · useReferenceImage.ts
  parts/

    Model3DHeader.tsx        # title + runtime pill + reconnect + SubTabs with counts
    generator/
      Model3DGeneratorTab.tsx    # orchestrator: viewport + strip + details + composer + rail
      Model3DViewport.tsx        # THE viewer: toolbar, stats, Export, empty state, in-flight overlay
      Model3DViewportToolbar.tsx # Spin / Shadows / Clay / Reset — only what model-viewer honours
      Model3DStats.tsx · Model3DStrip.tsx · Model3DEmptyState.tsx · Model3DGeneratingOverlay.tsx
      Model3DPromptComposer.tsx  # prompt, negative prompt, reference tile, Prompts menu, Generate
      Model3DParamsRail.tsx      # Templates → Provider → Model & workflow → Quality → Output → Mesh → Seed
      Model3DRailSections.tsx    # the Output / Mesh / Seed groups
      Model3DDetailsPanel.tsx    # the selected model's metadata + actions
      ModelSelectCard.tsx (provider-scoped) · WorkflowCard.tsx
    history/ Model3DHistoryTab.tsx · HistoryToolbar.tsx
    shared/ Model3DCard.tsx · Model3DThumb.tsx
    templates/ Model3DTemplatesTab.tsx · Model3DTemplateSaveDialog.tsx · applyModel3DTemplate.ts
```

Five decisions worth remembering:

- **No mode switch and no lightbox.** The mock's Text-to-3D / Image-to-3D toggle is
  gone: attaching a reference image *is* what makes the next run image-to-3D
  (`model3dModeFor`, the same derivation the image and video panels use), and
  `GeneratedModel3D.usedReference` records which flow actually ran. The mock also has
  no lightbox, and it does not need one — the generator's viewport is already
  full-size — so a model is "opened" by pointing the viewport at it, which is what the
  strip and the history tiles do (`useModel3DActions.openInViewport`).
- **One viewer, one WebGL context.** Because the viewport is the only live
  `<model-viewer>`, the tiles are snapshots: `useModel3DThumbnail` captures a frame with
  the element's own `toDataURL()` once it reports `loaded`, and `Model3DThumb` falls back
  to a format-badged placeholder for a model nobody has looked at yet. A live viewer per
  tile would be a context (and a render loop) per tile, and browsers cap those at roughly
  sixteen. Thumbnails are in-memory only, like the models list they belong to.
- **The statistics are measured, not drawn.** `model3dStats.ts` parses the glTF JSON
  chunk — `accessors[].count` is exactly what the viewer draws — and the file size comes
  from a `HEAD` on the media URL, which `express.static` answers. A format with no
  readable index (OBJ, PLY, splat) omits those two chips rather than showing a plausible
  number, which is what the mock's synthetic geometry would have produced.
- **The toolbar offers only what the viewer honours.** `model-viewer` has `auto-rotate`,
  `shadow-intensity` and a scene-graph material API, so Spin, Shadows and Clay are real
  (Clay snapshots each material's PBR factors and restores them on toggle-off); Reset
  re-frames the camera. The mock's "Wireframe" is absent because nothing exposes
  `wireframe`. Boolean attributes are **spread conditionally** in `Model3DViewer`, because
  lit reads a boolean attribute by presence — `auto-rotate="false"` would mean `true`.
- **The provider is real, which needed a one-line server fix.** The rail is
  provider-first (the newest converted panel's order), and `POST /api/3d/*` now forwards
  the body's `runtime` into `model3DToResponseRequest`, so the picked provider reaches
  `findModel(modelId, '3d', runtime)` instead of being ignored. Without it the dropdown
  would have been decorative.

### Verification pass: the 3D Models redesign

Checked against the mock element by element. It matches, with these deliberate
deviations — each one because the mock asserts something the runtime does not
support, or because the markup would not be accessible:

- **No `⏻ Start ComfyUI`.** `POST /api/runtimes/connect` re-probes the configured
  runtimes; it does not launch a process, so the button says **Reconnect runtimes** and
  only appears while the runtime is offline (the Image/Video precedent).
- **No `Wireframe`**, and the mock's `Grid` is **Shadows** (`shadow-intensity`):
  model-viewer exposes neither a wireframe flag nor a ground-grid helper.
- **Clay is a material override**, not a clay renderer — reversible, and documented as
  such in its tooltip.
- **Export does not convert.** The mock offers a GLB/OBJ/STL/PLY `<select>`; the panel
  shows the format the run actually produced as a badge and downloads that file, because
  nothing in the pipeline transcodes meshes.
- **No progress bar, step counter or `~Ns` ETA.** `POST /api/3d/*` answers in one response
  with no progress channel, so the in-flight overlay shows an indeterminate spinner and
  the real elapsed time (a Hunyuan/Trellis build is measured in minutes, so the clock is
  kept) and says why it cannot report steps.
- **No canvas-drawn previews.** The strip and the history grid show a captured frame or a
  placeholder; the mock paints synthetic geometry from an LCG seed.
- **`verts`/`faces`/size are real** — parsed from the file, or absent.
- **The empty state's four buttons are starter ideas** (`EXAMPLE_PROMPTS`), not history,
  and they only fill the prompt box.
- **History keeps its capabilities.** The mock's History is a bare card grid; the
  toolbar's search, sort, starred filter, batch download and clear-all are kept over the
  same tiles.
- **The details live in a panel, not a modal.** The mock has no details surface at all, so
  `Model3DDetailsPanel` carries what the old History tab's detail card did (prompt,
  recorded metadata, star, download, delete) plus Save to Storage — no capability was lost
  to the redesign, and no second WebGL viewer was introduced to hold it.
- **`STL` was added to the shared format union** (`Model3DFormat`), because the mock offers
  it and `Save3DModel` accepts it; the storage layer already classified `.stl` as a 3D
  asset.
- **The existing option sets are kept** (octree `128/256/320/512`, threshold `0.4/0.6/0.8`)
  rather than the mock's `384` / `0.5–0.7`, with `4096px` added to the texture choices.
- **A template restores its checkpoint**, which the mock's template select does not: "Use"
  applies the saved model through `selectModelForProvider`, so provider and model cannot
  disagree with the template.

## Worked example: the Tasks panel (the Kanban board)

The Tasks panel was built from `docs/LoFi AI Studio · Board.html` as a new panel, and the
old "Tasks & Jobs" panel became **Jobs** (`/jobs`, `panels/jobs/JobsPanel.tsx`) so `tasks`
could mean cards. See `docs/tasks-board.md` for the domain and the migration.

```
panels/tasks/
  TasksPanel.tsx             # thin root: header + filter bar + board|list + drawer + integrations dialog
  types.ts                   # TaskBoardView, TaskFilters, QuickAddColumn
  taskCatalog.ts             # columns · priorities · labels · tracker list · key prefix
  taskBoardHelpers.ts        # pure: filter, columns, drop planning, keys, overdue, progress, assignees
  hooks/
    useTaskBoard.ts          # the ONE write surface (create / move / patch / subtask / comment)
    useTaskHotkeys.ts        # / search · c new · Esc
  parts/
    TaskBoardHeader.tsx · TaskFilterBar.tsx · TaskBoardView.tsx · TaskColumn.tsx · TaskCard.tsx
    TaskListView.tsx · TaskDetailDrawer.tsx · TaskSubtasks.tsx · TaskActivity.tsx
    TaskAgentPanel.tsx · TaskIntegrationsDialog.tsx
    shared/ TaskPriorityMark.tsx · TaskLabelChip.tsx · TaskAssigneeAvatar.tsx
```

Five decisions worth remembering:

- **The rename was its own step.** The collection move (`tasks` → `taskSchedules`), the
  route move (`/tasks` → `/taskSchedules`, the panel to `/jobs`), the repository/route-file
  renames and the migration landed together, with no new feature in the diff, and the
  board came after. A rename that also adds a panel is a rename you cannot review.
- **The store holds only what crosses components.** `tasksStore` keeps the layout, the
  project, the three filter axes, the open card and the quick-add column. The drag's
  in-flight card lives in `TaskBoardView` (ephemeral, one component tree), the drawer's
  title/description drafts live in the drawer (reset by `key={task.id}`), and the
  integrations dialog's open flag lives in the root because two controls open it.
- **One write surface.** `useTaskBoard(tasks)` is called once and handed down, so the
  quick-add, the drag, the drawer's selects, subtasks and comments share one create/patch
  path — and `moveTask` is where the single-PUT drop lives.
- **The board does not fake anything the mock fakes.** "Run agent" became "Ask @agent" (a
  Chat prefill whose `@`-mention is what actually routes to that agent), the integrations
  dialog reads the real `integrations` collection, and email/event linking is absent with
  the reason stated in the drawer. `docs/tasks-board.md` has the full table.
- **Two renderings, one dataset.** Board and List both render `tasksByColumn(visible)`, so
  the filter, the ordering and the counts cannot disagree between them.

### Verification pass: the Board redesign

Checked against the mock element by element. It matches, with these deliberate deviations —
each one because the mock asserts something the data does not support, or because the
markup would not be accessible:

- **No seeded cards.** The mock's twelve tasks (and its `LFS-` counter, relative due dates
  and synthetic avatars) are fixtures; the board starts empty and says so.
- **The project switcher lists real projects** — the mock's three options were literals.
- **Agent vs person is derived**, not a flag on the card: the avatar's shape and the
  drawer's "(agent)" suffix come from which collection holds `assigneeId`.
- **`status` is a string union, not a column index** (`in_progress`, not the mock's `doing`),
  and the columns/priorities come from `@lofiaistudio/shared` — the same lists the server
  validator checks — so a card can never be written into a column the board cannot draw.
- **A drop is one write.** The mock's drop handler re-sorts an in-memory array; here
  `planDrop` computes a midpoint order (or a column renumber when there is no room), which
  is what makes dragging cheap enough to persist per card.
- **The card is a `<button>`.** The mock's card is a clickable `div`; a button is reachable
  by keyboard, and the card holds no nested controls. Dragging is an enhancement on top,
  with the drawer's Status select as the accessible equivalent.
- **The mock's "Connect & import" is not carried over** (nothing to import), and its
  "Run agent" is not carried over as a fake (see above).
- **The Inbox's Create task is wired for real** rather than left as the toast the earlier
  pattern doc called out as a placeholder.

## Worked example: the Models panel

The Models panel was redesigned into the stats-first, drawer-based layout from
`docs/LoFi AI Studio · Models redesign.html`. The pattern is unchanged:

```
panels/models/
  ModelsPanel.tsx            # thin root: tab, drawer selection, delete confirm, hotkeys
  types.ts                   # ModelsPanelTab, ModelViewMode, ModelFilters, LoadSemantics
  modelPanelHelpers.ts       # pure: metadata extraction, load semantics, filters, stats, ETA
  hooks/
    useModelFilters.ts       # filter axes → visible list + the option lists
    useModelsRuntime.ts      # header pill: connected/total from /api/runtimes
    useModelMemory.ts        # stat card 4, from a runtime's own VRAM
    useModelLoadActions.ts   # load / unload, reporting the endpoint's real answer
    useModelsHotkeys.ts      # / search · Esc drawer
  parts/
    ModelsHeader.tsx         # title + runtime pill + reconnect + SubTab strip with counts
    installed/               # InstalledTab, ModelStatsRow, ModelFilterBar,
                             #   ModelTable, ModelGrid
    detail/ModelDetailsDrawer.tsx   # the one load/unload surface
    catalog/                 # CatalogTab, CatalogSearchBar, CatalogRepoCard, OllamaPullRow
    downloads/               # DownloadsTab, DownloadJobCard
    shared/ModelBadges.tsx   # icon, read-only status chip, modality chip
```

Four decisions worth remembering:

- **Load/unload is not in the list, and the table says why.** Half the runtimes
  cannot honour a load: `comfyui`, `qwen3-asr`/`qwen3-tts` and Unsloth's text/audio
  path only flip a flag in the adapter's own cached list, and Ollama's `loadModel`
  is `POST /api/pull` — a download. `loadSemantics(model)` is the pure table that
  classifies each model, and the drawer's button follows it: *Load into memory*,
  *Pull model*, or nothing plus a caption. The list's load state is a read-only
  `ModelStatusChip`, because a `role="switch"` that cannot act on half the rows
  announces an operable control that does nothing.
- **The stats are counted, not decorated.** Installed/loaded come from the list; *On
  disk* sums only the sizes the runtimes reported and says how many it covers; *Memory
  in use* shows a runtime's own `vramUsage`/`vramTotal` (ComfyUI is the only one that
  advertises them) and reads *"Not reported"* otherwise. There is no per-model
  attribution, and machine RAM exists only as a whole-host figure on the Dashboard
  (`GET /api/system/resources`), so the mock's segmented `32 GB` bar had no honest
  source here.
- **The filter axes are store state, the graph-free parts are hooks.** `modelsStore`
  holds the layout (persisted) and the four filters, because the filter bar, the list
  and the counts all read them — the `tasksStore` reasoning. The load path is a hook
  called once by the root, so the drawer and any future surface share one place where
  a refused load is turned into a message.
- **The panel does not invent data.** A repo's "fits your RAM" badge is gone (no
  per-model memory figure, and no per-quantization sizes in the search response);
  the per-job "N files"
  disclosure is gone (one job is one file); the row's second line is hidden when a
  runtime's id *is* its name, which is the normal case for Ollama.

### Verification pass: the Models redesign

Checked against the mock element by element. It matches, with these deliberate
deviations — each one because the mock asserts something the data does not support,
or because the markup would not be accessible:

- **The tab strip is `SubTab`**, not the mock's pill `.seg` — the repo standard the
  Image/Video/3D/Workflows headers already use. The Installed and Downloads tabs carry
  live counts.
- **No Load switch in the table** (see the first decision above). The mock's per-row
  toggle and its bulk *Unload all* are both absent; the drawer is where a load state
  can be acted on and explained.
- **No "Memory in use / 32 GB" bar**, no per-model segments.
- **No `Q4: fits your RAM` badge** on a catalog repo.
- **No "N files" disclosure** on a download row — the repo id and the local path take
  its place.
- **The catalog modality select offers the four searchable modalities** (All / Text /
  Image / Audio / Video), not the mock's "Embedding": non-audio searches are GGUF
  searches and `modalityForPipelineTag` never resolves to `embedding` or `3d`.
- **The details surface is a drawer**, replacing the old inline detail card. It keeps
  everything that card did (metadata, unload, delete, source) and adds the real
  load/pull action and *Use in …*, which sets provider **and** model together and then
  navigates.
- **"Clear completed" is a real endpoint** (`DELETE /api/models/downloads/:id`) that
  removes the rows and leaves the files, with a confirmation that says so; deleting
  weights is the per-row delete, offered only for a completed HuggingFace job. That
  button goes through `DELETE /api/models/downloads/:id/file`, because the target is
  not always the file the job tracked — an **audio** download owns a repo
  *directory*, so the server resolves it and the label reads "Delete model".
- **History keeps its capabilities** where the mock had none to lose: pause/resume/
  cancel, the error text, and the *ollama* chip all survive the restyle, and the ETA is
  computed from the server's own `speedBps` rather than shown as a placeholder.
- **Bugs found and fixed on the way**: `useAllModels` returns five modalities but the
  panel merged only four (3D models never appeared); `useDeleteLocalModel` invalidated
  only the download list (any caller other than the panel left a model list advertising
  deleted weights); the audio classifier matched Kokoro by *name*, but the shipped
  config only carries `model_type: style_text_to_speech_2`, so a correctly downloaded
  Kokoro was invisible; a *config-only* audio directory was offered as a model it could
  never load; a finished download never refreshed the model lists; and an audio
  download's "Delete file" targeted a single config file instead of the repo directory.
  `docs/models.md` documents the audio rules.

## Worked example: the Code panel

The Code panel was redesigned into the explorer + editor + right-column layout from
`docs/LoFi AI Studio · Code redesign.html`. The pattern is unchanged:

```
panels/code/
  CodePanel.tsx              # thin root: header, three columns, dialogs, hotkeys
  types.ts                   # CodeRightTab, CodeViewMode, CodeDiagnostic, assistant message
  codeTreeHelpers.ts         # pure: filterTree · replaceDirChildren · treeStats · isEditable
  codeEditorHelpers.ts       # pure: jsonProblemAt · repairJsonProblem · diffLines · outlineFor · jsonTree
  codePromptHelpers.ts       # pure: quick actions · context windowing · reply normalising
  hooks/
    useCodeWorkspace.ts      # tree load + restore the previously open buffers
    useCodeBuffers.ts        # the ONE write surface: save / save all / close / delete
    useCodeDiagnostics.ts    # derived problems for the active buffer
    useCodeAssistant.ts      # the local-model conversation, and applying its answer
    useCodeHotkeys.ts        # Ctrl+P · Ctrl+S · Ctrl+F · Esc
  parts/
    CodeHeader.tsx
    explorer/  CodeExplorer · CodeTree · CodeTreeRow · codeIcons
    editor/    CodeTabs · CodeToolbar · CodeSurface · CodeDiffView · CodePreview
               CodeStatusBar · CodeProblemsPanel · CodeQuickOpen
    aside/     CodeRightPanel · CodeAssistantPanel · CodeOutlinePanel · CodeTreePanel
```

Five decisions worth remembering:

- **The workspace is one tree, and it is server-capped.** `GET /api/code/tree` returns the
  whole workspace in one request — the explorer renders the full tree and Quick open can
  find a file the user never expanded — with a depth/entry cap and a `truncated` flag the
  panel surfaces. A single folder can still be re-read on its own
  (`refreshDir` → `replaceDirChildren`), which is what makes a create/delete/rename cheap
  and leaves every other expanded folder untouched (the splice preserves referential
  identity for subtrees it did not change).
- **`mediaUrl` comes from the server, never from a guess.** The workspace *is* the static
  outputs mount, so every entry can carry a URL — but only when the server can actually
  serve it. That is what lets the panel show a real image or player, and say "not served by
  the workspace media mount" instead of rendering a broken one. The file's `category` comes
  from the same classifier the Storage panel uses, moved to
  `services/outputMimeTypes.getFileCategory` when Code became its second consumer.
- **The editor was kept, not rebuilt.** The design's textarea + highlight overlay would have
  re-implemented a gutter, active-line marking, bracket closing, auto-indent, undo and
  search — all of which CodeMirror already does, with the search panel already themed in
  `lib/editor/theme.ts`. Find is that panel; the mock's bespoke find bar is not rebuilt.
  Font size is a real, persisted theme option.
- **Nothing pretends to be more capable than it is.** Problems is JSON-only and says so for
  every other language; the diff refuses a file over its cap instead of showing a coarse
  approximation; `▶ Run` and its Output tab are absent because executing workspace JS needs
  a sandbox this build does not have; the assistant is one-shot rather than streamed; and a
  preview buffer is never fetched, because the route would refuse it.
- **One write surface, one importer.** `useCodeBuffers` is called once by the root, so the
  toolbar, the tab strip and the explorer share the save/close/delete paths (including the
  confirm before closing a modified buffer, which used to discard silently). Import to
  Workflows calls `lib/services/workflowImport`, which is the *same* function the Workflows
  panel's own Import button runs — the panel-to-panel handoff is a store request
  (`workflowsStore.requestImport`), like the Inbox's `requestOpenMessage`.

### Verification pass: the Code redesign

Checked against the mock element by element. It matches, with these deliberate deviations —
each because the mock asserts something the data does not support, or because the markup
would not be accessible:

- **No `▶ Run` and no Output tab** (see `docs/code.md`). The design's Output panel had
  nothing else to show.
- **Find is CodeMirror's panel**, not the mock's `.fd` bar: it already does find, replace,
  regex and whole-word, and `Mod-f` inside the editor works today.
- **The line diff refuses files over 1500 lines** and says so, rather than the mock's
  unbounded LCS over a textarea.
- **"Use as reference in Image" is "Open in Image"**, because that is what the existing
  cross-panel contract does — it registers the image in the Image panel's history and opens
  it. The mock's label promised something the route does not implement.
- **Audio has no "Open in …" deep link** (no router-state contract exists for that panel),
  so it previews inline.
- **The tree's per-row controls are in the DOM and hidden with `group-hover` /
  `focus-visible`**, not unmounted on hover: a hover-only control is unreachable by
  keyboard.
- **The explorer's counts and the truncation note are real** — the mock's header shows
  nothing, and a capped listing that stayed silent would look like an empty folder.
- **"New file" is an inline field**, in the folder you asked from, rather than the mock's
  centred modal: it can validate the name before the field closes.
- **The assistant's reply is applied through the store** (`Replace the file` / `Add as
  header`) rather than the mock's `insertText` at the caret — the editor already reconciles
  content replaced outside it, and the two modes are the ones that cannot silently mangle a
  file. The deterministic trailing-comma repair is offered from the Problems panel instead
  of a model round trip.

## Hotkey/Escape ownership

Each component handles Escape for the overlays *it* renders (e.g. the TTS
template menu). The panel-root hotkey hook only handles overlays it knows about
(selected detail, shared dialogs). Order: topmost-first, checked per owner.

## Worked example: the Dashboard panel

The Dashboard was redesigned into the analytics layout from
`docs/LoFi AI Studio · Dashboard redesign.html`, with one addition the mock could
not ship honestly on its own: **usage instrumentation**. The pattern is unchanged.

```
panels/dashboard/
  DashboardPanel.tsx        # thin root: summary + metrics queries, refresh, drawer, hotkeys
  types.ts                  # metric/run-filter/KPI/insight types
  dashboardCatalog.ts       # ranges, metric tabs, modality colours, tone colours
  dashboardHelpers.ts       # pure: KPIs, deltas, runs, reliability, insights, calendar,
                            #   board deadlines, heatmap peak, sorting, CSV
  hooks/
    useDashboardRefresh.ts  # connect runtimes + invalidate the dashboard queries
    useDashboardHotkeys.ts  # r refresh · 1–4 ranges · Esc close drawer
  parts/
    DashboardHeader            # the banner is NOT mounted — see the note below
    KpiGrid (KpiCard inline) · UsageChartCard · UsageChart · UsageDataTable
    InsightsCard · ModelLeaderboardCard · ModelUsageDrawer
    RuntimeHealthCard · UsageHeatmapCard · WorkflowReliabilityCard
    ResourcesCard · AgentsCard · TodayCard · LiveActivityCard · RecentRunsCard
    shared/ DashboardCard · DeltaBadge · Sparkline · StatusPill
```

Five decisions worth remembering:

- **Usage is a collection, not the activity log.** `activity` is the human-facing
  feed (titles, messages, tones); `usageEvents` is structured measurement. Mixing
  them would both pollute the feed and make retention a display concern. Every
  generation path writes one `UsageEvent` via `measureUsage`, which times the
  call, records a failure as a failure with its duration, and re-throws.
- **Tokens are reported, never inferred.** Adapters gain an optional `onUsage`
  listener (Ollama counts, llama.cpp chunk tokens, OpenAI `usage`,
  Anthropic `message_start`/`message_delta`). A runtime that reports nothing
  leaves `tokens` absent, and the token cards/labels print coverage instead of a
  number that reads like a complete total.
- **One window rule, shared.** `packages/shared/src/dashboardRange.ts` computes
  the current/previous windows and bucket indices for both the server aggregation
  and the web chart, so the comparison line and every delta agree about where a
  day starts. The browser sends its UTC offset.
- **The root owns two payloads, not a god hook.** `summary` and `metrics` are the
  only cross-card server state; every other card reads its own domain query
  (`useWorkflowRuns`, `useRuntimes`, `useCollection`), and all derivations live
  in `dashboardHelpers.ts`.
- **The panel does not invent data the mock assumed.** There is no uptime
  history and `Agent.runCount` is never maintained, so the health card shows
  current status only and the agents card shows real status/model/skill data.
  Machine RAM/CPU/disk *are* real now, from `GET /api/system/resources`.

### Verification pass: the Dashboard redesign

Checked against the mock element by element. It matches, with these deliberate
deviations — each because the data does not support the mock's assertion:

- **Tokens and throughput carry a coverage caption** (see
  `docs/dashboard.md`); a runtime that reports nothing shows `—`, not `0`.
- **“Cloud cost avoided” is gone, and so is the “Cloud spend (est.)” card that
  replaced it.** The mock multiplied tokens by a made-up $5/M; the replacement
  summed the real `WorkflowRun.costEstimate` values and read `$0.00` on a
  local-first install, so the UX pass retired it from the row. The sums remain
  derivable from the run records.
- **The local-first banner is not mounted.** The UX pass put the
  Resources / Today / Live activity row at the top of the panel instead, so the
  execution-mode claim is not rendered on this page; `parts/DashboardBanner.tsx` is
  kept for the layout it draws.
- **“Agent tasks” is a real card now.** The mock's figure was left out while
  `Agent.runCount` was unmaintained — but agent work is *measured* in `agentRuns`
  (`docs/agents.md`), so both **Active agents** and **Agent tasks** are rendered,
  the latter last.
- **Runtime uptime bars are absent.** Only the current `/api/runtimes` state is
  known; the card says history is not recorded.
- **The resources ring is drawn as labelled meters.** The mock's RAM/CPU rings are
  meters here, fed by `GET /api/system/resources` (host RAM, a 100 ms CPU sample,
  and `statfs` on the data drive), plus the runtime's own VRAM when it reports one.
- **The chart has the mock's four tabs**, but the Tokens tab shows a coverage
  empty state when nothing reported counts.
- **The leaderboard's Tok/s column is `—` for unreported runtimes** and sorts last.
- **The mock's floating tooltip is a per-bar `<title>` plus a “Data table”
  disclosure**, which is the accessible equivalent without a second chart.
- **Quick actions are not carried over.** Creation lives in the layout's
  quick-create drawer and Cmd/Ctrl+K; the mock has no slot for a row of them, and
  a duplicate surface would be the third place to keep in sync.
- **The activity badge says “live” because it polls every 30 seconds** — there is
  no WebSocket activity frame to listen to.



## Worked example: the Activity panel

The Activity panel was rebuilt from `docs/LoFi AI Studio · Activity redesign.html`
and, unlike the other redesigns, it needed a server change first: the mock's
status, duration, token and model columns had no data behind them.
`docs/activity.md` holds the domain detail; this is the pattern applied.

```
panels/activity/
  ActivityPanel.tsx          # thin root: one query, derived view, handlers, drawer
  types.ts                   # ActivityFilters, ActivityView, ActivityKpi, ActivityWindow, …
  activityCatalog.ts         # type/status metadata, entity → panel map, presets, ranges
  activityHelpers.ts         # pure: windows, buckets, filters, facets, KPIs, percentiles,
                             #       error grouping, sort, formatting
  hooks/useActivityHotkeys.ts
  parts/
    ActivityHeader · ActivityKpiGrid · ActivityPresets · ActivityFacets
    ActivityChart · ActivityChartCard
    ActivityLogCard · ActivityLogRow
    ActivityDetailDrawer · ActivitySideRail
    shared/ActivityBadges.tsx
```

Five decisions worth remembering:

- **The panel does not invent a measurement.** The mock's duration, tokens,
  status and model columns needed real fields, so `ActivityEvent` gained optional
  ones and `measureUsage` gained `onRecord`. The alternative — joining
  `usageEvents` by timestamp and model — has no correlation key and would have
  produced a plausible lie. Legacy rows render `—` and “unknown” instead.
- **Status is explicit, not derived from tone.** Tone is a colour: amber is a
  successful 3D run *and* a deletion. `eventOutcome()` returns `status ?? 'unknown'`
  and a test pins that amber + `status: 'success'` reads as success.
- **One request, client-side facets.** The window is fetched once per range and
  every filter runs over those rows, so the facet counts, the chart and the log
  cannot disagree. This also fixed the old `types` vs `type` bug and removed the
  second `useActivity` call.
- **`addActivity` persists the whole event.** It used to copy eight fields,
  silently dropping `cost`/`projectId`/`environment` and every new field. The
  spread is guarded by the `ActivityEvent` type and pinned by `context.test.ts`,
  because a dropped field fails as `—` in the UI rather than as an error.
- **The row's Event cell is the control.** A semantic `<table>` with a button in
  the Event cell (Models-panel precedent) instead of a clickable `<tr>`; the
  chart's pointer zoom is mirrored by a “Zoom” button in its Data table.

### Verification pass: the Activity redesign

Checked against the mock element by element. It matches, with these deliberate
deviations — each one because the data does not support the mock's assertion, or
because the markup would not be accessible:

- **No trace/latency span breakdown.** No spans are recorded; the drawer shows
  one measured-duration bar and says so.
- **No prompt & response.** Never persisted.
- **No Replay.** There is no replay endpoint; the button is absent rather than a
  toast claiming one.
- **No drag-to-brush zoom.** Clicking a bar (or the Data table's Zoom button) is
  the keyboard-reachable equivalent, with a clearable Window chip.
- **Live tail is polling, and says “polls every 10 s”.** There is no activity
  push frame.
- **No “cloud cost avoided”.** The card sums recorded cost and shows `—` when
  none was recorded; it never multiplies tokens by an invented rate.
- **Project/environment controls are hidden until a row carries a tag.** The
  fields are persisted now, but no route sets them yet.
- **A generation failure is now a log row.** The mock assumes errors exist; before
  the instrumentation only workflow failures were logged.
- **The chart's tooltip is a per-segment `<title>` plus a Data table**, the same
  accessible equivalent the Dashboard uses.
- **`Unknown` is a status facet value**, not a fallback colour. Rows written before
  this change must not inflate the success rate.

`docs/refactor/01-file-notes.md` ticks the file; the old “duplicate wrapper +
commented charts” finding is resolved by the rewrite.

## Worked example: the Agents panel

The Agents panel was redesigned into the roster layout from
`docs/LoFi AI Studio · Agents redesign.html`, and — like the Activity panel — it
needed a **server change first**: every figure in the mock (tasks completed,
success rate, average time, tokens, a per-agent series, a run history) had no
source at all. `docs/agents.md` holds the domain detail; this is the pattern
applied.

```
panels/agents/
  AgentsPanel.tsx            # thin root: header, KPIs, working-now, chart, filter bar,
                             #   grid|list, hotkeys (no editor state — the store has it)
  types.ts                   # AgentViewMode, AgentStatusFilter, AgentSort, AgentRunStats,
                             #   AgentAssociations, WorkingAgent, AgentKpi
  agentCatalog.ts            # status meta, sort options, starter personas, colour pairs
  agentHelpers.ts            # pure: counts, filters, sort, run stats, associations,
                             #   scheduled days, KPIs, duplicate/delete payloads
  agentEditorHelpers.ts      # pure: draft ↔ agent, payload, dirty compare, templates,
                             #   section list + scroll-spy rule
  hooks/
    useAgentRunsWindow.ts    # ONE request (both windows) + poll only while a run is open
    useAgentAssociations.ts  # tasks/schedules/channels/rooms/workflows/projects lookups
    useAgentActions.ts       # the ONE write surface: run, cancel, duplicate, status,
                             #   delete, chat, edit
    useAgentEditorDraft.ts   # the editor's draft: patch, dirty, save, reset
    useAgentEditorModels.ts  # text/TTS/STT options, with the defaults always offered
    useAgentPromptImprove.ts # "✦ Improve with local model" (completeText)
    useAgentHotkeys.ts       # / search · n new · Esc
  parts/
    AgentsHeader · AgentKpiRow · AgentWorkingNow · AgentScheduleChart
    AgentFilterBar · AgentGrid · AgentCard · AgentCardMenu · AgentList
    lightbox/                # the editor: AgentLightbox (shell + tabs) ·
                             #   AgentOverviewTab · AgentRunsTab · AgentConfigureTab ·
                             #   AgentEditorNav · AgentEditorSections · AgentEditorPreview ·
                             #   AgentSkillPicker · AgentTemplatePicker
    shared/ AgentAvatar · AgentStatusBadge (status + run chips)
```

Five decisions worth remembering:

- **The figures are measured, not counted.** `Agent.runCount` was never
  maintained, so the panel's numbers come from a recorded `AgentRun` per piece of
  agent work — written by `measureAgentRun`, the direct analogue of
  `measureUsage`, with the same three rules (reported counts only, failures
  recorded too, and an `onRecord` seam so the Activity row is written from the
  *same* measurement). One window is fetched and every figure derived from it, so
  the KPI, the per-agent stats, the chart and the run list cannot disagree.
- **One write surface.** `useAgentActions` is called once at the root and handed
  down, so the card, its menu and the drawer share one path for run / cancel /
  duplicate / status / delete — including the error handling, which is the part
  that drifts when three components each own a copy.
- **Progress is a real step count, or nothing.** The tool loop's round number is
  the only honest progress signal this build has, so a run that reports one shows
  it and a single-shot run shows a live clock instead. No percentage is invented.
- **"Wired to" is a lookup, not a set of switches.** An agent has no `tools` or
  `triggers` fields, so the drawer reads what actually references it — assigned
  cards, schedules, channels, rooms, `agent.ref` graphs — and the skill categories
  are its real tool set, because the runner builds tools from `agent.skillIds`.
- **The editor is this panel's own lightbox**, and it is the one exception to "create
  goes through the shared drawer". Configure is `openDrawer('agent', id, 'configure')`
  — the store still routes it, and `QuickDrawer` delegates the `'agent'` kind — but the
  surface is the mock's 1080×760 modal with three tabs (Overview / Configure / Runs), a
  section nav and a live preview. A quick-create drawer is the right shape for a form
  you fill in and save; this panel's editor *is* its primary surface, and the mock's
  tabs are all real now that runs are recorded. The other five kinds keep the drawer,
  and the delegation means no call site had to learn which shell it gets.
- **The draft is the only writable state.** A `FormData`-driven form cannot power a live
  preview, an unsaved marker, `Ctrl+S` or a discard guard, so the editor keeps the form
  in `useAgentEditorDraft` and converts it with pure functions
  (`agentEditorHelpers.ts`) — which is also what makes the *payload* testable, and how
  the two capabilities the drawer used to drop (`projectRead`/`projectWrite`, erased on
  every save by the `{ ...existing, ...patch }` merge) were found and fixed.

### Verification pass: the Agents redesign

Checked against the mock element by element. It matches, with these deliberate
deviations — each one because the mock asserted something the data did not
support, or because the markup would not be accessible:

- **"Tasks completed (7d)" is "Agent tasks"**, measured from recorded runs with a
  real previous-window delta rather than a hard-coded `▲ 12.4%`.
- **"Success rate · avg time" carries its coverage** (`measured N of M`) and
  excludes cancellations from the rate — pressing Stop cannot improve a quality
  figure.
- **"Tokens used (7d) ≈ $X saved" loses the multiplier.** Local inference records
  no cost, so the card sums reported completion tokens and says how many runs
  reported them.
- **"Working now" has no progress bar.** There is no progress channel; the row
  shows elapsed time and the tool loop's round count, and says when a run reports
  no steps.
- **The 7-day chart is real runs**, with a second view for scheduled runs that
  will actually fire (enabled, with a computed next run).
- **Card stats are association counts** (cards · schedules · channels) rather than
  `64 tasks · 98% success · 2.1 s avg`, and the sparkline is the agent's own daily
  run series.
- **The 🧠 memory chip is gone** — an agent has no memory field to report.
- **The `⋯` menu's four actions are real**, and Delete's confirmation says what
  actually happens ("still pointing at it, and not changed by this: 1 schedule,
  2 board cards") instead of the mock's claim that memory, triggers and run
  history are removed.
- **The editor is the mock's modal**, tabs and all: Overview (real figures,
  sparkline, recent runs, actions), Configure (the six sections, nav, live preview,
  footer) and Runs (the real run rows). The panel's old read-only drawer is gone —
  its content is those first two tabs — and the starter personas live in the modal's
  picker rather than in the empty state, so there is one picker instead of two.
- **Permissions offers six toggles, not four.** The drawer's payload builder dropped
  `projectRead`/`projectWrite`, and because an update merges the patch that erased
  them on every save; the editor writes all six and the section shows all six.
- **Triggers and Studio tools are read-only**, and say so. There are no stored
  trigger or tool fields; the section reports the wiring and the tool set the runner
  derives from the selected skills' categories, and names email/webhook as absent.
- **Sort offers only real fields.** "Most tasks" and "Success rate" were run-count
  sorts; a run count is a per-window measurement now, not a stored field.
- **The status tabs do not merge active and busy**, because "busy" is a stored
  flag a user set rather than a measurement.
- **`Stop` aborts.** The run holds an `AbortController`, the cancel route aborts
  it, and the Ollama adapter now attaches the signal to `fetch` — the interface
  had declared one for a while but nothing consumed it.


## Worked example: the Integrations panel

The Integrations panel was redesigned into the directory layout from
`docs/lofi_ai_studio_integrations_redesign.html`. It is the first redesign that is
**not** about one collection: the mock draws twenty-eight "integrations", and the app
already had them — spread across six sources, seven once social accounts shipped, and
eight now that the Craft suite is an MCP client host.
`docs/integrations.md` holds the domain detail and `docs/context/artcraft.md` the client
half; this is the pattern applied.

```
panels/integrations/
  IntegrationsPanel.tsx        # thin root: header, figures, pills, filter bar, grid|list
  types.ts                     # IntegrationKind/Status/Row/Capabilities/Draft, view mode
  integrationCatalog.ts        # pure: kind → label/colour/icon + the CAPABILITY table
  integrationHelpers.ts        # pure: six reads → rows, status, stats, filter, sort
  integrationEditorHelpers.ts  # pure: draft ↔ record, patch, dirty, problem, copy payload
  hooks/
    useIntegrationSources.ts   # the six reads, merged (one place)
    useIntegrationActions.ts   # row actions only: validate/reconnect/sync/test/toggle/remove
    useIntegrationDraft.ts     # the editor's ONE writable state
    useIntegrationsHotkeys.ts  # / search · Esc
  parts/
    IntegrationsHeader · IntegrationKpiRow · IntegrationCategoryPills · IntegrationFilterBar
    IntegrationGrid · IntegrationCard · IntegrationList · IntegrationListRow · IntegrationMenu
    CloudProvidersSection.tsx  # what the Settings page embeds
    shared/IntegrationBadges.tsx
    lightbox/                  # the editor: IntegrationLightbox · IntegrationSourcePicker ·
                               #   IntegrationCredentialsTab · IntegrationSyncTab · IntegrationPreviewRail
```

Five decisions worth remembering:

- **The panel is a directory, not a list.** Six sources with six state shapes become one
  `IntegrationRow[]` (`buildIntegrationDirectory`), and every figure and filter derives
  from those rows — so the pills' counts, the "needs attention" card and the list cannot
  disagree. The raw record behind each row is kept beside it (`records[rowId]`), so the
  editor builds a draft without re-fetching anything.
- **`KIND_CAPABILITIES` is the honesty rule.** One table says what each kind can do
  (primary action, editable?, which tabs, switch?, remove?), and the rows *narrow* it:
  a cloud provider with no key drops its Validate (`withoutPrimary`), a built-in
  calendar drops Sync. The card, the ⋯ menu and the editor all read that one table, so
  a control that cannot act is never rendered.
- **One write surface per kind of write.** `useIntegrationActions` owns the *row*
  actions (validate, reconnect, sync, test, discover, toggle, remove) and
  `useIntegrationDraft` owns the *form* write — the split is deliberate, because the
  draft needs the dirty marker, the problem message and `Ctrl+S` in hand while the row
  actions need only a toast. Both are called once at the root (and once by the
  lightbox, which is self-contained for `QuickDrawer`).
- **The editor is the mock's lightbox, store-routed.** `openDrawer('integration',
  rowId, tab)`, with `QuickDrawer` delegating the kind exactly as it delegates
  `'agent'` — the second kind to do so. `drawerEntityId` is a *row* id
  (`'cloud:openai'`), which is why the drawer's delegation test pins that shape.
  `DrawerTab` gained `'credentials' | 'sync'` for it.
- **The panel does not invent data.** No request counts, no vault score, no health
  percentage, no per-row ping latency, no "38 ms", no tracker list that does not exist,
  and no switch where no stored flag does. Each is listed in `docs/integrations.md`
  with the reason.


### Verification pass: the Integrations redesign

Checked against the mock element by element. It matches, with these deliberate
deviations — each because the mock asserts something the data does not support, or
because the markup would not be accessible:

- **No theme button.** The shell already owns theming (`Layout`, `useAppStore().theme`).
- **"Monthly requests 142.5k" is dropped.** Nothing measures per-integration traffic;
  `usageEvents` measures *generation* requests and belongs to the Dashboard. The card
  is replaced by **Cloud keys stored** (`N / 9`), which is real.
- **"System health & sync: 100% healthy" is a count, not a percentage**, with the
  failing kinds named in the caption.
- **"Vault security: AES-256" becomes a caption on the key count.** The encryption is
  real (AES-256-GCM via `KeyProvider`); a "security score" is not a measurement.
- **No switch on cloud providers, runtimes, accounts or calendars** — none of them has
  a stored on/off flag. Only channels (`enabled`) and third-party rows (`status`) do.
- **No per-row ping latency.** Validate returns a boolean, so the row shows
  `Valid`/`Rejected` plus the **measured** round trip of the action just run.
- **"Tasks & Issues" is "Third-party Integrations"**, listing the real `integrations`
  collection. There is no importer, so Linear/Jira/Notion appear only if a row exists,
  and "Connect & import" is absent.
- **Only Telegram can read "Live"** (`IMPLEMENTED_CHANNEL_PLATFORMS`); a platform with
  no relay is not rendered as connected.
- **The second tab exists only where real sync fields do** (account, channel,
  third-party). An empty tab is a promise the panel cannot keep.
- **Runtime and calendar rows open the same lightbox as an inspector**, with the footer
  saying so and Save disabled — rather than a form that would write nothing.
- **The ⋯ menu is `@radix-ui/react-dropdown-menu`**, not the mock's absolutely
  positioned `div` with a document-level click handler.
- **The tab strip is `role="tab"` buttons and the pills are a filter group** — the same
  split the Models and Video headers use.
- **The mock's per-provider emoji avatars are Lucide icons** with a per-provider brand
  swatch (`CLOUD_PROVIDER_COLOURS`), which is this panel's own table rather than a
  shared one: `CLOUD_PROVIDERS` is server-read identity, and colour is a display
  concern.

### Bugs found on the way

Both were found by the new tests rather than in use, and both are pinned now:

- **An invalid config crashed the editor.** `integrationPatch` parsed the JSON config
  and threw, and `integrationDirty` calls it *during render* — so typing `{ not json }`
  into a third-party config took the whole lightbox down instead of showing the problem
  message. The patch builder is now total (`tryParseConfig`), and `integrationProblem`
  is the only thing that reports invalid JSON.
- **`useAppDialog` was never rendered**, so the "Discard changes?" confirmation could
  never appear and the promise it awaited never resolved. The lightbox renders
  `{dialog.dialog}` like every other owner. (`AgentLightbox` has the same latent gap —
  its own discard guard is unreachable — which is worth its own fix.)


## Worked example: the Jobs panel

`docs/jobs.md` is the reference for what the panel *does*; this is the account of the redesign
itself — the two passes, and what the pattern cost and caught.

It is the first panel that needed **two**. The first restructured the panel to the mock and was
shippable alone; the second built the subsystem the mock's Event trigger needed before that trigger
could be offered at all. The split was not tidiness. The mock shows an event-driven job as a
first-class kind, and shipping the kind without a dispatcher behind it would have produced exactly
the "setting with no effect" failure `docs/agents.md` documents for `TaskSchedule.agentId`.

### What the first pass found

Five bugs, four of them in code the panel already had:

- **A drawer-created job could never fire.** The editor wrote a job with no `workflowId` and no
  `agentId` — it stored the *name* of the target — so `POST /:id/run` answered 400 and the tick
  skipped the row. The one field that decides whether a job can run at all was the one the form did
  not send.
- **`runJob` toasted "undefined undefined"** for an agent job and never invalidated `agentRuns`. The
  endpoint answers with two shapes and the client assumed the first.
- **Three of four tabs rendered the same view**, so `Event-driven` and `On demand` were decoration.
- **The list and its badge disagreed**: the badge counted `taskSchedules`, the list filtered by
  something else.
- **The heatmap read only `workflowRuns`**, so an agent-backed job contributed nothing to it.

The fix for the first is this pattern's "one rule, three readers": `scheduleTrigger()` in
`packages/shared` normalises an absent *or* unrecognised trigger to `'schedule'`, and the tick, the
validator and the panel's tabs all read it. A row that matches no tab cannot vanish from the panel
because two readers disagreed.

### What the second pass had to build first

`workflow.run.failed` is caused by the work a job does. A job that runs a workflow when a workflow
fails fires itself the moment its own workflow fails — so the loop guard is not hardening added after
the feature, it is the precondition for it. `eventLedger` landed first, with its three guards and its
own tests, and only then did any source emit.

The origin travels in an `AsyncLocalStorage` because a **run** is the unit that causes an event, and a
run is an async call chain with no other thread to hang context on. That is the one place this pattern
needed a mechanism rather than a convention, and it is tested for the properties that matter: the
origin is still visible after an `await`, and two concurrent runs do not see each other's.

### The seams, and where each one belongs

Four sources needed a hook, and *where* the hook went was the whole design decision:

| Seam | Why there |
| --- | --- |
| `emit` in a deps object | The caller already had one: the workflow runner's helpers, the webhook router. |
| `onOutputCreated` in `services/outputs.ts` | The choke point. Every generation funnels through two functions to become a Studio URL, so one hook covers nine adapter call sites — and the archiver stays unaware that a Jobs panel exists. |
| `onAgentRunFinished` in `agentRunRecorder` | A module of functions with no deps object to inject into. The seam reports *the row was closed*; the listener decides what that means. |
| `onAfterWrite` on `createCrudRoutes` | The only one that must see **before and after**, because the event it carries is a transition. |

The rule this implies: **hang a hook on the choke point, not on the call sites.** Nine adapters call
`persistOutputs`; none of them changed, and a tenth added tomorrow will not either. The same reasoning
put `runSchedule` in one place, so the tick, the route and the dispatcher cannot drift apart.

And a hook must never be able to fail the thing it reports on. `onAfterWrite` runs after the row is
stored, `onOutputCreated` after the file is on disk, `onAgentRunFinished` after the run row is closed —
in each case the work has already succeeded, so a throwing listener is logged and swallowed rather than
turning a successful write into a 500. All three have a test that throws from the listener and asserts
the operation still succeeded.



### Verification pass: the Jobs redesign

Checked against the mock element by element. It matches, with these deliberate deviations:

- **"Saved ≈ $X" is gone.** Local inference records no cost, so the figure had no source
  (`docs/dashboard.md` makes the same call).
- **The mock's `.seg` pill strip is the shared `SubTab`**, and the hand-rolled `⋯` popover is a Radix
  dropdown — the same substitutions the Board and Activity passes made.
- **Reliability is per job, not per workflow**, and the window is stated on the card: a rate without a
  window is a number nobody can act on.
- **The upcoming timeline is computed from the expression**, not read from the stored `nextRunAt`.
  The stored value is a convenience the tick rewrites, and a row whose convenience is stale still
  shows the right next run.
- **The editor offers two kinds, not the mock's three.** `TaskSchedule` has no `skillId`, and the run
  route runs a workflow or an agent.
- **The Event trigger is rendered only when `IMPLEMENTED_JOB_EVENTS` is non-empty**, so the picker can
  never offer a trigger with no source — while a job that *already* carries one stays editable if its
  flag is later withdrawn, because a trigger the draft carries is not silently rewritten.
- **No retry, timeout, notify, catch-up or overlap controls.** `TaskSchedule` has none of those
  fields, and each would be a switch that writes nothing.

### Bugs found on the way (the Jobs pass)

- **`runJob` sent the wrong body and read the wrong field.** It assumed a `WorkflowRun` for every job,
  so an agent job's reply toasted as "undefined undefined" and `agentRuns` was never invalidated —
  the run it had just produced did not appear in the list it was listed in.
- **`agentId` was stored and never consulted.** A job naming an agent was a setting with no effect
  until `runSchedule` began running the agent, which is what makes the Agents panel's "On a schedule"
  trigger real.
- **An agent job's run was recorded as `'schedule'` even from *Run now*.** The extracted
  `runSchedule` passes the job's own trigger, so a manual run records a manual run.

## Worked example: the Settings panel

The Settings page was rebuilt to the layout in
`docs/lofi_ai_studio_settings_redesign.html` — a sidebar of sections beside one column of
section cards, a search box, a diagnostics dialog, export/import, and the floating
unsaved-changes bar. `docs/settings.md` holds the domain detail; this is the pattern applied,
and it is the first pass whose most useful finding was a field the app **stored and never
read**.

```
panels/settings/
  SettingsPanel.tsx          # thin root: header, KPI row, toolbar, sidebar + one section, dialogs
  types.ts                   # SettingsCategoryId, SettingsDraft, SettingsSectionProps, KPI/diagnostic shapes
  settingsCatalog.ts         # the category / row / endpoint / storage / about tables
  settingsHelpers.ts         # pure: draft↔record, patch, dirty, reset, import, search, KPIs, diagnostics
  hooks/
    useSettingsDraft.ts      # the ONE writable state: draft, patch, dirty, save, discard, reset, import
    useEndpointProbe.ts      # the per-endpoint Test (raw fetch, unchanged)
    useSettingsDiagnostics.ts# rows over three reads the page already makes
    useSettingsHotkeys.ts    # / search · Ctrl/Cmd+S · Esc
  parts/
    SettingsHeader · SettingsKpiRow · SettingsToolbar · SettingsSidebar
    SettingsSectionCard · SettingsRow (label-left/control-right)
    sections/ AppearanceSection · RuntimeEndpointsSection · StorageLocationsSection
              CloudSection · AboutSection
    dialogs/  SettingsDiagnosticsDialog · SettingsExportDialog
    shared/   SettingsBadges
```

Five decisions worth remembering:

- **One draft, one write.** The mock's per-section Save buttons became a single draft with the
  floating bar, `Ctrl/Cmd+S` and a discard. That is what makes the patch rule possible:
  `settingsPatchFromDraft` sends only the fields this page owns (`theme`, `modelsDir`,
  `runtimes`) and only the ones that changed, because `PUT /api/settings` **merges**. A
  full-body write would have reverted `outputDir` and the cloud rows on every save — the same
  class of bug `docs/integrations.md` documents for blank secrets. `runtimes` travels whole,
  because the server replaces that object rather than merging into it.
- **The page shows what it can prove.** Four figures, each with a coverage rule: connected
  runtimes (offline counted in the denominator), host memory, data drive, and models on disk
  (only the sizes the runtimes reported). A read that has not arrived is `—` with a caption,
  never a zero.
- **Reported is not stored.** The resolved storage roots come from
  `GET /api/settings/storage-paths` and are read-only — the store cannot describe the directory
  it lives in — while `modelsDir` is the one path the page owns, with an empty value meaning
  "the default".
- **The search reads the tables the sections render.** `SETTINGS_ROWS` is derived from the same
  endpoint/storage/about arrays the sections map over, so a row cannot exist without being
  findable; a term is matched against the row's **section name** as well as its label,
  description and keywords, which is what makes "storage path" work.
- **Import is a draft action, not a second write path.** `sanitizeImportedSettings` accepts both
  this page's export and a full `GET /api/settings` record (the three owned fields sit at the
  same paths in each), ignores the keys it does not own, and returns a **draft** — so an import
  is reversible with Discard and travels the same save path as a typed edit.

### Verification pass: the Settings redesign

Checked against the mock element by element. It matches — the header's three actions, the KPI
row, the search, the sidebar with badges, the section cards with label/description/control
rows, the unsaved bar and the three modals — with these deliberate deviations:

- **Six of the mock's seven sections are absent.** General & Profile, the GPU knobs, Storage &
  Retention, Privacy & Security, Agents & Workflows, Voice and Advanced all describe fields that
  do not exist. Rendering them would have produced switches that write nothing, which is the
  failure `docs/agents.md` documents for `TaskSchedule.agentId`. `docs/settings.md` lists each
  one with its reason.
- **"Security vault level: 100%" is not a card.** The AES-256-GCM scheme is a fact about the
  implementation, not a measurable figure, so it is a caption in About — the same call the
  Integrations pass made for its "vault security score".
- **No version number.** Nothing exposes one (`/health` answers `{ status, timestamp }` and
  there is no build-time define), so About shows the licence, the store path, the encryption
  fact and the repository instead.
- **The badges are real figures** — the current theme, `connected/total` runtimes, whether the
  models directory has moved, and how many cloud keys are stored — rather than the mock's
  hardware literals.
- **No header theme button.** The shell owns theming (`Layout`), so the theme lives in the
  Appearance row and is not duplicated in the header.
- **The section nav is plain buttons with `aria-current`**, matching `SubTab`, rather than a
  roving-tabindex `tablist` that would be the only one in the repo.
- **`Reset to defaults` does not touch `outputDir`.** The server resolves it; writing a literal
  would pin a stale path. The dialog says so.
- **A blank endpoint is a warning in Diagnostics, not a failure.** An install with no Unsloth is
  a normal install.

### Bugs found on the way (the Settings pass)

- **`defaultParams` was stored and read by nothing.** The old page wrote four modalities' worth
  of defaults; every generator panel seeds its own parameters from the shared
  `DEFAULT_*_PARAMS`. It was removed from the record, the seed and the page rather than kept as
  a setting with no effect.
- **The seed disagreed with the type about its own key.** It wrote `defaultParams.chat` while the
  shared type and the page used `defaultParams.text`, so a fresh install had no text defaults
  and the page silently fell back to hardcoded literals that merely mirrored the shared
  constants. Removing the field removed the mismatch with it.
- **`PUT /api/settings` had no validator.** Any body was merged: a theme outside the union, a
  non-string endpoint, or — via the new import path — an arbitrary key that would sit in the
  record for ever. The route now refuses what the page could not render, including any top-level
  key it does not own. It deliberately does **not** enforce a URL shape on an endpoint:
  `new URL('localhost:11434')` throws, and the page writes `runtimes` wholesale, so that rule
  would have blocked saving a value already in someone's store.
- **The About card hardcoded a stale store path** (`~/.lofiaistudio/lofiaistudio.json`) as its
  fallback; it now reads `storagePaths.storePath`.
- **`modelSizeBytes` was moved to `packages/shared`** (`modelMetadata.ts`) so the "Models on
  disk" figure is the same number the Models panel shows, rather than a second copy of the
  llama.cpp/Ollama metadata rule. `modelPanelHelpers` re-exports it, so that panel's call sites
  and tests are unchanged — the `workflowFormat` precedent.
- **The panel had no tests at all**, while `docs/integrations.md` already told people to run
  `npm test -w @lofiaistudio/web -- src/components/panels/settings`. It now has two files: the
  pure rules, and the panel driven over MSW — including the write, asserted by body.

## Worked example: the Servers panel

The Servers panel was rebuilt to `docs/LoFi AI Studio · Servers redesign.html` — the last panel in
the redesign series, and the only one that needed **server-side work first**: real Start/Stop/Restart
and per-runtime logs, recorded lifecycle transitions, and a way to point Studio at a server it has no
dedicated adapter for. `docs/servers.md` holds the domain detail; this is the pattern applied.

```
packages/shared/src/
  runtimeServices.ts           # the SERVICE table: which adapters share one process, one port, one command
  types/runtimeEvents.ts       # RuntimeEvent — the recorded transition
apps/server/src/
  adapters/openaiChat.ts       # the OpenAI wire protocol, extracted so the local runtime and the cloud
                               #   providers share ONE streaming loop
  adapters/openaiCompatible.ts # the generic local runtime (LM Studio, llama.cpp --server, vLLM)
  services/runtimes/
    endpoints.ts               # env → stored record → default (the fix for a field nothing read)
    processSupervisor.ts       # launch, readiness, teardown, crash handling, the log ring buffer
    runtimeEventRecorder.ts    # transitions → a runtimeEvents row + an Activity row
    runtimeEventRetention.ts   # 30 days, pruned at boot and daily
  routes/api/runtimes.ts       # status · connect · supervisor · probe · start/stop/restart · logs · events · discover
apps/web/src/
  stores/serversStore.ts       # the view only: tab, filters, the open lightbox
  lib/queries/runtimes.ts      # status, supervisor snapshot, events, the process actions, probe, discover
  components/panels/servers/   # the panel (see `docs/servers.md` for the file tree)
```

Five decisions worth remembering:

- **The panel keys on the *service*, not the adapter.** `qwen3-asr` and `qwen3-tts` are one process on
  one port, so a table keyed by `RuntimeType` would have drawn two cards, two Start buttons and two
  port conflicts for one thing. `RUNTIME_SERVICES` (shared, so the supervisor and the panel cannot
  disagree) makes `SERVICE_FOR_RUNTIME` total over `RuntimeType` — pinned by a test, which is how
  adding a runtime in this pass made the compiler and that test name every place that had to grow.
  The same table is what makes the conflict detector correct: it looks for two **services** on one
  address, so the pair that legitimately shares port 8001 is not reported as a conflict.
- **Capabilities are the honesty rule, and they are derived, not declared.** `serviceCapabilities(service,
  supervisionEnabled)` reads the service table and the supervisor's own flag, so a built-in has no
  Start, a service with no endpoint key has no Test, and *everything* process-related disappears when
  `LOFIAISTUDIO_SUPERVISOR` is off. `startBlockedReason` then answers *why* the one remaining button
  is disabled — supervision off, or no command stored — instead of leaving an inert control.
- **Two write surfaces, split by kind of write.** `useServerActions` owns the row actions (start,
  stop, restart, test, reconnect) and `useServerDraft` owns the *form* (the endpoint, the process
  config, the write-only key). The split is the Integrations panel's, for the same reason: the draft
  needs the dirty marker, the problem message and the patch rules in hand, while a row action needs
  only a toast and a busy flag. Both are called once, at the root.
- **The patch rule is the data-safety rule.** `serverPatchFromDraft` sends only what changed, and
  `runtimes` travels **whole** — because `PUT /api/settings` replaces that object rather than merging
  into it, a patch naming one endpoint would delete the other four. A blank key is never sent (so
  saving an endpoint cannot wipe a stored secret), and an emptied endpoint *deletes* the key, which is
  how a service is un-pointed. The panel test asserts the body, not the toast.
- **Nothing claims a history it does not have.** Transitions are recorded (so *Events* and *incidents*
  are measurements), but nothing samples state on a timer — so the mock's 30-day uptime strip is a
  transition log instead, and each row names the observer that recorded it.

### Verification pass: the Servers redesign

Checked against the mock element by element. The header, the KPI row, the hardware row, the three
tabs, the card grid with per-card actions, the four-tab lightbox and the conflict banner all match,
with these deliberate deviations (each also in `docs/servers.md`):

- **Six KPI cards, all measured, each with its coverage caption.** "Memory in use / 32 GB" is the
  *host* figure `GET /api/system/resources` reports, not a per-service attribution nothing measures;
  "Models loaded" carries `n of m · reported by x of y services`; every figure with no measurement is
  `—` with the reason, never a zero.
- **The hardware row has no GPU card.** Only ComfyUI reports VRAM, so the fourth card is the VRAM a
  runtime reports *about itself* and names which one did.
- **"Start all" became "Reconnect runtimes".** `POST /api/runtimes/connect` re-probes; it launches
  nothing, and a button that said "start" would be a claim the endpoint cannot keep.
- **The Runtimes tab is the mock's *Runtime connections* plus its *Process control*.** They are one
  card per service because they are one subject — splitting a process's state from its controls would
  put Stop on a different card from the state that justifies it.
- **Dependencies is derived.** The mock's modality→runtime map is hard-coded; here each modality shows
  the provider the app is *pointed at* (`modelStore.selectedProvider`), whether that provider is
  local, and whether its service is online — so the impact list is real rather than a guess.
- **Activity is the transition log**, not a 30-day uptime strip.
- **The lightbox's Models tab is read-only** with *Open in Models*, because `loadSemantics` gives each
  runtime a different meaning for "load" and the Models panel already owns that action.
- **Configure draws no request timeout** (no adapter reads one) and no process fields for a built-in.
- **No header theme button**, and `SubTab` for the tab strip — the shell owns theming and `SubTab` is
  the repo standard the Models, Video, Audio, Code and Integrations headers already use.

### Bugs found on the way (the Servers pass)

- **The stored runtime endpoints were read by nothing.** `app.ts` built the adapter registry from
  `config.runtimeEndpoints` (environment variables) alone, so editing an endpoint in Settings — or in
  this panel's Configure tab — wrote a dead field. `services/runtimes/endpoints.ts` now resolves
  **environment → stored record → shared default**, `app.ts` uses it, and the runtimes route re-points
  the adapters before every status read. `docs/settings.md` was corrected.
- **A user-pressed Restart recorded a `started` transition.** The supervisor's own test caught it: the
  event type is now keyed off `launchReason`, so a restart is a restart in the log, in the Activity
  feed and in the panel.
- **The watchdog recorded one outage twice.** `qwen3-asr` and `qwen3-tts` are one service, so a probe
  change arrives from both adapters. `recordRuntimeTransition` drops the duplicate when the newest
  connectivity row for that service already says the same thing — otherwise one outage would appear
  twice and inflate the incidents figure.
- **The supervisor's `autoStart: "false"` was truthy.** `if (config.autoStart)` read the string as *on*;
  the settings validator now refuses a non-boolean, the same class of bug `docs/agents.md` documents
  for agent capabilities.
- **The panel's heading order skipped a level.** The axe scan on the *panel* passed while the one on
  the *open lightbox* failed: the panel's `h1` was followed by the lightbox's `h3` section headings.
  The dialog title is now an `h2` — a real fix (screen readers navigate by level) that only the second
  scan could have found.
- **The view store leaked the open lightbox between tests.** `useServersStore` is module-level, so a
  test that opened Configure left it open for the next one — and an axe scan that silently includes a
  previous test's dialog is worse than no scan. `beforeEach` now resets the view, and the second axe
  test opens the lightbox *deliberately*.
- **The shared catalogue test caught a modelling point, not a bug.** It asserted that every external
  service has a launch-command hint; the generic OpenAI-compatible service has none, correctly —
  Studio cannot know how you start vLLM, and a guessed command is worse than an empty field. The
  assertion was split into "where Studio knows one" and "where it cannot", with the reason written
  down.
- **The Activity panel's type table needed the six new types.** Its test pins the types the server
  emits, so adding `runtime.started` … `runtime.offline` failed the pin until the table (and the
  test's list) grew — which is what that test is for.



## Worked example: the Storage panel

The Storage panel was redesigned from
`docs/lofi_ai_studio_storage_vectors_redesign.html` into the directory-first layout, and it is
the first redesign whose mock's *second half* had no data at all. `docs/storage.md` holds the
domain detail; this is the pattern applied, and the two bugs it turned up on the way.

```
panels/storage/
  StoragePanel.tsx            # thin root: header, figures, tabs, crumbs, filter bar,
                              #   listing + detail rail, bulk bar, hotkeys, dialog.dialog
  types.ts                    # StoragePanelTab, StorageKpi, FolderStats,
                              #   StorageEntryCapabilities, StorageEntryHandlers
  storageCatalog.ts           # pure tables: category pills, sort options,
                              #   source→service, handoff targets, KPI tones
  storageHelpers.ts           # pure: filter, sort, stats, breadcrumbs, media URL,
                              #   capabilities, labels and coverage captions
  hooks/
    useStorageDirectory.ts    # the listing read + navigation
    useStorageFileView.ts     # the listing as drawn (filtered, sorted, selections resolved)
    useStorageActions.ts      # ONE write surface: delete, upload, download, copy, handoffs
    useStorageKpis.ts         # sources + totals + runtimes + disk → the four figures
    useStorageHotkeys.ts      # `/` search · Esc
  parts/
    StorageHeader · StorageKpiRow · StorageSourceTabs · StorageBreadcrumbs
    StorageFilterBar · StorageBulkBar
    browser/  StorageGrid · StorageList · StorageMenu
    detail/   StorageDetailRail
    shared/   StorageBadges
```

Five decisions worth remembering:

- **The listing is a query, and `(source, path)` is its key.** The panel used to keep `files`,
  `isLoadingFiles` and `filesError` in its store and call `loadDirectory()` again after every
  delete. A keyed read makes switching source or folder a new key, going back instant, and a
  write a matter of invalidating a prefix — which is what removed three fields and the manual
  reload. The store keeps the *view* state, and the *source list* (see below).
- **The source list deliberately stayed in the store.** Four other panels'
  Save-to-Storage hooks read `sources`, `activeSourceId`, `isLoadingSources` and call
  `loadSources()`; that is a cross-panel contract, and the honest move was to keep it and
  document the cost (two requests for the same list) rather than restructure four panels inside
  a Storage redesign.
- **One derivation draws the listing.** `useStorageFileView` returns the filtered, sorted rows
  *and* the two selections resolved against them, so the pills' counts, the rows, the toolbar
  and the empty state cannot disagree — and a deleted file cannot leave the rail showing a
  copy that no longer exists.
- **The server decides the media URL.** Each entry carries `mediaUrl` only when the server can
  actually serve it (the mount is registered under the same `exists` check), so the panel
  never points an `<img>` at a guess — the `CodeFileEntry` contract, for the same reason. The
  panel's own `getFileUrl` helper, which built the URL client-side, is gone.
- **`useStorageActions` returns the dialog element.** `useAppDialog`'s state is
  component-local, so the component that awaits `confirm()` must also render the dialog — the
  exact gap the Integrations pass found, and the reason the actions object carries it rather
  than the root calling `useAppDialog` separately.

### Verification pass: the Storage redesign

Checked against the mock element by element. It matches — the header, the four figures, the
source tabs, the breadcrumbs, the pills, the grid/list toggle, the ⋯ menu, the detail
inspector and the upload affordance — with these deliberate deviations:

- **No vector half.** The mock's fourth source tab, its per-file "Vector Indexing" tab, its
  "Vectorized" badge, its "Generate Embeddings Now" and its four vendor databases are absent,
  because no adapter can produce an embedding and there is no vector store. A tab that writes
  nothing is the failure `docs/agents.md` documents for `TaskSchedule.agentId`.
  `docs/storage.md` lists what the subsystem would need, in the order it should land.

  > **Superseded.** The subsystem landed in a second pass; see *The Storage vector phase* below
  > and `docs/vectors.md`. The reasoning is what carried over: the tab was absent until it could
  > write something real, and the figures it draws are still measured rather than mocked.
- **"Code & Tensors" is two pills.** `text` is source code the panel can show you; `other` is
  a binary blob (`.safetensors`, `.bin`) it can only hand you. The mock's single pill conflated
  them, and `other` had no pill at all before this pass.
- **The per-tab counts are real totals** (`GET /api/storage/stats`), not the mock's count of a
  fixture array the client never had. A source whose directory is missing reads `0` and says
  "not written yet".
- **"Storage usage 48.2 GB / 250 GB" is the host drive**, labelled as the whole drive rather
  than as this source's footprint, and `—` when the platform cannot answer.
- **"Connected runtimes 3" is a real derivation** — connected ÷ total over the services that
  write these sources — with the offline one named, and `—` before the list arrives.
- **The bulk toolbar is kept** (the mock has none), and so are the three cross-panel handoffs
  and the 3D/JSON/text previews.
- **The detail inspector is a rail, not the mock's lightbox**, and its sections are stacked
  rather than tabbed: at ~340 px, tabs would hide the metadata behind a click for no gain. The
  mock's third tab does not exist, so there is no tab to render.
- **No theme button** — the shell owns theming.
- **No folder creation**, although `POST /mkdir/:sourceId` exists: the mock asks for no
  affordance.

### Bugs found on the way (the Storage pass)

Both are about a directory being resolved twice, and both would have shipped silently:

- **The panel browsed one root while the mount served another.** `routes/api/storage.ts`
  resolved Studio's outputs from `LOFIAISTUDIO_CONFIG_DIR` alone, ignoring
  `LOFIAISTUDIO_DATA_DIR`, while the static mount (and the Code workspace) use
  `paths.outputsDir()`. With only the data dir set, the listing and every preview disagreed
  about which files existed.
- **An archived asset was written to one root and served from the other.**
  `services/outputs.ts`'s `studioOutputsDir()` had the same bug, and it is the function
  `persistOutputs`/`persistOutputBytes` write through — so every generated image, video, audio
  clip and mesh was saved under `~/.lofiaistudio/outputs` and published as a URL on
  `$LOFIAISTUDIO_DATA_DIR/outputs`, i.e. a 404 for every generation. It now delegates to
  `paths.outputsDir()`, which `paths.ts` documents as the single source of truth.
- **The hidden-directory filter was about to become a second copy.** The Storage panel's
  totals walk needed the same "no dotfiles, no `node_modules`, no symlinks" rule the Code
  panel's tree walk already had, so it moved to `services/directoryWalk.ts` and `code.ts`
  imports it — one table, so a folder counted by one panel cannot be invisible in the other.

### The Storage vector phase (the mock's second half, built)

The mock's right-hand half — collections, a query playground, per-file "Vector Indexing" — had no
data behind it, so the first pass left it out. Building it was a **server-first** job: a panel
drawn before the subsystem exists is the thing this doc keeps warning about. What the second pass
added, and what it changed in the first pass's files:

```
apps/server/src/services/vectors/
  vectorIndex.ts        # pure: chunkText, contentHash, the three metrics, topK, blob codec
  vectorRepository.ts   # the SQL accessor: CRUD, transactional per-file replace, file states
  vectorIndexer.ts      # the run: walk → read → chunk → embed → replace, with caps
apps/server/src/routes/api/vectors.ts
apps/server/src/services/storageSources.ts   # the source table + the one traversal guard
apps/web/src/lib/queries/vectors.ts
apps/web/src/components/panels/storage/
  hooks/useStorageVectorStates.ts
  parts/vectors/  VectorIndicesTab · VectorCollectionCard · VectorCreateDialog
```

Five decisions worth remembering, in the order they mattered:

- **The source table had to be shared before the indexer could walk it.** `routes/api/storage.ts`
  had its own `sourceDirs()` / `SOURCE_LABELS` / `mediaUrlFor` / path-traversal check. An indexer
  walking "the same" directories from a second copy of that table is exactly the bug the Storage
  pass had already found twice (see above), so the table moved to `services/storageSources.ts` and
  the route was refactored onto it — `storageSources()`, `storageSource()`, `resolveInsideSource()`,
  `mediaUrlFor()`. The route's 35 tests passed unchanged afterwards, which is what made it a
  refactor rather than a rewrite.
- **Embeddings are a capability, not a modality.** `Modality` has no `embedding` member, and adding
  one would ripple through every model picker in the app. `asEmbedCapable(adapter)` is the
  `asChatCapable` precedent, and `GET /api/vectors/models` derives the picker's list from it — so a
  runtime that cannot embed is *absent* rather than listed and then failing on the first run. The
  route re-checks it on create, because the panel is not the enforcement point.
- **A create is instant; a build is not.** `POST /collections` creates, `POST /:id/index` starts the
  run and answers **202** with the row the run has already written (`status: 'indexing'`). The panel
  adopts that row and polls (1.5 s while indexing, not at all otherwise). The first version
  *invalidated* the collections query on success, which re-fetched a row that could have raced the
  run's first write — the seeded row is the run's own state, and the poll is what follows it.
- **Incremental means two comparisons, not one.** `size` + `modified_at` skip a file without reading
  it; a `content_hash` column catches the file whose times moved but whose bytes did not, so a
  `git checkout` or a `touch` costs no embeddings. Without the hash the second case silently re-embeds
  a folder.
- **The panel's figures are the collections' own counts.** No vector KPI on the header, no
  "Vectorized" badge on every file: a chip is `Indexed` / `Index stale` and only appears when the
  server says a collection holds *that* file. The mock's `2.7M vectors across 4 databases` became
  the sums of real rows on one engine, with `0` and `—` for a collection that has never been built.

Two things the mock asked for that are deliberately *not* here, and why: a KPI for vectors (a
figure before any collection exists measures nothing), and a "Generate Embeddings Now" button (the
collection's Build index is that action, with a folder and a model attached — a free-floating button
would have nothing to embed into).

#### Bugs found on the way (the vector pass)

- **`POST /collections` could create an unbuildable collection.** The first version accepted any
  `runtime` string. A collection whose runtime cannot embed is a row that fails on every run, so the
  route now refuses it with the reason — the same rule the Models panel applies to a load action
  that cannot act.
- **The create dialog froze its model selection at mount.** `useState(models[0] ? … : '')` runs on
  the first render, when the models query has not answered yet, so the form's model was permanently
  empty and the submit button permanently disabled — for everyone, always. The selection is now
  *derived* (`modelKey || first model`), which is the rule for any form whose options arrive
  asynchronously. The panel test that posts a draft is what caught it.
- **A search's scores are not one scale.** An L2 result is a distance and sorts ascending while the
  two similarities sort descending, so the metric is stored with the collection and the playground
  prints which way to read it. `isBetter()` is the single place that knows the direction; the test
  suite pins it with an L2 collection on purpose.

## Worked example: the Skills panel

`docs/skills.md` is the reference for what the panel *does*; this is the account of the redesign.

It is the panel where **measurement came first**. The mock's top half — Runs, Success rate, Avg
latency, a sparkline per row — had no source at all, so the subsystem that records a run was built
before the panel that reads one. That order is the point: the alternative is a redesign that draws
figures it cannot compute, which is exactly what the panel it replaced did.

### What the old panel's numbers actually were

Four fields on the `Skill` row, none of them measured:

- **`usedBy`** — written as `Math.max(usedBy, 1)` by the workflow runner. A 0/1 flag dressed as a
  count, and not a count of what references the skill: it said `1` for a skill twelve agents named,
  and `0` for one an agent called a thousand times.
- **`runs7d`** — a *window* count stored on the row. Only workflow `skill` nodes incremented it, so
  an agent tool call and the panel's own Test run were invisible, and nothing ever reset it: after a
  week the "7 days" column was a lifetime total.
- **`avgLatency`** — a hand-typed string (`'0.4s'`, `'—'`) that the panel **sorted lexicographically**,
  so `'0.4s'` sorted before `'1m 10s'` and `'—'` sorted before both.
- **`cost`** — a hand-typed string, always `'Free'`, shown as a column.

Three of the four are gone from the type. `cost` stayed, because a declaration is not a lie as long as
it is not drawn as a measurement — it is now a note, labelled "declared, not measured", and the Cost
column is gone.

### The subsystem, before the panel

`skillRuns` + `skillRunRecorder` + `skillRunRetention`, built to the rules the usage and agent-run
recorders already established (a duration only when one was measured; a failure recorded with its
duration; a skip that is neither). Three decisions worth recording:

**Record at the callers, not in the executor.** `executeHttpSkillRequest` is pure and has no idea what
asked for the call, so the recorder is called from the three places that do: the execute route
(`panel`), `skillTools.ts` (`agent`), and the workflow runner's `skill` node (`workflow`). A recorder
inside the executor could not name the trigger, and the trigger is the field that makes a run count
mean something.

**The Activity row is written by the recorder.** Three surfaces execute skills; a run that went
unlogged on one of them would make the Activity panel's `skill.*` filter quietly incomplete.

**No listener seam.** `agentRunRecorder` has `onAgentRunFinished` because the Jobs panel subscribes to
it. Nothing subscribes to a finished skill run, and a seam nothing reads is the "setting with no
effect" this project keeps refusing.

### The deliberate contract change

`POST /api/skills/:id/execute` used to answer `400` for anything that was not an HTTP skill, and its
test asserted exactly that. The route now dispatches on the skill's own `executionType` and answers
`{ kind, status, result }` for all three, so the panel's Test tab can render per kind. The old
assertion narrowed to "a **workflow** skill with no `workflowId`" — a case that is still refused, and
still refused *before* anything is recorded, so a misconfigured row cannot leave a phantom run.

That is the shape of a contract change this pattern allows: the test that pinned the old behaviour is
updated deliberately, in the same change, with the reason written down.

### The versions decision

`SkillVersion` is `WorkflowVersion`'s shape, not the mock's. The mock shows semver strings (`v1.3.0`)
and a "3 versions" badge; the implementation has **one** monotonic integer, and the badge reads the
newest row from the versions list rather than a stored field on `Skill`. A second counter beside a
monotonic one is the dual-field mistake `WorkflowVersion` was already cleaned of, and the panel's job
is to report what is stored rather than to look like the mock.

The interesting part is the restore. `skillRestorePatch` returns a `Patch<Skill>` — the type
`packages/shared/src/defined.ts` created for exactly this — because a restore has to **clear** a field
the version never had. `Partial<Skill>` cannot express "explicitly `undefined`" under
`exactOptionalPropertyTypes`, and the repository's merge then drops the key. Without that, restoring
v1 of a skill that had no endpoint would leave the endpoint it gained since, which is not a restore.

### Bugs the redesign removed

- **A fabricated Marketplace.** A hard-coded array of three skills whose "Install" button created
  *duplicates* of the seeded rows — including a second `reddit.subreddit_top`. There is no registry
  behind it, so the tab is gone and Import is the honest version of the idea.
- **An unconditional import toast.** "Imported successfully" fired whether or not anything was
  imported. The import now reports per entry and counts what actually landed.
- **`Ctrl+Enter` ran a skill.** It executed "the first enabled skill in the visible list" — a network
  call at whichever row happened to sort first, with no inputs and no confirmation.
- **`<tr onClick>` with four buttons inside it.** The row was a click target containing buttons, so
  every button click also opened the drawer and no button was reliably reachable by keyboard. The name
  is now the only control on the row.
- **A static Custom tab** that rendered a fixed set of invented skills, and a detail footer that
  restated `usedBy`/`runs7d`/`avgLatency` as though they were measurements.
- **No loading or error state**: the list rendered "no skills" while the request was in flight.

### What the pass cost, and what it caught

The panel needed two passes, like Jobs: the measurement first, then the panel. The cost was a
deliberate contract change and a three-field retirement across five writers (`workflowImport`,
`managementTools` twice, the seeds twice, and the drawer's skill form, which is now delegated away).

The tests are where the honesty rules live rather than in prose: `skillHelpers.test.ts` pins that a
skip is out of the rate but in the total, that an unmeasured latency is `null` and not `0`, that a
measurement-backed sort puts unmeasured rows last, and that an internal skill is not "unavailable".
`skillEditorHelpers.test.ts` pins the wire rule — that a cleared field is sent as an empty value
because `JSON.stringify` would drop `undefined` and the stored value would survive.

Two helpers moved out of the Agents panel on the way, because this panel needed the same ones:
`lib/windowRange.ts` (the local-day run window) and `lib/formatMetrics.ts` (a measured duration, a
compact count, a delta that refuses to invent a baseline). `agentHelpers` re-exports both, so that
panel's call sites and tests did not churn — the `workflowFormat.ts` precedent.

## Worked example: the License panel

The License panel was rebuilt to `docs/lofi_ai_studio_license_support_redesign.html`, and it is the
clearest case in the set of a mock that is mostly **not** about this app. The design is a pricing
and sponsorship page: three purchasable tiers, a licence-key field, an offline `.lic` upload, a
sponsorship goal and live GitHub counters. This build has none of those, and inventing them would
have meant inventing a licensing subsystem to sit behind them.

```
panels/license/
  LicensePanel.tsx          # thin root: header, KPI row, editions, two cards, the one dialog
  types.ts                  # LicenseKpiId, LicenseKpi, SupportChannelDef, EditionDef, LicenseView
  licenseCatalog.ts         # every claim: editions, support channels, the absence notes
  licenseHelpers.ts         # pure: KPIs, the one-place fallback, text normalising, the blob
  hooks/useLicenseView.ts   # the one read, with the fallback applied once
  parts/ LicenseHeader · LicenseKpiRow · LicenseEditions · LicenseDetailsCard
         LicenseProjectCard · LicenseCard · LicenseRow
         dialogs/LicenseTextDialog · shared/LicenseBadges
```

Four decisions worth remembering:

- **The facts moved to the server, and the panel stopped carrying a copy.** ~1 KB of MIT text in
  the web bundle is a second copy of a document that changes independently, and the version only
  the manifest knows. `GET /api/license` reads both from the repository root (`services/licenseInfo.ts`)
  and answers `null` for anything it could not read — the `/api/settings/storage-paths` precedent,
  for the same reason: the browser cannot reach that directory.
- **Every claim is a row in a table.** The editions, the support channels and the absence notes
  live in `licenseCatalog.ts`, so "there is no second edition", "the vector feature is one SQLite
  index" and "there is no GitHub Sponsors page" are assertions a test can hold rather than prose
  in markup. `licenseCatalog.test.ts` pins all three.
- **No store and no hotkey hook, on purpose.** Nothing crosses a component boundary here, and the
  one overlay owns its Escape — so both omissions are recorded in `docs/license.md` rather than
  left to look like an oversight.
- **The panel says what it does not offer.** Most panels simply omit what the mock invented; this
  one also prints one line — *"no licence key, activation step or expiry — MIT needs none"* —
  because a reader arriving from the design goes looking for a key field, and a dash with no
  explanation reads like a bug.

The tests are where the honesty rules live: `licenseHelpers.test.ts` pins that an unread version is
`'—'` and that the fallback keeps only the facts that are true of the project, and
`LicensePanel.test.tsx` asserts there is **no price, no key field and no activation control** on
screen — the assertions a redesign copying a mock would fail.



## Worked example: the Users console

The Users panel was rebuilt to `docs/redesign/LoFi AI Studio · Users redesign.html`, and it
is the redesign that needed the **most** server work — not because the panel was ambitious,
but because the mock is a security console and most of what it draws did not exist.
`docs/users.md` holds the domain detail; this is the pattern applied.

```
packages/shared/src/
  types/security.ts            # the policy record
  securityPolicy.ts            # defaults, limits, validation, the change summary
  authPolicy.ts                # passwordProblem now takes the effective policy
apps/server/src/
  services/auth/securityPolicy.ts   # the keyed setting + accessor
  routes/api/security.ts            # GET/PUT, gated owner/admin, audit row
  routes/api/users.ts               # CRUD + validator + guard + sessions
  routes/api/userWriteGuards.ts     # the two admin rules, pure
  routes/api/organizationMembers.ts # every membership, one read
  routes/api/userSessions.ts        # every live session, one read
apps/web/src/
  lib/queries/{users,security}.ts   # the reads, keyed
  stores/usersStore.ts              # filters, selection, audit axes
  components/panels/users/          # root + types + catalog + helpers + hooks + parts
```

Five decisions worth remembering:

- **The panel is a console, not a list.** Five tabs over one dataset, and the tab is
  **URL state** (`?tab=`) because `/roles` already deep-links into it — which is the same
  "the URL is the source of truth" rule the router follows for navigation, applied to one
  panel's tabs. The filters live in a store; the dialogs' drafts live at the root.
- **One read surface, one write surface.** `useUsersData` joins six reads (users,
  organizations, memberships, roles, sessions, activity) and derives every figure once, so
  the KPIs, the table, the health card and the audit rows cannot disagree.
  `useUserActions` is the single write path, which is where the two guards and the
  membership plan live.
- **The guards are the server's, and the panel mirrors them.** "Never remove the last
  active owner/admin" and "never remove or disable yourself" are enforced in the route
  (`userWriteGuards.ts`) because a UI guard is a courtesy and not a boundary; the table and
  the bulk bar then disable the control **with the reason** rather than letting a batch
  fail with a 400. Wiring them needed two new optional seams on `createCrudRoutes` — a
  `guard` (actor-aware, judged against the row the write would produce) and a `prepare`
  (server-owned fields stamped before validation, which is how an invitation gets its
  expiry from the policy rather than from the caller).
- **The one editable tab is a policy, and it is enforced.** The mock's Security tab is
  switches; making them real meant a stored record and six enforcement points. Two
  judgement calls are in the code: the password floor is 8 (the value this build already
  enforces, so a policy cannot weaken it), and lock-out ships **off** (a local studio that
  can lock its own owner out is worse than the rate limiter it already has).
- **The panel does not invent data.** The 2FA column is Provider, the IP column is the
  event's message, Access is read-only, Tokens are absent, and New role is absent because
  the stored role name *is* the role union. Each is listed in `docs/users.md` with the
  reason, and the security tab prints the not-implemented list rather than leaving a reader
  who saw the mock to wonder where the switches went.

### Verification pass: the Users redesign

Checked against the mock element by element. It matches — the header's two actions, the
five-card KPI row with the health card, the five tabs with live counts, the members table
with its filter bar and bulk toolbar, the permissions matrix, the organization cards and
dialog, the security cards, the audit log with its family pills and export, the four-tab
account lightbox, and the invite dialog — with these deliberate deviations:

- **The 2FA column is Provider.** There is no second factor.
- **Access health has four checks, not five**, and the two it drops (2FA coverage, an
  invitation-expiry policy) are dropped because they cannot be evaluated, not because they
  are inconvenient.
- **No "New role"**, no organization description/projects/default-role, no invite links or
  Resend, no API tokens, no per-account overrides.
- **The bulk bar names its refusals** instead of failing the whole batch.
- **The tab strip is `SubTab` in a `role="group"`**, not a `tablist`: `SubTab` is the repo's
  tab control and carries no `role="tab"`, and a tablist whose children are not tabs is an
  axe `aria-required-children` violation. The lightbox's own tabs *do* carry `role="tab"`,
  so that container is a real tablist.

### Bugs found on the way (the Users pass)

- **`resolveSecurityPolicy` aliased the defaults array.** `{ ...DEFAULT_SECURITY_POLICY }`
  is a shallow copy, so the `allowedEmailDomains` array was the same reference the constant
  holds — a caller pushing a domain mutated the default for every later call. Caught by the
  module's own test, which asserts the defaults are not shared between calls.
- **`CollectionRepository.update` took a `Partial`.** Clearing a stored key needs an
  explicit `undefined`, which `Partial` cannot express under `exactOptionalPropertyTypes` —
  so the signature is now `Patch<T>`, and the login handler's "clear the lock-out" patch
  works for the documented reason rather than by accident.
- **A test assumption about time.** The invitation fixtures used fixed June dates while the
  suite ran in October, so "an invitation that has not expired" was already expired. They
  are relative to the clock now, which is the rule the Calendar panel's tests already state.


## Worked example: the Socials panel

The Socials panel was built to `docs/redesign/lofi_ai_studio_socials_redesign.html` — a mock that draws
**eight** networks and one generic "OAuth token" field. Both are wrong for a loopback-only build: only
platforms that can sign in without a public redirect are reachable, and each platform wants a different
shape of secret. `docs/context/socials.md` holds the domain detail; this is the pattern applied, and
what the four phases taught.

```
panels/socials/
  SocialsPanel.tsx             # thin root: header, figures, FOUR tabs, the two overlays
  types.ts                     # SocialsTab · AccountRow · PostRow · InboundRow · SocialDirectory
  socialsCatalog.ts            # pure: platform colours, status/post meta, the two absence notes
  socialsHelpers.ts            # pure: rows, filters, KPIs and their coverage captions
  socialsPanelHelpers.ts       # pure: the tab contract, queue rows/order, publish refusals
  socialComposerHelpers.ts     # pure: draft ↔ payload, save vs publish, per-platform limits
  socialFeedHelpers.ts         # pure: age, order, unread, search, the reply draft
  socialAnalyticsHelpers.ts    # pure: KPIs, the growth path, the heatmap grid, the CSV
  socialAccountEditorHelpers.ts# pure: the connect form's fields and the secret rule
  hooks/
    useSocialDirectory.ts      # the four reads, merged once
    useSocialActions.ts        # accounts: test / connect / update / toggle / remove
    useSocialComposer.ts       # posts: save / publish / delete — the one write path
    useSocialFeed.ts           # the feed's two writes: sync, mark read
    useSocialsTab.ts           # the tab as URL state (?tab=accounts|queue|feed|analytics)
    useSocialsHotkeys.ts       # / search · n new · Esc
  parts/
    SocialsHeader · SocialsKpiRow · SocialsTabs · SocialsFilterBar
    accounts/ · queue/ · feed/ · analytics/ · lightbox/ · shared/
```

### What the four tabs cost

**Accounts** and **Queue** are the same shape as every other panel: a derived row list, a lightbox, a
composer. The two later tabs are where the pattern needed new rules:

- **The feed is a pull, and says so.** `useSocialFeed` owns a sync and a read flag; a *`… · 2`* count in the
  tab strip is the unread figure and the header carries the summary's `awaitingReply`. An empty feed is
  `Nothing has arrived yet` with a **Sync now**, which is a different sentence from "no items match".
- **Analytics is a lens, not a destination.** Its window (30/90/180 days) lives in the store, not the URL,
  and `useSocialAnalytics(window, enabled)` only reads while the tab is open. Every figure is a count of
  something recorded, and the payload ships `limits` — impressions, clicks, conversions, sentiment and an
  engagement *rate* do not exist in either API — which the tab prints verbatim.
- **A reply is one write path.** It seeds the composer (`@handle`, the account, and the item's id) rather
  than adding a second create endpoint; publishing stamps `repliedAt` on the item, which is what makes
  the "awaiting a reply" figure fall. On Bluesky the stored thread refs make it a real reply.

### Bugs found on the way (the Socials passes)

- **An unlabelled `<select>`.** The platform picker was a raw element inside a `Field`; `Field` owns the
  `<label htmlFor>` and only the shared `Select` picks the id up through context, so it rendered with no
  accessible name. `eslint-plugin-jsx-a11y` does not flag it; axe's `select-name` does.
- **`empty-table-header`.** The analytics heatmap printed an hour label every sixth column and left the
  other `<th>`s blank. Every header has an `sr-only` name now.
- **`heading-order`.** The three analytics cards used `<h3>` directly under the page's `<h1>`. They are
  `<h2>`.
- **Retrying a `partial` duplicated the post.** `publishPost` looped over *every* target and overwrote
  `results`, so pressing **Retry** on a fan-out that reached one network re-sent to that network too. It
  now carries the `published` outcomes forward and attempts only the rest — the audience-visible failure
  this panel could produce, found in review rather than by a test, and pinned by one now.
- **`pruneSocialHistory` had no caller.** The retention module was written and tested, and nothing ever
  ran it. `startSocialRetention()` schedules it at boot and daily with the other sweeps.
- **`awaitingReply` could only grow.** Nothing wrote `repliedAt`, so the figure counted every item ever.
  The reply link is what makes it real; the field is now written by publishing and read by the feed.
- **A blocker that overstated.** Three of the six unimplemented platforms were described as unreachable
  when they are merely *gated* (YouTube, TikTok) or *reachable and unbuilt* (X, whose PIN-based OAuth
  1.0a flow exists precisely for apps that cannot embed a browser). The `blocker` strings now name the
  category, and a shared test pins it — a tile that calls a gated platform impossible is the same
  failure as an invented metric.
