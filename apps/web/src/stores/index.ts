// Re-export all stores from their individual files
// This maintains backward compatibility for existing imports

export { useAppStore } from './appStore';
export type { View } from '@/routes/viewTypes';
export { VIEW_LABELS } from '@/routes/viewTypes';

export { useRuntimeStore } from './runtimeStore';

export { useModelStore, initDownloadEvents } from './modelStore';

export { useChatStore } from './chatStore';

export { useGroupChatStore } from './groupChatStore';

export { useSettingsStore } from './settingsStore';

export { useModel3DStore } from './model3dStore';
export { useInboxStore } from './inboxStore';
export { useCodeStore, getOpenBufferPaths } from './codeStore';
export type { CodeStore, CodeFileNode, NeovimBuffer, NeovimMode } from './codeStore';

// Orchestration store remains in its own file due to its complexity
export { useOrchestrationStore } from './orchestrationStore';

/**
 * @deprecated Renamed to `useCodeStore` (file: `codeStore.ts`).
 * Kept only for backward compatibility; remove once no external imports remain.
 */
export { useCodeStore as useNeovimStore } from './codeStore';
