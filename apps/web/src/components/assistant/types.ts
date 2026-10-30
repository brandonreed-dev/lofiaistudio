/**
 * Panel-local types for the assistant dock (`docs/refactor/12-assistant-sprint.md`).
 *
 * The dock is shell-owned rather than routed, so it is not under `panels/` — but it follows the
 * same pattern: these are the names the catalog, the store and the parts share.
 */

/**
 * The dock's tabs.
 *
 * `channels` is deliberately absent until its view exists: a tab that renders nothing is the
 * "control that cannot act" failure `docs/refactor/06-conventions.md` §8 forbids. It lands with the
 * Channels half of Phase 1.
 */
export type AssistantTab = 'chat' | 'recent';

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
}
