/**
 * Shared helpers for the small "Prompts" menu used by the generation panels.
 */

/**
 * A readable default name for a prompt saved from a composer: the first line,
 * stripped of markdown-ish leading punctuation and truncated to a menu-sized
 * length. Returns an empty string for an empty draft.
 */
export function suggestedPromptName(text: string): string {
  const firstLine =
    text
      .trim()
      .split('\n')[0]
      ?.replace(/^[#>*_\-\s]+/, '')
      .replace(/\s+/g, ' ')
      .trim() ?? '';
  if (!firstLine) return '';
  return firstLine.length > 48 ? `${firstLine.slice(0, 47).trimEnd()}…` : firstLine;
}
