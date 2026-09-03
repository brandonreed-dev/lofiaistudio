import { describe, it, expect } from 'vitest';
import { create } from 'zustand';
import {
  createStreamingSlice,
  createMultiStreamingSlice,
  addReactionToMessages,
  removeReactionFromMessages,
  type StreamingSlice,
  type MultiStreamingSlice,
} from './index';

interface ChatStore extends StreamingSlice {}
interface GroupStore extends MultiStreamingSlice {}

const useChatStore = create<ChatStore>()((...a) => ({
  ...createStreamingSlice<ChatStore>()(...a),
}));

const useGroupStore = create<GroupStore>()((...a) => ({
  ...createMultiStreamingSlice<GroupStore>()(...a),
}));

describe('createStreamingSlice', () => {
  it('tracks generation and streaming content', () => {
    useChatStore.getState().setIsGenerating(true);
    expect(useChatStore.getState().isGenerating).toBe(true);

    useChatStore.getState().appendStreamingContent('hel');
    useChatStore.getState().appendStreamingContent('lo');
    expect(useChatStore.getState().streamingContent).toBe('hello');

    useChatStore.getState().setStreamingContent('hello world');
    expect(useChatStore.getState().streamingContent).toBe('hello world');

    useChatStore.getState().clearStreamingContent();
    useChatStore.getState().setIsGenerating(false);
    expect(useChatStore.getState().streamingContent).toBe('');
    expect(useChatStore.getState().isGenerating).toBe(false);
  });
});

describe('createMultiStreamingSlice', () => {
  it('streams per agent independently', () => {
    useGroupStore.getState().appendStreamingContentFor('agent-1', 'a');
    useGroupStore.getState().appendStreamingContentFor('agent-2', 'b');
    useGroupStore.getState().appendStreamingContentFor('agent-1', 'a2');
    expect(useGroupStore.getState().streamingContents).toEqual({
      'agent-1': 'aa2',
      'agent-2': 'b',
    });

    useGroupStore.getState().setStreamingContentFor('agent-2', 'reset');
    expect(useGroupStore.getState().streamingContents['agent-2']).toBe('reset');

    useGroupStore.getState().clearStreamingContents();
    expect(useGroupStore.getState().streamingContents).toEqual({});
  });
});

describe('reaction helpers', () => {
  const messages = [
    { id: 'm1', content: 'one' as string, reactions: { '👍': ['self'] } },
    { id: 'm2', content: 'two' as string },
  ];

  it('adds a reaction without duplicating "self"', () => {
    const withReaction = addReactionToMessages(messages, 'm2', '🎉');
    expect(withReaction[1].reactions).toEqual({ '🎉': ['self'] });
    expect(addReactionToMessages(withReaction, 'm2', '🎉')[1].reactions).toEqual({ '🎉': ['self'] });
    // source array untouched (pure)
    expect(messages[1].reactions).toBeUndefined();
  });

  it('removes a reaction and drops empty emoji keys', () => {
    const withReaction = addReactionToMessages(messages, 'm2', '🎉');
    const afterRemove = removeReactionFromMessages(withReaction, 'm2', '🎉');
    expect(afterRemove[1].reactions).toEqual({});
    const cleaned = removeReactionFromMessages(withReaction, 'm1', '👍');
    expect(cleaned[0].reactions).toEqual({});
    expect(withReaction[0].reactions).toEqual({ '👍': ['self'] }); // pure: original untouched
  });

  it('ignores unknown message ids', () => {
    expect(addReactionToMessages(messages, 'nope', '🎉')).toEqual(messages);
  });
});
