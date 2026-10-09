import { create } from 'zustand';
import {
  STORAGE_KEYS,
  createStarredSlice,
  createTaggingSlice,
  type StarredSlice,
  type TaggingSlice,
} from './shared';

/**
 * Star/tag preferences for the entity-list panels (Agents, Skills).
 *
 * These are client-only view preferences, so each entity kind gets its own small
 * store built from the shared slices rather than a pair of fields on the
 * orchestration store — the slice factories expose fixed field names
 * (`starredIds`/`tags`), which would collide if two kinds shared one store.
 *
 * The storage keys are the same ones the retired `useStarredIds` / `useItemTags`
 * hooks used, so existing user data carries over untouched.
 */
export interface ListPrefsState extends StarredSlice, TaggingSlice {}

function createListPrefsStore(keys: { starredIds: string; tags: string }) {
  return create<ListPrefsState>((set, get, api) => ({
    ...createStarredSlice<ListPrefsState>({ storageKey: keys.starredIds })(set, get, api),
    ...createTaggingSlice<ListPrefsState>({ storageKey: keys.tags })(set, get, api),
  }));
}

/** Star/tag preferences for the Agents panel. */
export const useAgentListPrefs = createListPrefsStore(STORAGE_KEYS.agents);

/** Star/tag preferences for the Skills panel. */
export const useSkillListPrefs = createListPrefsStore(STORAGE_KEYS.skills);
