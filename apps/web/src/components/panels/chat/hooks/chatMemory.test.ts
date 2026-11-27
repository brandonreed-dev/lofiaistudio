import { describe, expect, it } from 'vitest';
import type { ChatMemoryConfig, ChatMessage } from '@lofiaistudio/shared';
import { priorMessagesForMemory } from './chatMemory';

function message(id: string): ChatMessage {
  return { id, role: 'user', content: id, timestamp: new Date('2026-01-01T00:00:00.000Z') };
}

const memory = (overrides: Partial<ChatMemoryConfig>): ChatMemoryConfig => ({
  enabled: true,
  mode: 'window',
  windowSize: 3,
  summaryFrequency: 10,
  ...overrides,
});

describe('priorMessagesForMemory', () => {
  const prior = [message('one'), message('two'), message('three'), message('four')];

  it('keeps everything when memory is off', () => {
    expect(priorMessagesForMemory(prior, memory({ enabled: false }))).toHaveLength(4);
  });

  it('keeps the first, last or both explicit messages', () => {
    expect(priorMessagesForMemory(prior, memory({ mode: 'first' })).map((m) => m.id)).toEqual(['one']);
    expect(priorMessagesForMemory(prior, memory({ mode: 'last' })).map((m) => m.id)).toEqual(['four']);
    expect(priorMessagesForMemory(prior, memory({ mode: 'first-last' })).map((m) => m.id)).toEqual(['one', 'four']);
  });

  it('keeps the window, reserving one slot for the new prompt', () => {
    expect(priorMessagesForMemory(prior, memory({ mode: 'window', windowSize: 3 })).map((m) => m.id)).toEqual([
      'three',
      'four',
    ]);
    expect(priorMessagesForMemory(prior, memory({ mode: 'window', windowSize: 1 }))).toEqual([]);
  });

  it('does not collapse a short first-last conversation', () => {
    expect(priorMessagesForMemory([message('one')], memory({ mode: 'first-last' }))).toHaveLength(1);
    expect(priorMessagesForMemory([message('one'), message('two')], memory({ mode: 'first-last' }))).toHaveLength(2);
  });
});
