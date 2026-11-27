export interface ParsedChoices {
  choices: string[];
  /** The reply with the choices block removed, for the markdown renderer. */
  content: string;
}

const CHOICES_RE = /```choices[^\n]*\n([\s\S]*?)```/i;

/**
 * Parse the one structured block Chat uses for a multiple-choice question.
 *
 * The block is deliberately explicit (` ```choices `) rather than "a bulleted list", because a
 * normal list is not always a question. A model that does not emit the block keeps its reply
 * untouched; a model that does gets real buttons instead of text the user has to retype.
 */
export function extractChoices(content: string): ParsedChoices {
  const match = CHOICES_RE.exec(content);
  if (!match) return { choices: [], content };

  const choices = (match[1] ?? '')
    .split('\n')
    .map((line) => line.replace(/^\s*(?:[-*]|\d+[.)])\s*/, '').trim())
    .filter(Boolean)
    .slice(0, 5);

  return {
    choices,
    content: content.replace(match[0], '').trim(),
  };
}
