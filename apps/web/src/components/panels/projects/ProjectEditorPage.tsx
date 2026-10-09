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
      <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors p-8 text-center text-[var(--text-2)]">
        Loading project...
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1600px] px-7 pb-12 pt-6">
      <div className="mb-[22px] flex items-start justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-bold tracking-[-0.015em]">{project.name}</h1>
          <p className="mt-0.5 text-[13.5px] text-[var(--text-2)]">Project Editor</p>
        </div>
      </div>
      <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
        <div className="p-4">
          <ProjectEditor project={project} />
        </div>
      </div>
    </div>
  );
}
