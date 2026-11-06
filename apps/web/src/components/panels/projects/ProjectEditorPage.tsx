import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ReactFlowProvider, type Edge, type Node } from '@xyflow/react';
import type { Project } from '@lofiaistudio/shared';
import { useCollection, updateEntity } from '@/lib/queries/collections';
import { useRuntimes } from '@/lib/queries/runtimes';
import { nodeStatusFrom, useProjectStatus } from '@/lib/queries/projects';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { EmptyState } from '@/components/ui/feedback';
import { flowToProjectNode } from './projectGraphHelpers';
import { useProjectEditor } from './hooks/useProjectEditor';
import type { EditorEnvFilter, EditorSelection } from './types';
import { ProjectCanvas } from './parts/editor/ProjectCanvas';
import { ProjectEditorToolbar } from './parts/editor/ProjectEditorToolbar';
import { ProjectRunBar } from './parts/editor/ProjectRunBar';
import { ProjectInspectorPanel } from './parts/editor/ProjectInspectorPanel';
import { EditorHealthPopover } from './parts/editor/EditorHealthPopover';

/**
 * The editor body: the toolbar over the canvas stage, with the inspector and the
 * health popover positioned over it.
 *
 * Owns only what the toolbar and the canvas must agree on — the environment filter,
 * whether the health popover is open, and whether the inspector is open. The graph,
 * the selection and dirty tracking come from {@link useProjectEditor}; the rename
 * and the save write straight through, so they are not prop-drilled from the route.
 */
function ProjectEditorView({
  project,
  onSave,
  onBack,
}: {
  project: Project;
  onSave: (project: Project, nodes: Node[], edges: Edge[]) => Promise<void>;
  onBack: () => void;
}) {
  const pushToast = useOrchestrationStore((state) => state.pushToast);
  const { data: runtimes = [] } = useRuntimes();
  // The live reading: separate from the project document, so a save cannot invalidate a measurement
  // and a measurement cannot look like an edit.
  const { data: status } = useProjectStatus(project.id);
  const editor = useProjectEditor({ project, onSave });
  // One lookup for the inspector: the selected node's row, from the same reading the run bar shows.
  const selectedNodeId = editor.selection?.kind === 'node' ? editor.selection.id : undefined;
  const nodeStatus = selectedNodeId ? nodeStatusFrom(status, selectedNodeId) : undefined;
  const [environment, setEnvironment] = useState<EditorEnvFilter>('all');
  const [healthOpen, setHealthOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);

  // The inspector follows the selection: deleting the node it was showing, or
  // clicking the pane, closes it rather than leaving an empty panel behind.
  useEffect(() => {
    if (!editor.selection) setInspectorOpen(false);
  }, [editor.selection]);

  const handleSelectionChange = useCallback(
    (selection: EditorSelection) => {
      if (selection?.kind === 'node') {
        editor.selectNode(selection.id);
        setInspectorOpen(true);
      } else if (selection?.kind === 'edge') {
        editor.selectEdge(selection.id);
        setInspectorOpen(false);
      } else {
        editor.clearSelection();
        setInspectorOpen(false);
      }
    },
    [editor],
  );

  const handleRename = useCallback(
    async (name: string) => {
      try {
        await updateEntity('projects', project.id, { name });
      } catch {
        pushToast('Failed to rename project');
      }
    },
    [project.id, pushToast],
  );

  return (
    <div className="mx-auto flex h-[calc(100vh-140px)] min-h-[560px] flex-col px-7 pb-6 pt-6">
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)]">
        <ProjectEditorToolbar
          project={project}
          dirty={editor.dirty}
          saving={editor.saving}
          environment={environment}
          onEnvironmentChange={setEnvironment}
          health={{ connected: runtimes.filter((runtime) => runtime.connected).length, total: runtimes.length }}
          healthOpen={healthOpen}
          onToggleHealth={() => setHealthOpen((open) => !open)}
          onRename={(name) => void handleRename(name)}
          onSave={() => void editor.save()}
          onBack={onBack}
        />

        <ProjectRunBar project={project} status={status} environment={environment} />

        <div className="flex min-h-0 flex-1 p-3.5">
          <ProjectCanvas
            editor={editor}
            {...(status ? { status } : {})}
            environment={environment}
            onSelectionChange={handleSelectionChange}
            healthOpen={healthOpen}
            onToggleHealth={() => setHealthOpen((open) => !open)}
          >
            {inspectorOpen && editor.selection?.kind === 'node' && (
              <div className="absolute bottom-3.5 right-3.5 top-3.5 z-10 flex">
                <ProjectInspectorPanel
                  editor={editor}
                  {...(nodeStatus ? { status: nodeStatus } : {})}
                  onClose={() => {
                    editor.clearSelection();
                    setInspectorOpen(false);
                  }}
                />
              </div>
            )}
            <EditorHealthPopover open={healthOpen} onClose={() => setHealthOpen(false)} />
          </ProjectCanvas>
        </div>
      </div>
    </div>
  );
}

/**
 * Route root for `/projects/:projectId`.
 *
 * The project id comes from the URL (via `useParams`), so deep links, browser
 * refreshes and back/forward navigation all work. The page resolves the project
 * and owns the save handler; the view above holds the ReactFlow provider and the
 * editor's own cross-component state.
 */
export function ProjectEditorPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const navigate = useNavigate();
  const { data: projects = [] } = useCollection('projects');
  const pushToast = useOrchestrationStore((state) => state.pushToast);
  const project = projects.find((candidate) => candidate.id === projectId);

  const handleSave = useCallback(
    async (target: Project, nodes: Node[], edges: Edge[]) => {
      const projectNodes = nodes.map(flowToProjectNode);
      const projectEdges = edges.map((edge) => ({ id: edge.id, from: edge.source, to: edge.target }));
      try {
        await updateEntity('projects', target.id, { nodes: projectNodes, edges: projectEdges } as Partial<Project>);
        pushToast('Project saved');
      } catch {
        pushToast('Failed to save project');
      }
    },
    [pushToast],
  );

  if (!project) {
    return (
      <div className="mx-auto max-w-[1600px] px-7 pb-12 pt-6">
        <EmptyState
          title="Project not found"
          subtitle="It may have been deleted, or the link may be wrong."
          action={
            <button
              type="button"
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors"
              onClick={() => void navigate('/projects')}
            >
              Back to projects
            </button>
          }
        />
      </div>
    );
  }

  return (
    <ReactFlowProvider>
      <ProjectEditorView
        key={project.id}
        project={project}
        onSave={handleSave}
        onBack={() => void navigate('/projects')}
      />
    </ReactFlowProvider>
  );
}
