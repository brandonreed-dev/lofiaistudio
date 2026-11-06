import { useMemo } from 'react';
import { Copy, Trash2, X } from 'lucide-react';
import type { ProjectNodeStatus, ProjectNodeType } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import { useCollection } from '@/lib/queries/collections';
import { Field } from '@/components/ui/field';
import { Input, Select, Textarea } from '@/components/ui/input';
import {
  PROJECT_NODE_ENVIRONMENT_META,
  PROJECT_NODE_ENVIRONMENTS,
  projectNodeCategory,
  projectNodeColor,
  projectNodeTypeLabel,
  type ProjectNodeEnvironment,
} from '../../projectCatalog';
import { environmentNodeId, flowToProjectNode, nodeEnvironment } from '../../projectGraphHelpers';
import { projectNodeIcon } from '../../projectNodeCard';
import type { ProjectEditorApi } from '../../hooks/useProjectEditor';
import { NodeConfigEditor } from '../NodeConfigEditors';
import { NodeLivePanel } from './NodeLivePanel';

/**
 * The node inspector, as the mock's right-hand overlay rather than a permanent
 * column.
 *
 * The Environment select is not a free-floating label: the model records a node's
 * environment as a `parentId` pointing at an environment node, so the select maps
 * to that parent and an option with no matching environment node in the graph is
 * disabled with the reason — rather than writing a field nothing reads.
 *
 * Below it come the typed config fields the app understands (`NodeConfigEditor`),
 * which is the same registry the old inspector used.
 */
