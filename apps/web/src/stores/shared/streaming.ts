import type { SliceCreator, SliceImplementation } from './starredItems';

/** Single-stream generation state (chat with one active response). */
export interface StreamingSlice {
  isGenerating: boolean;
  streamingContent: string;
  setIsGenerating: (generating: boolean) => void;
  setStreamingContent: (content: string) => void;
  appendStreamingContent: (token: string) => void;
  clearStreamingContent: () => void;
}

export function createStreamingSlice<TStore extends object>(): SliceCreator<TStore, StreamingSlice> {
  const implementation: SliceImplementation<StreamingSlice> = (set) => ({
    isGenerating: false,
    setIsGenerating: (isGenerating) => set({ isGenerating }),
    streamingContent: '',
    setStreamingContent: (streamingContent) => set({ streamingContent }),
    appendStreamingContent: (token) =>
      set((state) => ({ streamingContent: state.streamingContent + token })),
    clearStreamingContent: () => set({ streamingContent: '' }),
  });

  return implementation as unknown as SliceCreator<TStore, StreamingSlice>;
}

/** Multi-stream generation state keyed by agent id (group chat). */
export interface MultiStreamingSlice {
  streamingContents: Record<string, string>;
  setStreamingContentFor: (agentId: string, content: string) => void;
  appendStreamingContentFor: (agentId: string, token: string) => void;
  clearStreamingContents: () => void;
}

export function createMultiStreamingSlice<TStore extends object>(): SliceCreator<TStore, MultiStreamingSlice> {
  const implementation: SliceImplementation<MultiStreamingSlice> = (set) => ({
    streamingContents: {},
    setStreamingContentFor: (agentId, content) =>
      set((state) => ({ streamingContents: { ...state.streamingContents, [agentId]: content } })),
    appendStreamingContentFor: (agentId, token) =>
      set((state) => ({
        streamingContents: {
          ...state.streamingContents,
          [agentId]: (state.streamingContents[agentId] || '') + token,
        },
      })),
    clearStreamingContents: () => set({ streamingContents: {} }),
  });

  return implementation as unknown as SliceCreator<TStore, MultiStreamingSlice>;
}
