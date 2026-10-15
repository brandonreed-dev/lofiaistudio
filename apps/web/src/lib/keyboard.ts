/**
 * Keyboard helpers shared by the panels' hotkey hooks.
 *
 * This used to live in `panels/inbox/inboxHelpers.ts`, which meant the Workflows
 * editor either imported an Inbox module or copied the predicate. It is a
 * one-line DOM check with nothing inbox-specific about it, so it lives here and
 * `inboxHelpers` re-exports it for its existing call sites.
 */

/** True when a keystroke belongs to a text field rather than the panel. */
export function isEditableTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  );
}
