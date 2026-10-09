import { api } from '@/lib/api';

/**
 * ComfyUI workflow library, shared by all three generation modalities.
 *
 * The Studio exposes the same three operations per modality — list, import, delete —
 * under `/api/<modality>/workflows`, and `imageService`, `videoService` and
 * `model3dService` each carried their own copy of all three plus their own
 * `ComfyWorkflowInfo` interface. The modality is the only difference.
 */

/** Modalities that have a ComfyUI workflow library. */
export type ComfyWorkflowModality = 'image' | 'video' | '3d';

/** A saved ComfyUI workflow usable for generation (server `ComfyWorkflowInfo`). */
export interface ComfyWorkflowInfo {
  id: string;
  name: string;
  source: 'studio' | 'comfyui';
  format: 'api' | 'ui' | 'unknown';
  nodeCount: number;
  updatedAt: string;
}

export interface ComfyWorkflowService {
  /** Lists the saved workflows (Studio-managed + ComfyUI-native). */
  list(): Promise<ComfyWorkflowInfo[]>;
  /** Imports a ComfyUI workflow (API or UI format JSON object) into the Studio library. */
  importWorkflow(name: string, workflow: unknown): Promise<ComfyWorkflowInfo>;
  /** Deletes a Studio-managed workflow (ComfyUI-native ones are read-only). */
  remove(id: string): Promise<void>;
}

/** The workflow library for one modality. */
export function comfyWorkflowService(modality: ComfyWorkflowModality): ComfyWorkflowService {
  const base = `/api/${modality}/workflows`;

  return {
    list: () => api<ComfyWorkflowInfo[]>(base),

    importWorkflow: (name, workflow) =>
      api<ComfyWorkflowInfo>(base, {
        method: 'POST',
        body: JSON.stringify({ name, workflow }),
      }),

    remove: async (id) => {
      await api(`${base}/${encodeURIComponent(id)}`, { method: 'DELETE' });
    },
  };
}
