/**
 * Panel-local types for the assistant dock (`docs/refactor/12-assistant-sprint.md`).
 *
 * The dock is shell-owned rather than routed, so it is not under `panels/` — but it follows the
 * same pattern: these are the names the catalog, the store and the parts share.
 */

/**
 * The dock's tabs.
 *
 * `channels` is a **reader** for the relays: the list, one transcript, a reply, and the drafts held for
 * a human. Connecting, editing and removing a channel stay in the Chat panel's Channels tab, and this
 * one says so — a second manager would be a second place to keep in sync.
 */
export type AssistantTab = 'chat' | 'recent' | 'channels';

/**
 * How the dock sits over the page.
 *
 * `dock` pushes nothing and reserves its width on the right; `float` hovers; `full` takes the whole
 * right side. All three are CSS — there is no separate component per mode.
 */
export type AssistantDockMode = 'dock' | 'float' | 'full';

/** Everything the dock restores between visits, plus whether it is open right now. */
export interface AssistantViewState {
  open: boolean;
  dockMode: AssistantDockMode;
  /** Panel width in px, clamped to `ASSISTANT_MIN_WIDTH … ASSISTANT_MAX_WIDTH`. */
  width: number;
  tab: AssistantTab;
  /** The agent the dock talks to; `null` means "the default agent". */
  agentId: string | null;
  /**
   * Whether the page's name and measured summary ride along with each prompt.
   *
   * It lives here because it is view state the strip renders — and because persisting it with the
   * rest means the disclosure and the behaviour can never be restored out of step.
   */
  usePageContext: boolean;
  /** Whether an assistant reply shows the skills/tools it used (the ⋯ menu's toggle). */
  showSkills: boolean;
}