export function ProjectInspectorPanel({
  editor,
  onClose,
  status,
}: {
  editor: ProjectEditorApi;
  onClose: () => void;
  /** The node's live reading, when one exists — `undefined` before the first read. */
  status?: ProjectNodeStatus;
}) {
  const { data: agents = [] } = useCollection('agents');
  const { data: workflows = [] } = useCollection('workflows');

  const node = editor.selectedNode;
  const nodeId = node?.id ?? null;
  const nodeType = String(node?.data?.nodeType ?? '');
  const nodeConfig = (node?.data?.config as Record<string, unknown> | undefined) ?? undefined;

  const environmentOptions = useMemo(
    () =>
      PROJECT_NODE_ENVIRONMENTS.map((environment) => ({
        environment,
        parentId: environmentNodeId(editor.nodes, environment),
      })),
    [editor.nodes],
  );

  const connections = useMemo(() => {
    if (!nodeId) return { incoming: [] as string[], outgoing: [] as string[] };
    const label = (id: string) => String(editor.nodes.find((candidate) => candidate.id === id)?.data.label ?? id);
    return {
      incoming: editor.edges.filter((edge) => edge.target === nodeId).map((edge) => label(edge.source)),
      outgoing: editor.edges.filter((edge) => edge.source === nodeId).map((edge) => label(edge.target)),
    };
  }, [editor.edges, editor.nodes, nodeId]);

  if (!node || !nodeId) return null;

  const Icon = projectNodeIcon(nodeType);
  const color = projectNodeColor(nodeType);
  const currentEnvironment = nodeEnvironment(node, editor.nodes) ?? '';

  const updateConfig = (key: string, value: unknown) => editor.updateNodeConfig(nodeId, key, value);
  const removeConfigKey = (key: string) => editor.removeNodeConfigKey(nodeId, key);

  return (
    <aside
      data-testid="project-inspector"
      aria-label="Node inspector"
      className="flex w-[310px] shrink-0 flex-col overflow-hidden rounded-[14px] border border-[var(--border-c)] bg-[var(--bg-1)] shadow-[var(--shadow-lg)]"
    >
      <div className="flex items-center gap-2.5 border-b border-[var(--border-c)] px-3.5 py-3">
        <span
          className="grid h-8 w-8 shrink-0 place-items-center rounded-[9px] text-white"
          style={{ background: color }}
        >
          <Icon size={15} />
        </span>
        <span className="min-w-0 flex-1">
          <b className="block truncate text-[13px] font-semibold">{String(node.data.label ?? '')}</b>
          <span className="block truncate text-[11px] text-[var(--text-3)]">
            {projectNodeCategory(nodeType)} · {nodeType}
          </span>
        </span>
        <button
          type="button"
          title="Close inspector"
          aria-label="Close inspector"
          onClick={onClose}
          className="grid h-6 w-6 cursor-pointer place-items-center rounded-md text-[var(--text-3)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
        >
          <X size={13} />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3.5">
        <div className="flex flex-col gap-3">
          <Field label="Name">
            <Input
              value={String(node.data.label ?? '')}
              onChange={(event) => editor.renameNode(nodeId, event.target.value)}
            />
          </Field>

          <Field label="Type" hint={projectNodeTypeLabel(nodeType)}>
            <Input value={nodeType} readOnly />
          </Field>

          {/*
            Live status: measured, or explicitly declared. `measured: false` is the distinction that keeps a
            calm looking box from claiming something nobody checked.
          */}
          <Field
            label="Live status"
            hint={status?.measured ? 'Read from this machine.' : 'Nothing on this machine measures this node.'}
          >
            <div data-testid="node-live-status" className="flex flex-col gap-1 rounded-md bg-[var(--bg-3)] px-2 py-1.5">
              <span className="text-[12.5px] font-semibold text-[var(--text-0)]">
                {status ? (status.measured ? status.state : 'declared') : 'reading…'}
              </span>
              <span className="text-[11.5px] text-[var(--text-2)]">{status?.detail ?? 'No reading yet.'}</span>
            </div>
          </Field>

          {/*
            The process behind the node, when it names one. Controls appear only where they can act — a node
            with no `config.service` gets the sentence, not three disabled buttons.
          */}
          <Field
            label="Process"
            hint="Start, stop, restart and the captured output — from the supervisor, not a guess."
          >
            <NodeLivePanel node={flowToProjectNode(node)} />
          </Field>

          <Field
            label="Environment"
            hint={
              nodeType.startsWith('environment.')
                ? 'This node is an environment itself.'
                : 'Membership is recorded as a parent link to an environment node.'
            }
          >
            <Select
              value={currentEnvironment}
              disabled={nodeType.startsWith('environment.')}
              onChange={(event) => {
                const next = event.target.value as ProjectNodeEnvironment | '';
                if (!next) {
                  editor.setNodeParent(nodeId, undefined);
                  return;
                }
                const parentId = environmentNodeId(editor.nodes, next);
                if (parentId) editor.setNodeParent(nodeId, parentId);
              }}
            >
              <option value="">None</option>
              {environmentOptions.map(({ environment, parentId }) => (
                <option key={environment} value={environment} disabled={!parentId}>
                  {PROJECT_NODE_ENVIRONMENT_META[environment].label}
                  {parentId ? '' : ' (no environment node)'}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Notes">
            <Textarea
              className="resize-y"
              rows={3}
              placeholder="Purpose, owner, links…"
              value={String(nodeConfig?.description ?? '')}
              onChange={(event) => updateConfig('description', event.target.value)}
            />
          </Field>

          <div className="text-[11.5px] text-[var(--text-3)]">
            ← {connections.incoming.join(', ') || 'nothing'}
            <br />→ {connections.outgoing.join(', ') || 'nothing'}
          </div>

          <NodeConfigEditor
            nodeType={nodeType as ProjectNodeType}
            {...defined('nodeConfig', nodeConfig)}
            updateConfig={updateConfig}
            removeConfigKey={removeConfigKey}
            selectedNode={node}
            onNodesChange={editor.setNodes}
            agents={agents}
            workflows={workflows}
          />
        </div>
      </div>

      <div className="flex shrink-0 gap-2 border-t border-[var(--border-c)] px-3.5 py-2.5">
        <button
          type="button"
          onClick={() =>
            editor.addNode(nodeType, `${String(node.data.label ?? '')} copy`, {
              position: { x: node.position.x + 30, y: node.position.y + 80 },
              ...(node.data.parentId ? { parentId: node.data.parentId as string } : {}),
            })
          }
          className="inline-flex h-8 flex-1 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors"
        >
          <Copy size={13} />
          Duplicate
        </button>
        <button
          type="button"
          aria-label="Delete node"
          onClick={() => {
            editor.deleteSelection();
            onClose();
          }}
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 text-[13px] font-semibold text-[var(--red)] transition-colors"
        >
          <Trash2 size={13} />
        </button>
      </div>
    </aside>
  );
}
