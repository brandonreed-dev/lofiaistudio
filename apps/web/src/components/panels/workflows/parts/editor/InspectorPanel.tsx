import { useMemo, useState } from 'react';
import type { Workflow as WorkflowType } from '@lofiaistudio/shared';
import { useCollection } from '@/lib/queries/collections';
import { Field } from '@/components/ui/field';
import { Input, Textarea } from '@/components/ui/input';
import { Play, Trash2, X } from 'lucide-react';
import { nodeCategory, nodeColor, nodeTypeLabel } from '../../nodeCatalog';
import { nodeIcon } from '../../nodeCard';
import { nodeOutput, nodeStatusesFromRun } from '../../workflowEditorHelpers';
import { renderConfigFields } from '../nodeConfigEditors';
import type { WorkflowEditorApi } from '../../hooks/useWorkflowEditor';
import type { InspectorTab } from '../../types';

interface InspectorPanelProps {
  workflow: WorkflowType;
  editor: WorkflowEditorApi;
  onClose: () => void;
}

const TABS: { tab: InspectorTab; label: string }[] = [
  { tab: 'parameters', label: 'Parameters' },
  { tab: 'settings', label: 'Settings' },
  { tab: 'output', label: 'Output' },
];

/**
 * The inspector, as the mock's right-hand overlay rather than a permanent column.
 *
 * Three tabs, each answering one question:
 *  - **Parameters** — the typed config fields the app understands, plus the
 *    generic key/value fallback for anything else.
 *  - **Settings** — the node's identity (id, position) and its raw config JSON.
 *  - **Output** — what the last run recorded for *this* node.
 *
 * The Output tab is where the editor stays honest: `WorkflowRun.output` is keyed
 * by node id, so a recorded value is shown verbatim, and a node that produced
 * none says so — including the node types the runner never emits output for.
 */
