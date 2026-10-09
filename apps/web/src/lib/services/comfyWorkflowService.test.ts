import { beforeEach, describe, expect, it, vi } from 'vitest';
import { comfyWorkflowService, type ComfyWorkflowInfo } from '@/lib/services/comfyWorkflowService';
import { api } from '@/lib/api';

vi.mock('@/lib/api', () => ({ api: vi.fn() }));
const mockApi = vi.mocked(api);

/**
 * One service now serves all three panels; the modality is the only difference, so every
 * case runs for each of them.
 */
const MODALITIES = ['image', 'video', '3d'] as const;

const workflow: ComfyWorkflowInfo = {
  id: 'w1',
  name: 'Flux basic',
  source: 'studio',
  format: 'api',
  nodeCount: 3,
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('comfyWorkflowService', () => {
  beforeEach(() => {
    mockApi.mockReset();
  });

  for (const modality of MODALITIES) {
    it(`lists workflows from /api/${modality}/workflows`, async () => {
      mockApi.mockResolvedValue([workflow]);

      await expect(comfyWorkflowService(modality).list()).resolves.toEqual([workflow]);
      expect(mockApi.mock.calls[0][0]).toBe(`/api/${modality}/workflows`);
    });

    it(`imports a workflow through /api/${modality}/workflows`, async () => {
      mockApi.mockResolvedValue(workflow);
      const parsed = { 1: { class_type: 'KSampler' } };

      await expect(comfyWorkflowService(modality).importWorkflow('My flow', parsed)).resolves.toBe(workflow);

      const [path, init] = mockApi.mock.calls[0];
      expect(path).toBe(`/api/${modality}/workflows`);
      expect(init?.method).toBe('POST');
      expect(JSON.parse(init?.body as string)).toEqual({ name: 'My flow', workflow: parsed });
    });

    it(`deletes through /api/${modality}/workflows/:id with the id encoded`, async () => {
      mockApi.mockResolvedValue(undefined);

      await comfyWorkflowService(modality).remove('w 1/2');

      expect(mockApi.mock.calls[0][0]).toBe(`/api/${modality}/workflows/w%201%2F2`);
      expect(mockApi.mock.calls[0][1]?.method).toBe('DELETE');
    });
  }
});
