import { describe, expect, it } from 'vitest';
import type { ChatMessage, ChatSession } from '@lofiaistudio/shared';
import { collectTaggedMessages, filterTaggedMessages } from './chatTags';

function message(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: 'm1',
    role: 'assistant',
    content: 'hello',
    timestamp: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

function session(id: string, name: string): ChatSession {
  return { id, name, modelId: 'm', createdAt: '', updatedAt: '', messageCount: 0 } as ChatSession;
}

describe('chatTags', () => {
  it('flattens every tag with its session and dedupes a repeated tag on one message', () => {
    const rows = collectTaggedMessages(
      {
        s1: [message({ id: 'm1', tags: ['focus', 'focus', 'todo'] })],
        s2: [message({ id: 'm2', content: 'later', tags: ['focus'] })],
      },
      { s1: session('s1', 'First'), s2: session('s2', 'Second') },
    );

    expect(rows.map((row) => `${row.tag}:${row.message.id}`)).toEqual(['focus:m1', 'focus:m2', 'todo:m1']);
    expect(rows.find((row) => row.message.id === 'm2')?.sessionName).toBe('Second');
  });

  it('filters by the active tag and by text across tag, session and content', () => {
    const rows = collectTaggedMessages(
      {
        s1: [message({ id: 'm1', content: 'deploy notes', tags: ['focus', 'work'] })],
        s2: [message({ id: 'm2', content: 'grocery list', tags: ['home'] })],
      },
      { s1: session('s1', 'Release'), s2: session('s2', 'Personal') },
    );

    expect(filterTaggedMessages(rows, '', 'focus').map((row) => row.message.id)).toEqual(['m1']);
    // The session match returns both tagged rows for the message; the tab shows one per tag.
    expect(filterTaggedMessages(rows, 'release', null).map((row) => row.message.id)).toEqual(['m1', 'm1']);
    expect(filterTaggedMessages(rows, 'grocery', null).map((row) => row.message.id)).toEqual(['m2']);
    expect(filterTaggedMessages(rows, 'nope', null)).toEqual([]);
  });
});
