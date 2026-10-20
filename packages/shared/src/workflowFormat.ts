import type { Workflow as WorkflowType } from './types/workflows.js';

/**
 * Workflow JSON formats, and the naming rules that go with them.
 *
 * These used to live in the web app's `panels/workflows/workflowHelpers.ts`. They moved
 * here when a **second** caller appeared — the Code panel's "Import to Workflows"
 * action, which has to ask "is this JSON importable?" before it offers the button — so
 * that a `lib/services` module never has to import a panel. `workflowHelpers` still
 * re-exports them, so the Workflows editor's call sites are unchanged.
 */

export type ExternalFormat = 'comfyui' | 'n8n' | 'generic';

export const EXT_FORMAT_LABEL: Record<ExternalFormat, string> = {
  comfyui: 'ComfyUI',
  n8n: 'n8n',
  generic: 'JSON',
};

export const DEFAULT_WORKFLOW_CATEGORY = 'General';

/** Which external tool produced this JSON, as far as its shape can tell. */
export function detectFormat(data: unknown): ExternalFormat {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return 'generic';
  const obj = data as Record<string, unknown>;
  const keys = Object.keys(obj);
  if (keys.length > 0 && keys.every((k) => /^\d+$/.test(k))) {
    const sample = obj[keys[0] ?? ''];
    if (sample && typeof sample === 'object' && 'class_type' in (sample as object)) return 'comfyui';
  }
  if ('nodes' in obj && Array.isArray(obj.nodes) && 'connections' in obj) return 'n8n';
  return 'generic';
}

/** True when the JSON is already a LoFi AI Studio workflow. */
export function isOrchestrationWorkflow(data: unknown): data is Partial<WorkflowType> {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  const obj = data as Record<string, unknown>;
  return 'name' in obj && Array.isArray(obj.nodes) && Array.isArray(obj.edges);
}

export function workflowCategory(workflow: Partial<WorkflowType>): string {
  return workflow.category?.trim() || DEFAULT_WORKFLOW_CATEGORY;
}

export function comfySkillName(classType: string): string {
  return `comfyui.${classType}`;
}

export function comfySkillId(classType: string): string {
  return `skill-comfyui-${
    classType
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'node'
  }`;
}

/** Every distinct ComfyUI node class an imported graph references. */
export function extractComfyClassTypes(data: Record<string, unknown>): string[] {
  const types = new Set<string>();
  for (const value of Object.values(data)) {
    if (value && typeof value === 'object' && 'class_type' in value) {
      const classType = String((value as { class_type?: unknown }).class_type ?? '').trim();
      if (classType) types.add(classType);
    }
  }
  return Array.from(types);
}
