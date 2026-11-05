import { describe, expect, it, vi, beforeEach } from 'vitest';
import { convertComfyUI } from '@lofiaistudio/shared';
import { importOutcomeMessage, importWorkflowJson, isImportableWorkflowJson } from './workflowImport';
import { api } from '@/lib/api';

/**
 * The importer the Workflows panel and the Code panel's "Import to Workflows" action
 * both call.
 *
 * `isImportableWorkflowJson` is what decides whether that button exists at all, so its
 * boundaries are pinned here: a ComfyUI graph and a native workflow are importable, a
 * random JSON object is not — and the action is therefore never offered for something
 * that would end in "read-only JSON imports are discarded".
 */

vi.mock('@/lib/api', () => ({ api: vi.fn(async () => []) }));
vi.mock('@/lib/queries/collections', () => ({
  createEntity: vi.fn(async (_collection: string, payload: Record<string, unknown>) => ({ id: 'new', ...payload })),
  refreshCollections: vi.fn(),
}));

const mockApi = vi.mocked(api);

beforeEach(() => {
  vi.clearAllMocks();
  mockApi.mockResolvedValue([]);
});

const COMFY_GRAPH = {
  '1': { class_type: 'CheckpointLoaderSimple', inputs: {} },
  '2': { class_type: 'CLIPTextEncode', inputs: {} },
};

describe('isImportableWorkflowJson', () => {
  it('accepts a native workflow and a ComfyUI graph', () => {
    expect(isImportableWorkflowJson(JSON.stringify({ name: 'x', nodes: [], edges: [] }))).toBe(true);
    expect(isImportableWorkflowJson(JSON.stringify(COMFY_GRAPH))).toBe(true);
  });

  it('refuses plain JSON, which the importer would have to discard', () => {
    expect(isImportableWorkflowJson(JSON.stringify({ hello: 'world' }))).toBe(false);
    expect(isImportableWorkflowJson('not json')).toBe(false);
  });
});

describe('importWorkflowJson', () => {
  const PROJECT = 'project-lofiaistudio';

  it('imports a native workflow, dropping the server-owned fields', async () => {
    const outcome = await importWorkflowJson(
      JSON.stringify({
        id: 'existing',
        name: 'From a file',
        nodes: [],
        edges: [],
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      }),
      'from-a-file.json',
      PROJECT,
    );

    expect(outcome).toEqual({ kind: 'orchestration', name: 'From a file' });
    const { createEntity } = await import('@/lib/queries/collections');
    expect(vi.mocked(createEntity).mock.calls[0]?.[0]).toBe('workflows');
    expect(vi.mocked(createEntity).mock.calls[0]?.[1]).not.toHaveProperty('id');
    // Stamped with the scope it was imported into, so the Workflows panel can filter by it.
    expect(vi.mocked(createEntity).mock.calls[0]?.[1]).toMatchObject({ projectId: PROJECT });
  });

  it('converts a ComfyUI graph and materialises its node classes as skills', async () => {
    const outcome = await importWorkflowJson(JSON.stringify(COMFY_GRAPH), 'workflow-512.json', PROJECT);

    expect(outcome).toEqual({ kind: 'converted', name: 'workflow-512', format: 'comfyui' });

    const { createEntity } = await import('@/lib/queries/collections');
    const collections = vi.mocked(createEntity).mock.calls.map((call) => call[0]);
    expect(collections).toContain('skills');
    expect(collections).toContain('workflows');
    // The materialised node-class skills belong where the graph does, not to Internal.
    const materialised = vi.mocked(createEntity).mock.calls.find((call) => call[0] === 'skills');
    expect(materialised?.[1]).toMatchObject({ projectId: PROJECT });
    // The conversion is the shared one, so the imported graph matches what the panel
    // would produce from the same file.
    expect(convertComfyUI(COMFY_GRAPH, 'workflow-512').nodes.length).toBeGreaterThan(0);
  });

  it('reports what it could not do rather than throwing', async () => {
    await expect(importWorkflowJson('{oops', 'broken.json', PROJECT)).resolves.toEqual({
      kind: 'failed',
      reason: 'Could not parse broken.json',
    });

    await expect(importWorkflowJson(JSON.stringify({ hello: 'world' }), 'plain.json', PROJECT)).resolves.toMatchObject({
      kind: 'failed',
    });
  });
});

describe('importOutcomeMessage', () => {
  it('words each outcome once, for both callers', () => {
    expect(importOutcomeMessage({ kind: 'failed', reason: 'nope' })).toBe('nope');
    expect(importOutcomeMessage({ kind: 'orchestration', name: 'A' })).toBe('Imported workflow: A');
    expect(importOutcomeMessage({ kind: 'converted', name: 'B', format: 'comfyui' })).toBe(
      'Converted ComfyUI → editable workflow: B',
    );
  });
});
