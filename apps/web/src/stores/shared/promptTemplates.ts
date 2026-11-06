import { newId } from '@lofiaistudio/shared';
import type { SliceCreator, SliceImplementation } from './starredItems';
import { readJsonStorage, writeJsonStorage } from '@/lib/storage';

/** Base shape every persisted prompt template shares. */
export interface PromptTemplateBase {
  id: string;
  name: string;
  createdAt: string;
}

export interface PromptTemplatesSlice<TTemplate extends PromptTemplateBase> {
  promptTemplates: TTemplate[];
  /** Adds a template; assigns `id` and `createdAt` automatically. */
  addTemplate: (template: Omit<TTemplate, 'id' | 'createdAt'>) => TTemplate;
  deletePromptTemplate: (id: string) => void;
}

export function createPromptTemplatesSlice<TStore extends object, TTemplate extends PromptTemplateBase>(options: {
  storageKey: string;
  /** Newest entries first (default false = append). */ prepend?: boolean;
}): SliceCreator<TStore, PromptTemplatesSlice<TTemplate>> {
  const implementation: SliceImplementation<PromptTemplatesSlice<TTemplate>> = (set, get) => ({
    promptTemplates: readJsonStorage<TTemplate[]>(options.storageKey, []),

    addTemplate: (template) => {
      const created = { ...template, id: newId(), createdAt: new Date().toISOString() } as TTemplate;
      set((state) => ({
        promptTemplates: options.prepend ? [created, ...state.promptTemplates] : [...state.promptTemplates, created],
      }));
      writeJsonStorage(options.storageKey, get().promptTemplates);
      return created;
    },

    deletePromptTemplate: (id) => {
      set((state) => ({
        promptTemplates: state.promptTemplates.filter((t) => t.id !== id),
      }));
      writeJsonStorage(options.storageKey, get().promptTemplates);
    },
  });

  return implementation as unknown as SliceCreator<TStore, PromptTemplatesSlice<TTemplate>>;
}
