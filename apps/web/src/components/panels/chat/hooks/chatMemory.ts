import type { ChatMemoryConfig, ChatMessage } from '@lofiaistudio/shared';

/**
 * The prior messages a request should carry, given the memory mode.
 *
 * The current user turn is **always** appended by the caller. A "first message only" mode that
 * also dropped the new prompt would make the model answer the previous question, which is the
 * failure this helper exists to prevent.
 */
export function priorMessagesForMemory(prior: ChatMessage[], memory: ChatMemoryConfig): ChatMessage[] {
  if (!memory.enabled) return prior;

  switch (memory.mode) {
    case 'window': {
      const keep = Math.max(0, memory.windowSize - 1);
      return keep === 0 ? [] : prior.slice(-keep);
    }
    case 'first':
      return prior.slice(0, 1);
    case 'last':
      return prior.slice(-1);
    case 'first-last':
      if (prior.length <= 2) return prior;
      return [prior[0]!, prior[prior.length - 1]!];
    case 'summary':
    case 'hybrid':
    case 'none':
    default:
      return prior;
  }
}
