/**
 * Pure data for the chat panel's empty state: the starter ideas shown before a
 * conversation has any messages. The name suggested when saving a composer
 * prompt lives in the shared prompt-menu helpers, because every panel uses it.
 */

export interface SuggestedPrompt {
  title: string;
  /** The one-line hint under the title. */
  detail: string;
  /** What clicking the card puts in the composer. */
  prompt: string;
}

/**
 * Starter ideas for a new chat. These are examples, not data: nothing here
 * claims a prompt was saved or seen before.
 */
export const SUGGESTED_PROMPTS: readonly SuggestedPrompt[] = [
  {
    title: 'Summarize a document',
    detail: 'Pull out the key points and decisions',
    prompt: 'Summarize the following document. List the key points, decisions and open questions:\n\n',
  },
  {
    title: 'Plan a project',
    detail: 'Break a goal into ordered steps',
    prompt: 'Help me plan a project. Break the goal into ordered steps with risks and a first action:\n\n',
  },
  {
    title: 'Explain some code',
    detail: 'Walk through what it does and spot bugs',
    prompt: 'Explain what this code does, step by step, and point out any bugs or risks:\n\n',
  },
  {
    title: 'Draft an email',
    detail: 'Turn rough notes into a clear message',
    prompt: 'Draft a clear, friendly email from these notes:\n\n',
  },
];