export function InspectorPanel({ workflow, editor, onClose }: InspectorPanelProps) {
  const [tab, setTab] = useState<InspectorTab>('parameters');
  const [configDraft, setConfigDraft] = useState<string | null>(null);
  const { data: skills = [] } = useCollection('skills');
  const { data: allWorkflows = [] } = useCollection('workflows');
  const { data: agents = [] } = useCollection('agents');

  const node = editor.selectedNode;
  const edge = editor.selectedEdge;
  const nodeId = node?.id ?? null;
  const nodeType = String(node?.data?.nodeType ?? '');
  const nodeConfig = (node?.data?.config as Record<string, unknown> | undefined) ?? undefined;

  /** The node an edge leaves, and whether that node is what routes on labels. */
  const edgeSource = edge ? editor.nodes.find((candidate) => candidate.id === edge.source) : undefined;
  const edgeSourceIsBranch = String(edgeSource?.data?.nodeType ?? '') === 'logic.branch';

  const status = useMemo(() => {
    if (!nodeId || !editor.activeRun) return null;
    return (
      nodeStatusesFromRun(
        editor.activeRun,
        editor.nodes.map((candidate) => candidate.id),
      ).get(nodeId) ?? null
    );
  }, [editor.activeRun, editor.nodes, nodeId]);

  if (!node || !nodeId) {
    return (
      <aside
        data-testid="inspector"
        aria-label="Node inspector"
        className="flex w-[320px] shrink-0 flex-col gap-1.5 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] p-4"
      >
        <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--text-3)]">
          {workflow.name}
        </span>
        {edge ? (
          <>
            <b className="text-[13.5px] font-semibold text-[var(--text-0)]">Connection</b>
            <p className="text-[12.5px] text-[var(--text-2)]">
              {String(edgeSource?.data?.label ?? edge.source)} →{' '}
              {String(editor.nodes.find((candidate) => candidate.id === edge.target)?.data?.label ?? edge.target)}
            </p>
            {edgeSourceIsBranch ? (
              <Field label="Arm (which branch result follows this edge)">
                <div className="flex gap-1.5">
                  {(['true', 'false'] as const).map((arm) => (
                    <button
                      key={arm}
                      type="button"
                      aria-pressed={edge.label === arm}
                      onClick={() => editor.setEdgeLabel(edge.id, arm)}
                      className={`flex-1 cursor-pointer rounded-md border px-2.5 py-1.5 text-[12.5px] transition-colors ${
                        edge.label === arm
                          ? 'border-[var(--accent)] bg-[var(--bg-3)] text-[var(--text-0)]'
                          : 'border-[var(--border-c)] text-[var(--text-2)] hover:text-[var(--text-0)]'
                      }`}
                    >
                      if {arm}
                    </button>
                  ))}
                </div>
              </Field>
            ) : (
              <p className="text-[11px] text-[var(--text-3)]">
                Labels only route a <code>logic.branch</code>'s arms. This edge always carries.
              </p>
            )}
          </>
        ) : (
          <p className="text-[13px] text-[var(--text-2)]">Select a node to inspect its properties.</p>
        )}
      </aside>
    );
  }

  const Icon = nodeIcon(nodeType);
  const color = nodeColor(nodeType);
  const recorded = editor.activeRun ? nodeOutput(editor.activeRun, nodeId) : null;
  const rawConfig = JSON.stringify(nodeConfig ?? {}, null, 2);

  return (
    <aside
      data-testid="inspector"
      aria-label="Node inspector"
      className="flex w-[320px] shrink-0 flex-col overflow-hidden rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)]"
    >
      <div className="flex items-center gap-2.5 border-b border-[var(--border-c)] px-3.5 py-3">
        <span
          className="grid h-8 w-8 shrink-0 place-items-center rounded-[9px] text-white"
          style={{ background: color }}
        >
          <Icon size={15} />
        </span>
        <span className="min-w-0 flex-1">
          <b className="block truncate text-[13.5px] font-semibold text-[var(--text-0)]">
            {String(node.data.label ?? '')}
          </b>
          <span className="block text-[11px] text-[var(--text-3)]">
            {nodeCategory(nodeType)} node
            {status ? ` · ${status}` : ''}
          </span>
        </span>
        <button
          type="button"
          aria-label="Close inspector"
          onClick={onClose}
          className="grid h-7 w-7 cursor-pointer place-items-center rounded-md text-[var(--text-2)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
        >
          <X size={14} />
        </button>
      </div>

      <div className="flex gap-0.5 border-b border-[var(--border-c)] px-2.5 pt-1.5">
        {TABS.map(({ tab: value, label }) => (
          <button
            key={value}
            type="button"
            onClick={() => setTab(value)}
            aria-pressed={tab === value}
            className={`cursor-pointer border-b-2 px-2.5 py-1.5 text-[12.5px] transition-colors ${
              tab === value
                ? 'border-[var(--accent)] text-[var(--text-0)]'
                : 'border-transparent text-[var(--text-3)] hover:text-[var(--text-0)]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3.5">
        {tab === 'parameters' && (
          <>
            <Field label="Node label">
              <Input
                value={String(node.data.label ?? '')}
                onChange={(event) => editor.renameNode(nodeId, event.target.value)}
              />
            </Field>
            <Field label="Type">
              <Input value={`${nodeType} — ${nodeTypeLabel(nodeType)}`} readOnly />
            </Field>
            {renderConfigFields({
              nodeType,
              nodeConfig,
              updateConfig: (key, value) => editor.updateNodeConfig(nodeId, key, value),
              removeConfigKey: (key) => editor.removeNodeConfigKey(nodeId, key),
              selectedNode: node,
              onNodesChange: editor.setNodes,
              skills,
              allWorkflows,
              agents,
            })}
          </>
        )}

        {tab === 'settings' && (
          <>
            <Field label="Node id" hint="Used by edges and by the run record's output map.">
              <Input value={nodeId} readOnly className="font-mono text-[11px]" />
            </Field>
            <Field label="Position">
              <Input
                value={`x ${Math.round(node.position.x)} · y ${Math.round(node.position.y)}`}
                readOnly
                className="font-mono text-[11px]"
              />
            </Field>
            {nodeType === 'agent.ref' && (
              <p className="rounded-md border border-[var(--amber)]/40 bg-[var(--amber)]/10 px-2.5 py-2 text-[12px] text-[var(--text-1)]">
                Agent nodes are saved with the workflow, but the runner does not execute them yet — they produce no
                output.
              </p>
            )}
            <Field label="Configuration (JSON)" hint="The raw object the runner reads. Invalid JSON is not saved.">
              <Textarea
                className="min-h-[120px] resize-y font-mono text-[11px]"
                rows={6}
                value={configDraft ?? rawConfig}
                onChange={(event) => {
                  const next = event.target.value;
                  setConfigDraft(next);
                  try {
                    const parsed = JSON.parse(next) as Record<string, unknown>;
                    editor.setNodes((current) =>
                      current.map((candidate) =>
                        candidate.id === nodeId
                          ? { ...candidate, data: { ...candidate.data, config: parsed } }
                          : candidate,
                      ),
                    );
                  } catch {
                    /* keep the draft — it is not valid JSON yet */
                  }
                }}
                onBlur={() => setConfigDraft(null)}
              />
            </Field>
          </>
        )}

        {tab === 'output' && (
          <div className="flex flex-col gap-2">
            <div className="text-[11px] text-[var(--text-3)]">Output from the last run</div>
            {!editor.activeRun ? (
              <p className="rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[12.5px] text-[var(--text-2)]">
                No run yet. Execute the workflow to see what this node produces.
              </p>
            ) : recorded ? (
              <pre className="m-0 max-h-[320px] overflow-auto whitespace-pre-wrap rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] p-2.5 font-mono text-[11.5px] text-[var(--text-1)]">
                {JSON.stringify(recorded, null, 2)}
              </pre>
            ) : (
              <p className="rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[12.5px] text-[var(--text-2)]">
                The last run recorded no output for this node
                {nodeType.startsWith('trigger.') || nodeType.startsWith('logic.') || nodeType.startsWith('utility.')
                  ? ` — the runner emits none for ${nodeCategory(nodeType)} nodes.`
                  : '.'}
              </p>
            )}
          </div>
        )}
      </div>

      <div className="flex shrink-0 gap-2 border-t border-[var(--border-c)] px-3.5 py-2.5">
        <button
          type="button"
          onClick={() => void editor.run()}
          disabled={editor.running}
          title="The runner has no single-node endpoint, so this executes the whole workflow"
          className="inline-flex h-8 flex-1 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white transition-colors hover:bg-[#8c6cff] disabled:cursor-not-allowed disabled:opacity-60"
        >
          <Play size={13} />
          {editor.running ? 'Running…' : 'Execute workflow'}
        </button>
        <button
          type="button"
          aria-label="Delete node"
          onClick={editor.deleteSelection}
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 text-[13px] font-semibold text-[var(--text-0)] transition-colors"
        >
          <Trash2 size={13} />
        </button>
      </div>
    </aside>
  );
}
