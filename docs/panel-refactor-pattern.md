# Panel Refactor Pattern

The Audio, Text, Image, Video, Model3D and Inbox panels were refactored away from
a "god hook + prop drilling" structure. This is the repeatable recipe used
across the panel set.

## Worked example: the Inbox

`InboxPanel.tsx` was 557 lines that did everything — accounts, folders, the
message list, the reading pane, scheduled mail, the compose modal and the AI
buttons. It is now a ~240-line orchestrator and four focused parts:
`parts/AccountRail.tsx` (accounts, live badge, edit/repair/delete),
`parts/MessageList.tsx` (search + rows, which owns the "load messages for this
account/folder" effect), `parts/MessageDetail.tsx` (the reading pane and its
actions) and `parts/ScheduledEmails.tsx` (queued mail), plus
`hooks/useInboxHotkeys.ts` for the keydown table. The only state left at the root
is what is genuinely cross-component: the selected message, the two modals, and
the folder/account selection the parts read from the store.

## The problem

A 475-line `useAudioPanel()` hook returned ~100 values; the panel root
destructured ~60 of them and threaded them into tab components with 45-prop
interfaces full of `as any` casts. Most of that state already lived in the
domain zustand store, so the threading was pure overhead.

## The rules

1. **Domain state lives in the zustand store.** Parts subscribe directly with
   narrow selectors (`useStore((s) => s.mode)`), never via props from the panel
   root. Stores are the single public entry point for app state (see
   `apps/web/src/stores/README.md`).
2. **Ephemeral UI state is colocated.** If a value (dialog input, open flag,
   `copiedId`, `tagInput`) is used by exactly one component, it is `useState`
   *inside that component*, not in a shared hook.
3. **Only true cross-component state stays at the panel root.** In the audio
   panel that is: the active tab, and the two generator flags shared by the
   header button + hotkeys (`showParams`, `showSaveTemplate`). The panel root
   passes these down as ≤6 small, fully-typed props. If this count grows,
   consider a context or a UI store slice (see `orchestrationUi.ts`).
4. **Shared behavior becomes one focused hook** (`hooks/`), called once from
   the panel root if it has effects, or per-consumer if it is pure derivation:
   - `useAudioModels` — fetch + auto-select effects (root) and a pure
     `useAudioModelLists` derivation (leaf components)
   - `useAudioRecorder` — MediaRecorder lifecycle, local recording state
   - `useAudioGeneration` — actions via `lib/services/*Service` (no inline
     `fetch` in components or hooks); shared `isProcessing`/`errorMessage`
     live in the store so multiple flows can read/write them
   - `useAudioPlayback` — module-level singleton `<audio>` element instead of
     ref-drilling
   - `useAudioHotkeys` — keydown effect, parameterized by callbacks
5. **Pure logic is extracted and unit-tested** — e.g. `historyFilter.ts`
   (filter/sort) next to `historyFilter.test.ts`. Components only wire state
   into it.
6. **Dead code goes.** Copy-pasted state that nothing renders (lightbox pan/zoom
   in a non-image panel), props destructured but never used, setters with no UI.
7. **Typing follows the store, not the hook.** Import `AudioResult`,
   `AudioMode`, `AudioParams` etc. from the store / `@lofiaistudio/shared` so
   no `as any` seams are needed anywhere.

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

## Hotkey/Escape ownership

Each component handles Escape for the overlays *it* renders (e.g. the TTS
template menu). The panel-root hotkey hook only handles overlays it knows
about (selected detail, shared dialogs). Order: topmost-first, checked per
owner.
