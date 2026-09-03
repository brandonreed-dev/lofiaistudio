import { describe, it, expect, beforeEach } from 'vitest';
import { create } from 'zustand';
import {
  createSavedConfigsSlice,
  createPromptTemplatesSlice,
  createCappedHistorySlice,
  reviveDateFields,
  type SavedConfigsSlice,
  type PromptTemplatesSlice,
  type CappedHistorySlice,
} from './index';
import { installMemoryStorage } from './testStorage';

installMemoryStorage();

interface TestConfig {
  id: string;
  name: string;
  createdAt: string;
  prompt: string;
}

interface TestTemplate {
  id: string;
  name: string;
  createdAt: string;
  text: string;
}

interface TestHistoryItem {
  id: string;
  timestamp: Date;
}

interface ConfigStore extends SavedConfigsSlice<TestConfig> {}
interface TemplateStore extends PromptTemplatesSlice<TestTemplate> {}
interface HistoryStore extends CappedHistorySlice<TestHistoryItem> {}

const useConfigStore = create<ConfigStore>()((...a) => ({
  ...createSavedConfigsSlice<ConfigStore, TestConfig>({ storageKey: 'test-configs' })(...a),
}));

const useTemplateStore = create<TemplateStore>()((...a) => ({
  ...createPromptTemplatesSlice<TemplateStore, TestTemplate>({ storageKey: 'test-templates', prepend: true })(...a),
}));

const useHistoryStore = create<HistoryStore>()((...a) => ({
  ...createCappedHistorySlice<HistoryStore, TestHistoryItem>({
    storageKey: 'test-history',
    limit: 3,
    revive: (raw) => reviveDateFields(raw, ['timestamp']),
  })(...a),
}));

describe('createSavedConfigsSlice', () => {
  beforeEach(() => {
    localStorage.clear();
    useConfigStore.setState({ savedConfigs: [] });
    useTemplateStore.setState({ promptTemplates: [] });
    useHistoryStore.setState({ history: [] });
  });

  it('assigns id and createdAt on save', () => {
    useConfigStore.getState().addSavedConfig({ name: 'A', prompt: 'p' });
    const cfg = useConfigStore.getState().savedConfigs[0];
    expect(cfg.name).toBe('A');
    expect(cfg.id).toBeTruthy();
    expect(cfg.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('appends by default and deletes by id', () => {
    useConfigStore.getState().addSavedConfig({ name: 'first', prompt: '' });
    useConfigStore.getState().addSavedConfig({ name: 'second', prompt: '' });
    expect(useConfigStore.getState().savedConfigs.map((c) => c.name)).toEqual(['first', 'second']);
    const id = useConfigStore.getState().savedConfigs[0].id;
    useConfigStore.getState().deleteConfig(id);
    expect(useConfigStore.getState().savedConfigs.map((c) => c.name)).toEqual(['second']);
  });

  it('persists configs and reloads them', () => {
    useConfigStore.getState().addSavedConfig({ name: 'kept', prompt: 'x' });
    const store = create<ConfigStore>()((...a) => ({
      ...createSavedConfigsSlice<ConfigStore, TestConfig>({ storageKey: 'test-configs' })(...a),
    }));
    expect(store.getState().savedConfigs).toHaveLength(1);
    expect(store.getState().savedConfigs[0].name).toBe('kept');
  });
});

describe('createPromptTemplatesSlice', () => {
  beforeEach(() => {
    localStorage.clear();
    useConfigStore.setState({ savedConfigs: [] });
    useTemplateStore.setState({ promptTemplates: [] });
    useHistoryStore.setState({ history: [] });
  });

  it('prepends when configured and deletes by id', () => {
    useTemplateStore.getState().addTemplate({ name: 'one', text: 'a' });
    useTemplateStore.getState().addTemplate({ name: 'two', text: 'b' });
    expect(useTemplateStore.getState().promptTemplates.map((t) => t.name)).toEqual(['two', 'one']);
    useTemplateStore.getState().deletePromptTemplate(useTemplateStore.getState().promptTemplates[0].id);
    expect(useTemplateStore.getState().promptTemplates.map((t) => t.name)).toEqual(['one']);
  });
});

describe('createCappedHistorySlice', () => {
  beforeEach(() => {
    localStorage.clear();
    useConfigStore.setState({ savedConfigs: [] });
    useTemplateStore.setState({ promptTemplates: [] });
    useHistoryStore.setState({ history: [] });
  });

  it('prepends new items and caps the list', () => {
    for (const id of ['a', 'b', 'c', 'd']) {
      useHistoryStore.getState().addToHistory({ id, timestamp: new Date() });
    }
    expect(useHistoryStore.getState().history.map((h) => h.id)).toEqual(['d', 'c', 'b']);
  });

  it('persists and revives Date fields on load', () => {
    useHistoryStore.getState().addToHistory({ id: 'a', timestamp: new Date('2025-01-01T00:00:00Z') });
    const store = create<HistoryStore>()((...a) => ({
      ...createCappedHistorySlice<HistoryStore, TestHistoryItem>({
        storageKey: 'test-history',
        limit: 3,
        revive: (raw) => reviveDateFields(raw, ['timestamp']),
      })(...a),
    }));
    const loaded = store.getState().history[0];
    expect(loaded.timestamp instanceof Date).toBe(true);
    expect(loaded.timestamp.toISOString()).toBe('2025-01-01T00:00:00.000Z');
  });

  it('removes single items and clears all', () => {
    useHistoryStore.getState().addToHistory({ id: 'a', timestamp: new Date() });
    useHistoryStore.getState().addToHistory({ id: 'b', timestamp: new Date() });
    useHistoryStore.getState().removeFromHistory('a');
    expect(useHistoryStore.getState().history.map((h) => h.id)).toEqual(['b']);
    useHistoryStore.getState().clearHistory();
    expect(useHistoryStore.getState().history).toEqual([]);
    expect(JSON.parse(localStorage.getItem('test-history')!)).toEqual([]);
  });
});
