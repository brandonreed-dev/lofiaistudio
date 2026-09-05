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
    <div className="orch-grid" style={{ gridTemplateColumns: '220px 1fr 280px', gap: 14 }}>
      {/* Palette Panel */}
      <PalettePanel
        projects={projects}
        selectedId={project.id}
        onSelect={onSelect}
      />

      {/* React Flow Canvas */}
      <ProjectGraphEditor {...(t as any)} />

      {/* Inspector Panel + System Health */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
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
