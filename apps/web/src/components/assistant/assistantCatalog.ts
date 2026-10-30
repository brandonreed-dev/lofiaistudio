import type { AssistantDockMode, AssistantTab } from './types';

/**
 * The dock's display tables.
 *
 * One registry, three readers (the header's tabs, the ⋯ menu's modes and the store's validation), so
 * a tab cannot exist in one and be missing from another — the `nodeCatalog` / `RUNTIME_SERVICES`
 * rule.
 */

/** The tab strip, in order. */
export const ASSISTANT_TABS: { id: AssistantTab; label: string }[] = [
  { id: 'chat', label: 'Assistant' },
  { id: 'recent', label: 'Recent' },
  { id: 'channels', label: 'Channels' },
];

/**
 * The dock modes, with the wording the menu uses.
 *
 * The labels are the mockup's; the hints say what each one actually does to the layout.
 */
export const ASSISTANT_DOCK_MODES: { id: AssistantDockMode; label: string; hint: string }[] = [
  { id: 'dock', label: 'Dock to the side', hint: 'A fixed column on the right' },
  { id: 'float', label: 'Float over the page', hint: 'Hovers, so the page keeps its width' },
  { id: 'full', label: 'Expand', hint: 'Takes the whole right side' },
];

/**
 * The tag an assistant conversation carries on its `ChatSession`.
 *
 * The conversation is a real session (decision D1 in the sprint plan), so it appears in Chat History
 * and search; the tag is what lets a row say *where* the conversation came from instead of leaving
 * the user to guess why an "Assistant" thread is in their history.
 */
export const ASSISTANT_SESSION_TAG = 'assistant';

/** The name a new assistant session is created with. */
export const ASSISTANT_SESSION_NAME = 'Assistant';
