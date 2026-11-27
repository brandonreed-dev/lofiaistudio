import type { Model3DFormat } from '@lofiaistudio/shared';

export type Model3DPanelTab = 'generator' | 'history' | 'templates' | 'prompts' | 'tags';

/**
 * The output formats the panel offers, re-exported from the shared union so the
 * rail, the store's filename sniffing and the server's validator cannot drift.
 */
export type { Model3DFormat };
