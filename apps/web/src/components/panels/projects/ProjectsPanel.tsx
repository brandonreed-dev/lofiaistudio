import { useCallback, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Project } from '@lofiaistudio/shared';
import { useCollection, createEntity, updateEntity, deleteEntity } from '@/lib/queries/collections';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { useProjectsStore } from '@/stores/projectsStore';
import { useAppDialog, triggerDownload } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/feedback';
import { cn } from '@/lib/utils';
import { filterProjects } from './projectGraphHelpers';
import { ProjectGalleryHeader } from './parts/ProjectGalleryHeader';
import { ProjectFilterBar } from './parts/ProjectFilterBar';
import { ProjectCard } from './parts/ProjectCard';
import { ProjectBulkBar } from './parts/ProjectBulkBar';
import { ProjectCreateDialog } from './parts/ProjectCreateDialog';

/**
 * The Projects gallery.
 *
 * Deliberately thin (see `docs/panel-refactor-pattern.md`): the header, the filter
 * bar, each card and the bulk bar read the store themselves. What stays here is the
 * write side — duplicate / archive / bulk actions — and the derived visible list.
 *
 * Opening a project is a navigation, not a local view switch: the editor is its own
 * route (`/projects/:projectId`), so deep links and refresh keep working.
 */
export function ProjectsPanel() {
  const navigate = useNavigate();
  const { pushToast } = useOrchestrationStore();
  const [creating, setCreating] = useState(false);
  const { data: projects = [] } = useCollection('projects');
  const dialog = useAppDialog();

  const view = useProjectsStore((state) => state.view);
  const statusFilter = useProjectsStore((state) => state.statusFilter);
  const envFilter = useProjectsStore((state) => state.envFilter);
  const query = useProjectsStore((state) => state.query);
  const selectedIds = useProjectsStore((state) => state.selectedIds);
  const toggleSelected = useProjectsStore((state) => state.toggleSelected);
  const clearSelected = useProjectsStore((state) => state.clearSelected);

  const visibleProjects = useMemo(
    () => filterProjects(projects, { status: statusFilter, environment: envFilter, query }),
    [projects, statusFilter, envFilter, query],
  );

  const openProjectEditor = useCallback((id: string) => void navigate(`/projects/${id}`), [navigate]);

  const handleDuplicateProject = useCallback(
    async (projectId: string) => {
      const project = projects.find((candidate) => candidate.id === projectId);
      if (!project) return;
      await createEntity('projects', {
        name: `${project.name} (copy)`,
        description: project.description,
        status: 'active',
        environment: project.environment,
        nodes: project.nodes,
        edges: project.edges,
        members: [],
        retentionDays: project.retentionDays,
      });
      pushToast(`Duplicated project: ${project.name}`);
    },
    [projects, pushToast],
  );

  const handleToggleArchive = useCallback(
    async (project: Project) => {
      const restore = project.status === 'archived';
      await updateEntity('projects', project.id, { status: restore ? 'active' : 'archived' });
      pushToast(restore ? 'Project restored' : 'Project archived');
    },
    [pushToast],
  );

  const selectedProjects = useMemo(
    () => projects.filter((project) => selectedIds.includes(project.id)),
    [projects, selectedIds],
  );

  const handleBulkArchive = useCallback(async () => {
    for (const project of selectedProjects) {
      await updateEntity('projects', project.id, { status: 'archived' });
    }
    pushToast(`Archived ${selectedProjects.length} project(s)`);
    clearSelected();
  }, [clearSelected, pushToast, selectedProjects]);

  const handleBulkExport = useCallback(() => {
    triggerDownload('projects.json', selectedProjects);
    pushToast(`Exported ${selectedProjects.length} project(s)`);
  }, [pushToast, selectedProjects]);

  const handleBulkDelete = useCallback(async () => {
    const confirmed = await dialog.confirm({
      title: 'Delete projects',
      message: `Delete ${selectedProjects.length} project(s)? This cannot be undone.`,
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!confirmed) return;
    for (const project of selectedProjects) {
      await deleteEntity('projects', project.id);
    }
    pushToast(`Deleted ${selectedProjects.length} project(s)`);
    clearSelected();
  }, [clearSelected, dialog, pushToast, selectedProjects]);

  return (
    <div className="mx-auto px-7 pb-12 pt-6">
      {creating && <ProjectCreateDialog open onClose={() => setCreating(false)} />}
      <ProjectGalleryHeader onNewProject={() => setCreating(true)} />
      <ProjectFilterBar />

      {visibleProjects.length === 0 ? (
        <EmptyState
          title={projects.length === 0 ? 'No projects yet' : 'No projects match'}
          subtitle={
            projects.length === 0
              ? 'Create one to organize workflows, agents, and files.'
              : 'Adjust the filters or the search to see more.'
          }
          action={
            projects.length === 0 ? (
              <button
                type="button"
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white transition-colors hover:bg-[#8c6cff]"
                onClick={() => setCreating(true)}
              >
                New project
              </button>
            ) : undefined
          }
        />
      ) : (
        <div
          className={cn(
            view === 'list' ? 'flex flex-col gap-2' : 'grid grid-cols-[repeat(auto-fill,minmax(310px,1fr))] gap-3.5',
          )}
        >
          {visibleProjects.map((project) => (
            <ProjectCard
              key={project.id}
              project={project}
              view={view}
              selected={selectedIds.includes(project.id)}
              onToggleSelected={toggleSelected}
              onOpen={openProjectEditor}
              onDuplicate={(id) => void handleDuplicateProject(id)}
              onToggleArchive={(candidate) => void handleToggleArchive(candidate)}
            />
          ))}
        </div>
      )}

      <ProjectBulkBar
        onArchive={() => void handleBulkArchive()}
        onExport={handleBulkExport}
        onDelete={() => void handleBulkDelete()}
      />
      {dialog.dialog}
    </div>
  );
}
