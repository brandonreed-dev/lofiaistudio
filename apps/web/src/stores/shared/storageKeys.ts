/**
 * Central registry of every localStorage key used by store persistence.
 *
 * ⚠️ Existing key strings are load-bearing: users have data stored under them.
 * Never rename a key without writing a migration.
 */
export const STORAGE_KEYS = {
  audio: {
    history: 'localai-audio-history',
    starredIds: 'localai-audio-starredIds',
    tags: 'localai-audio-tags',
    savedConfigs: 'localai-audio-savedConfigs',
    promptTemplates: 'localai-audio-promptTemplates',
  },
  video: {
    history: 'localai-video-history',
    starredIds: 'localai-video-starredIds',
    tags: 'localai-video-tags',
    savedConfigs: 'localai-video-savedConfigs',
    promptTemplates: 'localai-video-promptTemplates',
  },
  image: {
    savedConfigs: 'localai-image-configs',
    promptTemplates: 'localai-prompt-templates',
    tags: 'localai-image-tags',
    starredIds: 'localai-image-starredIds',
  },
  model3d: {
    savedConfigs: 'localai-model3d-configs',
    promptTemplates: 'localai-model3d-templates',
    starredIds: 'localai-model3d-starredIds',
    tags: 'localai-model3d-tags',
  },
  agents: {
    /** Legacy keys from the retired `useStarredIds('agents')` / `useItemTags('agents')`. */
    starredIds: 'localai-agents-starredIds',
    tags: 'localai-agents-tags',
    /** The Agents panel's layout (grid or list). */
    view: 'localai-agents-view',
  },
  skills: {
    /** Legacy keys from the retired `useStarredIds('skills')` / `useItemTags('skills')`. */
    starredIds: 'localai-skills-starredIds',
    tags: 'localai-skills-tags',
    /** The Skills panel's layout (table or grid) and the tab it last showed. */
    view: 'localai-skills-view',
  },
  groupChat: {
    rooms: 'localai-groupchat-rooms',
  },
  code: {
    openPaths: 'localai-code-open-paths',
    /** The Code panel's view state: expanded folders, right panel, Problems, font size. */
    view: 'localai-code-view',
  },
  servers: {
    /** The Servers panel's view state: tab, filters, selected service. */
    view: 'localai-servers-view',
  },
  chat: {
    /** Selected provider per modality (e.g. `{ text: 'ollama' }`). */
    selectedProvider: 'localai-chat-provider',
    /** Selected model id per modality, scoped to the selected provider. */
    selectedModel: 'localai-chat-model',
    /** User-saved chat parameter templates. */
    templates: 'localai-chat-templates',
    /** Reusable prompt snippets that fill the chat composer. */
    promptTemplates: 'localai-chat-promptTemplates',
    /** Session ids the user pinned to the top of the chat sidebar. */
    pinnedSessions: 'localai-chat-pinnedSessions',
  },
  workflows: {
    /** The tab the Workflows panel last showed, and the workflow it was editing. */
    view: 'localai-workflows-view',
  },
  /**
   * The assistant dock (`docs/refactor/12-assistant-sprint.md`).
   *
   * The *conversation* is a real `ChatSession` (tagged `assistant`), so messages need no key here —
   * only which session the dock is showing. Action cards get their own key when the approval work
   * lands (Phase 3), because they are client-side by design; see `docs/context/assistant.md`.
   */
  assistant: {
    /** The dock's view state: open, dock mode, width, tab, agent. */
    view: 'localai-assistant-view',
    /** The conversation the dock is showing (a `ChatSession` id). */
    sessionId: 'localai-assistant-sessionId',
  },
  projects: {
    /** The gallery layout the Projects panel last showed (grid or list). */
    view: 'localai-projects-view',
  },
  /**
   * The **global** project scope — one value read by every panel's scope picker.
   *
   * It lives beside the panel keys rather than inside one of them because it is deliberately not a
   * per-panel filter: choosing a project in Dashboard and then opening Agents must show the same
   * project. `tasks.projectId` below is the retired per-panel key and is read exactly once, as the
   * migration source (see `projectScopeStore.ts`).
   */
  projectScope: 'localai-project-scope',
  models: {
    /** The Models panel's layout for the Installed tab (list or grid). */
    view: 'localai-models-view',
  },
  storage: {
    /** The Storage panel's layout (grid or list). Filters are deliberately not persisted. */
    view: 'localai-storage-view',
  },
  integrations: {
    /** The Integrations panel's layout (grid or list). */
    view: 'localai-integrations-view',
  },
  dashboard: {
    /** The Dashboard's range, chart metric and comparison toggle. */
    view: 'localai-dashboard-view',
  },
  tasks: {
    /** The Tasks board's layout (board or list). */
    view: 'localai-tasks-view',
    /**
     * @deprecated The board's own project filter, superseded by the global scope.
     *
     * Read **once** by `projectScopeStore` as the migration source so an existing board reopens on
     * the project it was filtered to, then never written again. Removing the key would silently
     * reset that for anybody who had a project selected.
     */
    projectId: 'localai-tasks-project',
  },
  jobs: {
    /** The tab the Jobs panel last showed. */
    view: 'localai-jobs-view',
  },
  settings: {
    /** The settings section the panel last showed. */
    view: 'localai-settings-view',
  },
  activity: {
    /** The Activity panel's range, density and live-tail toggle. */
    view: 'localai-activity-view',
  },
  calendar: {
    /** The last calendar view (day | week | month | agenda). */
    view: 'localai-calendar-view',
    /** The focused date (`YYYY-MM-DD`) the panel reopens on. */
    cursor: 'localai-calendar-cursor',
    /** Which calendars are ticked on in the rail. */
    visible: 'localai-calendar-visible',
    /** Inbox suggestions the user dismissed (client-side only). */
    dismissed: 'localai-calendar-dismissed',
  },
  auth: {
    /**
     * Addresses this browser has signed in as (email + name only, never a
     * password) so the account menu can offer "Switch user".
     */
    knownAccounts: 'localai-auth-known-accounts',
  },
} as const;
