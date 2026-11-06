import { newId } from '@lofiaistudio/shared';
import type { SliceCreator, SliceImplementation } from './starredItems';
import { readJsonStorage, writeJsonStorage } from '@/lib/storage';

/** Base shape every persisted user config shares. Timestamps persist as ISO strings. */
export interface SavedConfigBase {
  id: string;
  name: string;
  createdAt: string;
}

export interface SavedConfigsSlice<TConfig extends SavedConfigBase> {
  savedConfigs: TConfig[];
  /** Adds a fully-populated config; assigns `id` and `createdAt` automatically. */
  addSavedConfig: (config: Omit<TConfig, 'id' | 'createdAt'>) => TConfig;
  deleteConfig: (id: string) => void;
}

export function createSavedConfigsSlice<TStore extends object, TConfig extends SavedConfigBase>(options: {
  storageKey: string;
  /** Newest entries first (default false = append). */ prepend?: boolean;
}): SliceCreator<TStore, SavedConfigsSlice<TConfig>> {
  const implementation: SliceImplementation<SavedConfigsSlice<TConfig>> = (set, get) => ({
    savedConfigs: readJsonStorage<TConfig[]>(options.storageKey, []),

    addSavedConfig: (config) => {
      const created = { ...config, id: newId(), createdAt: new Date().toISOString() } as TConfig;
      set((state) => ({
        savedConfigs: options.prepend ? [created, ...state.savedConfigs] : [...state.savedConfigs, created],
      }));
      writeJsonStorage(options.storageKey, get().savedConfigs);
      return created;
    },

    deleteConfig: (id) => {
      set((state) => ({
        savedConfigs: state.savedConfigs.filter((c) => c.id !== id),
      }));
      writeJsonStorage(options.storageKey, get().savedConfigs);
    },
  });

  return implementation as unknown as SliceCreator<TStore, SavedConfigsSlice<TConfig>>;
}
