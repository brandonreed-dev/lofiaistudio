// Re-export all stores from their individual files
// This maintains backward compatibility for existing imports

export { useAppStore } from './appStore';
export type { View } from '@/routes/viewTypes';
export { VIEW_LABELS } from '@/routes/viewTypes';

export { useModelStore, repoFilesKey } from './modelStore';
export { useModelsStore } from './modelsStore';
export { useStorageStore } from './storageStore';
export type { FileFilter, StorageSort, StorageViewMode } from './storageStore';

export { useChatStore } from './chatStore';

export { useGroupChatStore } from './groupChatStore';

export { useSettingsStore } from './settingsStore';

export { useModel3DStore } from './model3dStore';
export { useInboxStore } from './inboxStore';
export { useTasksStore } from './tasksStore';
export { useProjectScopeStore, ALL_PROJECTS } from './projectScopeStore';
export { useCodeStore, getOpenBufferPaths } from './codeStore';
export type { CodeStore, CodeFileNode, CodeBuffer } from './codeStore';

// Orchestration store remains in its own file due to its complexity
export { useOrchestrationStore } from './orchestrationStore';

/**
 * @deprecated Renamed to `useCodeStore` (file: `codeStore.ts`).
 * Kept only for backward compatibility; remove once no external imports remain.
 */
