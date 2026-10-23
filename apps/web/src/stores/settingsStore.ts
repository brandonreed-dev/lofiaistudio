import { create } from 'zustand';
import { readJsonStorage, writeJsonStorage } from '@/lib/storage';
import type { SettingsCategoryId } from '@/components/panels/settings/types';
import { STORAGE_KEYS } from './shared';

/**
 * The Settings panel's view state.
 *
 * Only what genuinely crosses component boundaries lives here: the section the
 * sidebar sets and the content column renders. Everything else — the draft, the
 * open dialog, an endpoint's test result — is colocated with the component that
 * reads it, or in the draft hook.
 *
 * The section is persisted, so reopening the panel returns to where you were (the
 * same choice `jobsStore` and `modelsStore` make).
 *
 * The settings **record** is not here: it is server state and lives in the query
 * cache (`lib/queries/settings.ts`). This store used to hold it, along with three
 * hand-written fetchers and a `storagePaths` copy — a hand-rolled cache with one
 * copy per subscriber, which is exactly what react-query removes.
 */
interface PersistedView {
  category: SettingsCategoryId;
}

interface SettingsState {
  category: SettingsCategoryId;
  setCategory: (category: SettingsCategoryId) => void;
}

/** The sections, for validating a persisted value. */
const CATEGORIES: readonly SettingsCategoryId[] = ['appearance', 'runtimes', 'storage', 'cloud', 'about'];

/**
 * The persisted section, or the default.
 *
 * A value the union does not know falls back rather than being trusted: a section
 * nothing renders would leave the content column empty on load.
 */
function readPersistedCategory(): SettingsCategoryId {
  const stored = readJsonStorage<Partial<PersistedView>>(STORAGE_KEYS.settings.view, {});
  const category = stored.category;
  return typeof category === 'string' && CATEGORIES.includes(category as SettingsCategoryId)
    ? (category as SettingsCategoryId)
    : 'appearance';
}

export const useSettingsStore = create<SettingsState>((set) => ({
  category: readPersistedCategory(),

  setCategory: (category) => {
    set({ category });
    writeJsonStorage(STORAGE_KEYS.settings.view, { category } satisfies PersistedView);
  },
}));
