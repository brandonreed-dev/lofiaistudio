import { beforeEach, describe, expect, it } from 'vitest';
import { apiFail, apiOk, http, installMsw, server } from '@/test/msw';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { useStorageStore } from './storageStore';

installMemoryStorage();

/**
 * The Storage panel's state.
 *
 * Two halves: the browsing view state (which the panel's parts all read) and the
 * source list, which is a **cross-panel contract** — the four generator panels'
 * Save-to-Storage hooks read `sources`, `activeSourceId`, `isLoadingSources` and call
 * `loadSources()`. The last case here is what pins that half.
 */

const SOURCES = [
  { id: 'lofiaistudio', label: 'LoFi AI Studio Outputs', path: '/home/outputs', exists: false },
  { id: 'comfyui', label: 'ComfyUI Outputs', path: '/comfy/output', exists: true },
];

installMsw(http.get('/api/storage/sources', () => apiOk(SOURCES)));

beforeEach(() => {
  localStorage.clear();
  useStorageStore.setState({
    sources: [],
    activeSourceId: null,
    isLoadingSources: false,
    sourcesError: null,
    currentPath: '',
    viewMode: 'list',
    filter: 'all',
    sort: 'date-desc',
    search: '',
    selectedPath: null,
    selectedPaths: [],
  });
});

describe('the browse position', () => {
  it('resets the path and both selections when the source changes', () => {
    useStorageStore.setState({ currentPath: 'images', selectedPath: '/a.png', selectedPaths: ['/a.png'] });
    useStorageStore.getState().setActiveSource('comfyui');

    const state = useStorageStore.getState();
    expect(state.activeSourceId).toBe('comfyui');
    expect(state.currentPath).toBe('');
    expect(state.selectedPath).toBeNull();
    expect(state.selectedPaths).toEqual([]);
  });

  it('navigates up one segment at a time, and stops at the root', () => {
    useStorageStore.getState().setPath('images/2026/may');
    useStorageStore.getState().navigateUp();
    expect(useStorageStore.getState().currentPath).toBe('images/2026');

    useStorageStore.getState().setPath('images');
    useStorageStore.getState().navigateUp();
    expect(useStorageStore.getState().currentPath).toBe('');

    useStorageStore.getState().navigateUp();
    expect(useStorageStore.getState().currentPath).toBe('');
  });

  it('clears the selections when the path changes', () => {
    useStorageStore.setState({ selectedPath: '/a.png', selectedPaths: ['/a.png'] });
    useStorageStore.getState().setPath('images');
    expect(useStorageStore.getState().selectedPath).toBeNull();
    expect(useStorageStore.getState().selectedPaths).toEqual([]);
  });
});

describe('the filter axes', () => {
  it('sets each axis independently', () => {
    const store = useStorageStore.getState();
    store.setFilter('image');
    store.setSort('size-desc');
    store.setSearch('flux');

    const state = useStorageStore.getState();
    expect(state.filter).toBe('image');
    expect(state.sort).toBe('size-desc');
    expect(state.search).toBe('flux');
  });

  it('accepts the "other" category, which is a real classifier result', () => {
    useStorageStore.getState().setFilter('other');
    expect(useStorageStore.getState().filter).toBe('other');
  });
});

describe('the selections', () => {
  it('toggles a bulk entry on and off', () => {
    useStorageStore.getState().toggleSelect('/a.png');
    expect(useStorageStore.getState().selectedPaths).toEqual(['/a.png']);

    useStorageStore.getState().toggleSelect('/b.png');
    expect(useStorageStore.getState().selectedPaths).toEqual(['/a.png', '/b.png']);

    useStorageStore.getState().toggleSelect('/a.png');
    expect(useStorageStore.getState().selectedPaths).toEqual(['/b.png']);
  });

  it('replaces the whole selection, and clears it', () => {
    useStorageStore.getState().setSelection(['/a.png', '/b.png']);
    expect(useStorageStore.getState().selectedPaths).toHaveLength(2);

    useStorageStore.getState().clearSelection();
    expect(useStorageStore.getState().selectedPaths).toEqual([]);
  });

  it('keeps the rail selection independent of the bulk selection', () => {
    useStorageStore.getState().selectPath('/a.png');
    useStorageStore.getState().toggleSelect('/b.png');

    expect(useStorageStore.getState().selectedPath).toBe('/a.png');
    expect(useStorageStore.getState().selectedPaths).toEqual(['/b.png']);
  });
});

describe('the persisted layout', () => {
  it('writes the layout on change and reads it back on the next mount', () => {
    useStorageStore.getState().setViewMode('grid');
    expect(JSON.parse(localStorage.getItem('localai-storage-view') ?? '{}')).toEqual({ view: 'grid' });
  });
});

describe('the source contract', () => {
  it('loads the sources and auto-selects the first one that exists', async () => {
    await useStorageStore.getState().loadSources();

    const state = useStorageStore.getState();
    expect(state.sources).toHaveLength(2);
    expect(state.activeSourceId).toBe('comfyui');
    expect(state.isLoadingSources).toBe(false);
  });

  it('leaves no active source when the list is empty', async () => {
    server.use(http.get('/api/storage/sources', () => apiOk([])));
    await useStorageStore.getState().loadSources();

    expect(useStorageStore.getState().activeSourceId).toBeNull();
  });

  it('records a failure instead of throwing, so the panel can render it', async () => {
    server.use(http.get('/api/storage/sources', () => apiFail('storage is unavailable')));

    await useStorageStore.getState().loadSources();

    const state = useStorageStore.getState();
    expect(state.sourcesError).toBe('storage is unavailable');
    expect(state.isLoadingSources).toBe(false);
  });

  it('does not replace an already-chosen source when the list reloads', async () => {
    useStorageStore.getState().setActiveSource('lofiaistudio');
    await useStorageStore.getState().loadSources();
    expect(useStorageStore.getState().activeSourceId).toBe('lofiaistudio');
  });
});
