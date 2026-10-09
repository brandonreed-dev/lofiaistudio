# Stores

Zustand stores for the web app. This directory is the **single public entry
point** for app state: import stores from `@/stores` (barrel) or from
`@/stores/<domain>Store` for deep imports.

## Naming convention

| Concern | Convention | Example |
|---|---|---|
| Store file | `stores/<domain>Store.ts`, lowerCamelCase, `Store` suffix | `audioStore.ts` |
| Hook | `use<Domain>Store` | `useAudioStore` |
| State interface | `<Domain>State`, exported | `AudioState` |
| Slice factory | `stores/shared/<thing>.ts`, `create<Thing>Slice` | `createStarredSlice` |
| Network I/O | never inline `fetch` in stores — use `api()` via `lib/services/<domain>Service.ts` | `lib/services/chatService.ts` |
| localStorage keys | registered in `stores/shared/storageKeys.ts`, namespaced `localai-<domain>-<key>` | `localai-audio-history` |
| One store per file | the barrel `index.ts` re-exports everything public | — |

## Slice composition (DRY)

Repeated cross-store behavior (starring, tagging, saved configs, prompt
templates, capped history, gallery view state, streaming, reactions) is
implemented **once** in `stores/shared/` as zustand slice factories and
composed into the modality stores:

```ts
export const useImageStore = create<ImageState>()((set, get, api) => ({
  ...domainSpecificState,

  ...createGalleryDisplaySlice<ImageState, 'grid' | 'single'>({ defaultViewMode: 'grid' })(set, get, api),
  ...createStarredSlice<ImageState>({ storageKey: STORAGE_KEYS.image.starredIds })(set, get, api),
  ...createTaggingSlice<ImageState>({ storageKey: STORAGE_KEYS.image.tags })(set, get, api),
  ...
}));
```

Available slices (`stores/shared/`):

| Slice | Provides |
|---|---|
| `createStarredSlice` | `starredIds`, `toggleStar`, `isStarred` (optional persistence) |
| `createTaggingSlice` | `tags`, `addTag`, `removeTag`, `getTags` (normalize + optional persistence) |
| `createSavedConfigsSlice` | `savedConfigs`, `addSavedConfig`, `deleteConfig` (persisted; assigns `id`/`createdAt`) |
| `createPromptTemplatesSlice` | `promptTemplates`, `addTemplate`, `deletePromptTemplate` |
| `createCappedHistorySlice` | `history`, `addToHistory`, `clearHistory`, `removeFromHistory` (persisted, capped, `revive` hook for Dates) |
| `createSortFilterSlice` | `searchQuery`, `sortBy`, `showStarsOnly` + setters |
| `createGalleryDisplaySlice` | `viewMode`, `density` + setters |
| `createStreamingSlice` | single-stream generation state (`isGenerating`, `streamingContent`) |
| `createMultiStreamingSlice` | per-agent streaming state (group chat) |
| `addReactionToMessages` / `removeReactionFromMessages` | pure message-array reaction helpers |

Rules of thumb:

- **Persistence**: pass `storageKey` to make a slice persist; keys must be
  registered in `storageKeys.ts` (never rename a key without a migration —
  users have data under existing keys).
- **Timestamps**: persisted entities use ISO `string`s at rest; fields typed as
  `Date` are revived on load via `reviveDateFields` in the slice's `revive` hook.
- **Legacy APIs**: stores keep their historical action signatures (e.g.
  `saveConfig(name, ...)` positional wrappers) as thin delegates over the
  shared slices so panels don't churn. Prefer the slice API for new code.

## Store responsibilities (SRP)

- `appStore` — execution mode, cloud switch, theme. Navigation types live in
  `routes/viewTypes.ts` (the URL is the source of truth, see `routes/router.tsx`).
- `orchestrationStore` — UI-only orchestration state (drawer, command palette,
  agent chat, toasts) composed from `orchestrationUi.ts`. The server collections
  and their CRUD moved out to TanStack Query hooks in
  `lib/queries/collections.ts`. Activity file export lives in
  `lib/services/activityExport.ts`.
- `modelStore` — model catalog/downloads state; the WebSocket connection lives
  in `lib/services/downloadEvents.ts`.
- `chatStore` / `groupChatStore` — chat state; session persistence goes through
  `lib/services/chatService.ts` (no raw `fetch` in stores).
- `audioStore` / `imageStore` / `videoStore` / `model3dStore` — modality
  generators composed from the shared slices plus domain state.
- `listPrefsStore` — client-only star/tag preferences for the entity-list panels
  (`useAgentListPrefs`, `useSkillListPrefs`), each built from the shared
  `createStarredSlice`/`createTaggingSlice`. Two small stores rather than one
  because the slice factories expose fixed field names (`starredIds`, `tags`)
  that would collide if two entity kinds shared a store.
- `inboxStore`, `storageStore`, `codeStore`, `runtimeStore`, `settingsStore`,
  `groupChatStore` — single-domain stores using `api()` for I/O.

## Testing

- Factory unit tests: `stores/shared/*.test.ts` (use `installMemoryStorage()`
  from `testStorage.ts` before creating stores that read persisted state).
- Store behavior tests: `codeStore.test.ts`, `model3dStore.test.ts` follow the
  `setState`/`getState` + mocked `api` pattern.

Run `npm test` from the repo root (it fans out across workspaces via
`scripts/test-all.mjs`), or `npm run test` from `apps/web` for just the web suite.
