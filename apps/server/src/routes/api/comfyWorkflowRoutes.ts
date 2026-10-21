import type { Request, Response, Router } from 'express';
import { comfyWorkflowImportRequestSchema, type ActivityTone } from '@lofiaistudio/shared';
import { comfyWorkflowLibrary } from '../../services/comfyWorkflowLibrary.js';
import type { createApiRouteHelpers } from './context.js';

/**
 * The saved-ComfyUI-workflow library routes.
 *
 * Image, video and 3D each expose the same three endpoints over one shared
 * `workflows/comfyui/` directory — the panel picks a saved graph per modality — and the
 * handlers had been copied into all three routers. `purpose` and `tone` are the only
 * real differences between them.
 */
export interface ComfyWorkflowRouteOptions {
  /** Where an imported graph becomes usable, e.g. `video generation`. */
  purpose: string;
  /** Activity tone, so the three modalities stay visually distinct in the feed. */
  tone: ActivityTone;
}

type RouteHelpers = ReturnType<typeof createApiRouteHelpers>;

export function registerComfyWorkflowRoutes(
  router: Router,
  helpers: Pick<RouteHelpers, 'respond' | 'fail' | 'parseBody' | 'addActivity'>,
  options: ComfyWorkflowRouteOptions,
): void {
  const { respond, fail, parseBody, addActivity } = helpers;

  // List workflows from the Studio dir + ComfyUI's own saved workflows.
  router.get('/workflows', (_req: Request, res: Response) => {
    try {
      respond(res, comfyWorkflowLibrary.listWorkflows());
    } catch (error) {
      fail(res, error);
    }
  });

  // Import a workflow (API or UI format JSON) into the Studio-managed dir.
  router.post('/workflows', (req: Request, res: Response) => {
    try {
      const body = parseBody(res, comfyWorkflowImportRequestSchema, req.body);
      if (!body) return;
      const { name, workflow } = body;
      if (!workflow) {
        return fail(res, 'workflow (the ComfyUI workflow JSON) is required', 400);
      }
      const imported = comfyWorkflowLibrary.importWorkflow(name || 'imported_workflow', workflow);
      addActivity({
        type: 'workflow.imported',
        title: 'ComfyUI workflow imported',
        message: `${imported.name} (${imported.nodeCount} nodes) is available for ${options.purpose}.`,
        tone: options.tone,
        status: 'info',
        entityType: 'workflow',
        entityId: imported.id,
      });
      respond(res, imported, 201);
    } catch (error) {
      fail(res, error);
    }
  });

  // Delete a Studio-managed workflow (ComfyUI-native ones are read-only).
  router.delete('/workflows/:id', (req: Request, res: Response) => {
    try {
      const ok = comfyWorkflowLibrary.deleteWorkflow(decodeURIComponent(req.params.id!));
      if (!ok) return fail(res, 'Workflow not found', 404);
      respond(res, true);
    } catch (error) {
      fail(res, error);
    }
  });
}
