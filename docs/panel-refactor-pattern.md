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

## Hotkey/Escape ownership

Each component handles Escape for the overlays *it* renders (e.g. the TTS
template menu). The panel-root hotkey hook only handles overlays it knows about
(selected detail, shared dialogs). Order: topmost-first, checked per owner.
