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
     callbacks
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

`InboxPanel.tsx` is a ~240-line orchestrator over four parts —
`parts/AccountRail.tsx` (accounts, live badge, edit/repair/delete),
`parts/MessageList.tsx` (search + rows, which owns the "load messages for this
account/folder" effect), `parts/MessageDetail.tsx` (the reading pane and its
actions) and `parts/ScheduledEmails.tsx` (queued mail) — plus
`hooks/useInboxHotkeys.ts` for the keydown table. The only state left at the root
is what is genuinely cross-component: the selected message, the two modals, and
the folder/account selection the parts read from the store.

## Hotkey/Escape ownership

Each component handles Escape for the overlays *it* renders (e.g. the TTS
template menu). The panel-root hotkey hook only handles overlays it knows about
(selected detail, shared dialogs). Order: topmost-first, checked per owner.
