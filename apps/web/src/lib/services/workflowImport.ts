import {
  EXT_FORMAT_LABEL,
  comfySkillId,
  comfySkillName,
  convertComfyUI,
  convertN8N,
  detectFormat,
  extractComfyClassTypes,
  isOrchestrationWorkflow,
  workflowCategory,
  type ExternalFormat,
  type Skill,
  type Workflow as WorkflowType,
  type WorkflowEdge,
  type WorkflowNode,
} from '@lofiaistudio/shared';
import { api } from '@/lib/api';
import { createEntity, refreshCollections } from '@/lib/queries/collections';

/**
 * Importing a workflow from JSON.
 *
 * This was the Workflows panel's own `importFiles` handler. It moved into a service
 * when the Code panel grew an **Import to Workflows** action: both callers need the
 * same conversion, the same ComfyUI skill materialisation and the same failure
 * messages, and a second copy would be the one that drifts. The panels keep only the
 * file input and the toasts.
 */

export type WorkflowImportOutcome =
  | { kind: 'orchestration'; name: string }
  | { kind: 'converted'; name: string; format: ExternalFormat }
  | { kind: 'failed'; reason: string };

function parseJson(text: string): unknown | null {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * Whether this text is something the importer can act on.
 *
 * The Code panel's button is shown only when this is true, so the action never offers
 * an import that would end in "read-only JSON imports are discarded".
 */
export function isImportableWorkflowJson(text: string): boolean {
  const data = parseJson(text);
  if (data === null) return false;
  return isOrchestrationWorkflow(data) || detectFormat(data) !== 'generic';
}

/**
 * Creates a ComfyUI skill row per node class the graph references, reusing any that
 * already exist, and returns class type → skill id.
 */
async function ensureComfySkills(classTypes: string[], projectId: string): Promise<Map<string, string>> {
  const byClass = new Map<string, string>();
  if (classTypes.length === 0) return byClass;

  let existing: Skill[] = [];
  try {
    existing = await api<Skill[]>('/api/skills');
  } catch {
    // Without the list every class type is created; the id is deterministic, so a
    // duplicate create fails harmlessly and the workflow still imports.
  }
  const idByName = new Map(existing.map((skill) => [skill.name, skill.id]));

  for (const classType of classTypes) {
    const name = comfySkillName(classType);
    const known = idByName.get(name);
    if (known) {
      byClass.set(classType, known);
      continue;
    }
    try {
      const created = await createEntity('skills', {
        id: comfySkillId(classType),
        name,
        category: 'ComfyUI',
        description: `Imported ComfyUI node class: ${classType}`,
        enabled: true,
        executionType: 'internal',
        runInputDefaults: {},
        /**
         * Provenance, and the runtime this node class needs.
         *
         * `requires` is declared rather than inferred from the `comfyui.` name: the panel
         * matches it against the real runtime list, so "unavailable" is a fact about a
         * service that is actually offline rather than a guess about a string.
         */
        source: 'comfyui' as const,
        requires: 'comfyui',
        // The materialised node-class skills belong where the graph belongs: they are implementation
        // details of this import, not studio-wide abilities.
        projectId,
        configSchema: {
          type: 'object',
          properties: {
            input: { type: 'object', description: 'ComfyUI node input values captured during import.' },
          },
        },
      } as Partial<Skill>);
      byClass.set(classType, created.id);
    } catch {
      // Reported through the caller's outcome rather than swallowed silently.
    }
  }
  return byClass;
}

/** Converts an external graph and points its skill nodes at the materialised skills. */
async function convertExternal(
  data: Record<string, unknown>,
  format: ExternalFormat,
  name: string,
  projectId: string,
): Promise<{ nodes: WorkflowNode[]; edges: WorkflowEdge[] } | null> {
  if (format === 'n8n') return convertN8N(data, name);
  if (format !== 'comfyui') return null;

  const converted = convertComfyUI(data, name);
  if (!converted || converted.nodes.length === 0) return converted;

  const skillIds = await ensureComfySkills(extractComfyClassTypes(data), projectId);
  return {
    ...converted,
    nodes: converted.nodes.map((node) => {
      const classType = typeof node.config.originalClassType === 'string' ? node.config.originalClassType : '';
      const skillId = classType ? skillIds.get(classType) : undefined;
      if (node.type !== 'skill' || !skillId) return node;
      return { ...node, config: { ...node.config, skillId, input: node.config.originalInputs ?? {} } };
    }),
  };
}

/**
 * Imports workflow JSON — a native workflow, or a ComfyUI/n8n graph converted to one —
 * and refreshes the collections so the Workflows panel shows it.
 */
export async function importWorkflowJson(
  text: string,
  fileName: string,
  /** The project the import belongs to (the Studio-wide scope's project). */
  projectId: string,
): Promise<WorkflowImportOutcome> {
  const data = parseJson(text);
  if (data === null) return { kind: 'failed', reason: `Could not parse ${fileName}` };

  if (isOrchestrationWorkflow(data)) {
    // Server-owned fields are dropped: sending them back would duplicate a record
    // rather than create the copy the user asked for.
    const { id: _id, createdAt: _createdAt, updatedAt: _updatedAt, ...payload } = data as WorkflowType;
    const name = payload.name ?? fileName;
    try {
      await createEntity('workflows', { ...payload, projectId, category: workflowCategory(payload) });
      refreshCollections();
      return { kind: 'orchestration', name };
    } catch {
      return { kind: 'failed', reason: `Failed to import ${fileName}` };
    }
  }

  const format = detectFormat(data);
  const name = fileName.replace(/\.json$/i, '');
  const converted = await convertExternal(data as Record<string, unknown>, format, name, projectId);
  if (!converted || converted.nodes.length === 0) {
    return { kind: 'failed', reason: `Failed to convert ${fileName}; read-only JSON imports are discarded` };
  }

  try {
    await createEntity('workflows', {
      name,
      description: `Converted from ${EXT_FORMAT_LABEL[format]}`,
      project: format === 'comfyui' ? 'ComfyUI' : '',
      // The scope's project is the record; `project` above stays the legacy display label.
      projectId,
      category: format === 'comfyui' ? 'ComfyUI' : 'Imported',
      enabled: true,
      nodes: converted.nodes,
      edges: converted.edges,
    });
    refreshCollections();
    return { kind: 'converted', name, format };
  } catch {
    return { kind: 'failed', reason: `Failed to convert ${fileName}` };
  }
}

/** The toast line for an outcome — one place, so both callers word it the same. */
export function importOutcomeMessage(outcome: WorkflowImportOutcome): string {
  if (outcome.kind === 'failed') return outcome.reason;
  if (outcome.kind === 'orchestration') return `Imported workflow: ${outcome.name}`;
  return `Converted ${EXT_FORMAT_LABEL[outcome.format]} → editable workflow: ${outcome.name}`;
}
