import type { WorkflowNodeType } from './types/workflows.js';

/**
 * Every workflow node type, as a **runtime** list.
 *
 * The union in `types/workflows.ts` is type-only, and two consumers need to ask "is this string a
 * node type?" at run time: the server's bundle loader, which must refuse a default workflow naming
 * a type it cannot draw, and the web editor's palette. A `Record<WorkflowNodeType, true>` is the
 * totality check — adding a member to the union fails this file's typecheck until it is listed —
 * and `Object.keys` turns it into the list, so the table and the check cannot drift.
 *
 * The editor's labels live in `panels/workflows/nodeCatalog.ts` (`NODE_TYPE_META`), which is also a
 * total `Record` over the same union, and a web test pins that the two agree.
 */
const NODE_TYPE_TABLE: Record<WorkflowNodeType, true> = {
  'trigger.schedule': true,
  'trigger.manual': true,
  'model.text': true,
  'model.image': true,
  'model.video': true,
  'model.audio.tts': true,
  'model.audio.stt': true,
  skill: true,
  'output.note': true,
  'output.file': true,
  'output.database': true,
  'output.toast': true,
  'output.email': true,
  'logic.branch': true,
  'logic.loop': true,
  'logic.transform': true,
  'logic.merge': true,
  'utility.comment': true,
  'utility.subworkflow': true,
  'utility.http': true,
  'agent.ref': true,
};

/** Every node type this build can store, in table order. */
export const WORKFLOW_NODE_TYPES: readonly WorkflowNodeType[] = Object.keys(NODE_TYPE_TABLE) as WorkflowNodeType[];

const NODE_TYPES = new Set<string>(WORKFLOW_NODE_TYPES);

/** True when the value is one of the stored node types. */
export function isWorkflowNodeType(value: unknown): value is WorkflowNodeType {
  return typeof value === 'string' && NODE_TYPES.has(value);
}
