import type { Project } from '@lofiaistudio/shared';
import type { Node, Edge } from '@xyflow/react';
import { useProjectEditor } from './hooks/useProjectEditor';
import { PalettePanel } from './parts/PalettePanel';
import { ProjectGraphEditor } from './parts/ProjectGraphEditor';
import { ProjectInspectorPanel } from './parts/ProjectInspectorPanel';
import { SystemHealthPanel } from './parts/SystemHealthPanel';

interface ProjectEditorPanelProps {
  project: Project;
  projects: Project[];
  onSelect: (id: string) => void;
  onSave: (project: Project, nodes: Node[], edges: Edge[]) => Promise<void>;
  saving: boolean;
}

export function ProjectEditorPanel({ project, projects, onSelect, onSave, saving }: ProjectEditorPanelProps) {
  const t = useProjectEditor({ project, onSave, saving });
  const {
    agents, workflows, nodes, setNodes, edges, selectedNode,
    handleSave, envCount, containerCount, resourceCount,
  } = t;

  return (
    <div className="grid grid-cols-[220px_1fr_280px] gap-3.5">
      {/* Palette Panel */}
      <PalettePanel
        projects={projects}
        selectedId={project.id}
        onSelect={onSelect}
      />

      {/* React Flow Canvas */}
      <ProjectGraphEditor {...(t as any)} />

      {/* Inspector Panel + System Health */}
      <div className="flex flex-col gap-3.5">
        <ProjectInspectorPanel
          project={project}
          selectedNode={selectedNode}
          nodes={nodes}
          edges={edges}
          onNodesChange={setNodes}
          onSave={handleSave}
          saving={saving}
          agents={agents}
          workflows={workflows}
        />
        {project.id === 'project-lofiaistudio' && (
          <SystemHealthPanel />
        )}
      </div>
    </div>
  );
}
