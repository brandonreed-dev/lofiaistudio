import { useEffect } from 'react';
import { useCollection } from '@/lib/queries/collections';
import { useParams } from 'react-router-dom';
import { ProjectEditor } from './ProjectEditor';

/**
 * Route page for `/projects/:projectId`.
 * The project id comes from the URL (via `useParams`), so deep links,
 * browser refreshes and back/forward navigation all work.
 */
export function ProjectEditorPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const { data: projects = [] } = useCollection('projects');
  const project = projects.find((p) => p.id === projectId);


  if (!project) {
    return (
      <div className="orch-card" style={{ padding: 32, textAlign: 'center', color: 'var(--text-2)' }}>
        Loading project...
      </div>
    );
  }

  return (
    <div className="orch-view">
      <div className="orch-view-header">
        <div>
          <h1 className="orch-view-title">{project.name}</h1>
          <p className="orch-view-subtitle">Project Editor</p>
        </div>
      </div>
      <div className="orch-card">
        <div className="orch-card-body">
          <ProjectEditor project={project} />
        </div>
      </div>
    </div>
  );
}
