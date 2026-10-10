import { useMemo, useState } from 'react';
import { createEntity } from '@/lib/queries/collections';
import { useCollection, updateEntity, deleteEntity } from '@/lib/queries/collections';
import {
  Archive,
  CheckCircle,
  Grid3X3,
  List as ListIcon,
  Package,
  PauseCircle,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';

import { useNavigate } from 'react-router-dom';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { Input, Select } from '@/components/ui/input';

export function ProjectsPanel() {
  const { openDrawer, pushToast } = useOrchestrationStore();
  const { data: projects = [] } = useCollection('projects');

  const [projectTab, setProjectTab] = useState<'grid' | 'list'>('grid');
  const [projectFilter, setProjectFilter] = useState('');
  const [projectStatusFilter, setProjectStatusFilter] = useState<string>('all');
  const [projectEnvFilter, setProjectEnvFilter] = useState<string>('all');
  const [selectedProjectIds, setSelectedProjectIds] = useState<Set<string>>(new Set());

  const visibleProjects = useMemo(() => {
    let list = projects;
    if (projectStatusFilter !== 'all') list = list.filter((p) => p.status === projectStatusFilter);
    if (projectEnvFilter !== 'all') list = list.filter((p) => p.environment === projectEnvFilter);
    if (projectFilter) {
      const q = projectFilter.toLowerCase();
      list = list.filter((p) => p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q));
    }
    return list;
  }, [projects, projectStatusFilter, projectEnvFilter, projectFilter]);

  const projectStats = useMemo(
    () => ({
      total: projects.length,
      active: projects.filter((p) => p.status === 'active').length,
      paused: projects.filter((p) => p.status === 'paused').length,
      archived: projects.filter((p) => p.status === 'archived').length,
    }),
    [projects],
  );

  const toggleProjectSelection = (id: string) => {
    setSelectedProjectIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleBulkArchive = async () => {
    for (const id of selectedProjectIds) {
      await updateEntity('projects', id, { status: 'archived' });
    }
    pushToast(`Archived ${selectedProjectIds.size} project(s)`);
    setSelectedProjectIds(new Set());
  };

  const handleBulkDelete = async () => {
    for (const id of selectedProjectIds) {
      await deleteEntity('projects', id);
    }
    pushToast(`Deleted ${selectedProjectIds.size} project(s)`);
    setSelectedProjectIds(new Set());
  };

  const handleDuplicateProject = async (projectId: string) => {
    const project = projects.find((p) => p.id === projectId);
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
  };

  const navigate = useNavigate();

  const openProjectEditor = (projectId: string) => {
    // The project editor is a real route now; the id lives in the URL so
    // deep links and refreshes work.
    void navigate(`/projects/${projectId}`);
  };

  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
      <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-[var(--text-2)]">
          <Package size={16} /> Projects
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] p-0.5">
            <button
              className={`cursor-pointer rounded border-0 px-3 py-[5px] text-[12.5px] font-medium transition-colors ${projectTab === 'grid' ? 'bg-[var(--bg-4)] text-[var(--text-0)]' : 'text-[var(--text-2)]'}`}
              onClick={() => setProjectTab('grid')}
              title="Grid view"
            >
              <Grid3X3 size={14} />
            </button>
            <button
              className={`cursor-pointer rounded border-0 px-3 py-[5px] text-[12.5px] font-medium transition-colors ${projectTab === 'list' ? 'bg-[var(--bg-4)] text-[var(--text-0)]' : 'text-[var(--text-2)]'}`}
              onClick={() => setProjectTab('list')}
              title="List view"
            >
              <ListIcon size={14} />
            </button>
          </div>
          <button
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
            onClick={() => openDrawer('project')}
          >
            <Plus size={14} /> New project
          </button>
        </div>
      </div>
      <div className="flex flex-wrap gap-2 border-b border-[var(--border-c)] px-4 py-2">
        {[
          { key: 'all', label: `All (${projectStats.total})` },
          { key: 'active', label: `Active (${projectStats.active})`, cls: 'green' },
          { key: 'paused', label: `Paused (${projectStats.paused})`, cls: 'amber' },
          { key: 'archived', label: `Archived (${projectStats.archived})` },
        ].map((chip) => (
          <button
            key={chip.key}
            type="button"
            className={`inline-flex cursor-pointer items-center gap-[5px] rounded-xl border px-2 py-0.5 text-[11px] font-semibold ${projectStatusFilter === chip.key ? 'border-[rgba(59,130,246,0.2)] bg-[rgba(59,130,246,0.12)] text-[var(--blue)]' : chip.cls === 'green' ? 'border-[rgba(16,185,129,0.2)] bg-[rgba(16,185,129,0.12)] text-[var(--green)]' : chip.cls === 'amber' ? 'border-[rgba(245,158,11,0.2)] bg-[rgba(245,158,11,0.12)] text-[var(--amber)]' : 'border-[var(--border-c)] bg-[var(--bg-3)] text-[var(--text-1)]'}`}
            style={{ opacity: projectStatusFilter === chip.key || chip.key === 'all' ? 1 : 0.6 }}
            onClick={() => setProjectStatusFilter(chip.key)}
          >
            {chip.key !== 'all' && chip.key === 'active' ? (
              <CheckCircle size={10} />
            ) : chip.key === 'paused' ? (
              <PauseCircle size={10} />
            ) : chip.key === 'archived' ? (
              <Archive size={10} />
            ) : null}{' '}
            {chip.label}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-2 px-4 py-2">
        <Input
          placeholder="Search projects..."
          value={projectFilter}
          onChange={(e) => setProjectFilter(e.target.value)}
          className="flex-1"
        />
        <Select className="w-auto" value={projectEnvFilter} onChange={(e) => setProjectEnvFilter(e.target.value)}>
          <option value="all">All environments</option>
          <option value="local">Local</option>
          <option value="staging">Staging</option>
          <option value="production">Production</option>
        </Select>
      </div>
      {selectedProjectIds.size > 0 && (
        <div className="flex items-center gap-2 bg-[var(--bg-3)] px-4 py-2">
          <span className="text-xs text-[var(--text-2)]">{selectedProjectIds.size} selected</span>
          <button
            className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors"
            onClick={handleBulkArchive}
          >
            <Archive size={12} /> Archive
          </button>
          <button
            className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors text-[var(--red)]"
            onClick={handleBulkDelete}
          >
            <Trash2 size={12} /> Delete
          </button>
          <button
            className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
            onClick={() => setSelectedProjectIds(new Set())}
          >
            Clear
          </button>
        </div>
      )}
      <div className="p-4">
        {projects.length === 0 && (
          <div className="p-6 text-center text-[var(--text-2)]">
            <Package size={48} className="mb-3 opacity-20" />
            <p>No projects yet. Create one to organize workflows, agents, and files.</p>
            <button
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff] mt-3"
              onClick={() => openDrawer('project')}
            >
              <Plus size={14} /> New project
            </button>
          </div>
        )}
        {projectTab === 'grid' && visibleProjects.length > 0 && (
          <div className="grid grid-cols-3 gap-3.5 max-[1100px]:grid-cols-2 max-[700px]:grid-cols-1">
            {visibleProjects.map((project) => {
              const envCount = (project.nodes ?? []).filter((n) => n.type.startsWith('environment.')).length;
              const nodeCount = (project.nodes ?? []).length;
              return (
                <div
                  key={project.id}
                  className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors relative"
                >
                  <div className="p-4">
                    <div className="mb-2 flex items-start justify-between">
                      <div className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={selectedProjectIds.has(project.id)}
                          onChange={() => toggleProjectSelection(project.id)}
                        />
                        <Package size={20} className="text-[var(--accent)]" />
                      </div>
                      <span
                        className={`inline-flex items-center gap-[5px] rounded-xl border px-2 py-0.5 text-[11px] font-semibold ${project.status === 'active' ? 'border-[rgba(16,185,129,0.2)] bg-[rgba(16,185,129,0.12)] text-[var(--green)]' : project.status === 'paused' ? 'border-[rgba(245,158,11,0.2)] bg-[rgba(245,158,11,0.12)] text-[var(--amber)]' : 'border-[var(--border-c)] bg-[var(--bg-3)] text-[var(--text-1)]'}`}
                      >
                        {project.status}
                      </span>
                    </div>
                    {/* The checkbox above stays its own control; the rest of the card opens the editor. */}
                    <button
                      type="button"
                      className="block w-full cursor-pointer text-left"
                      onClick={() => openProjectEditor(project.id)}
                    >
                      <div className="mb-1 text-sm font-semibold">
                        {project.name}
                        {project.id === 'project-lofiaistudio' && (
                          <span className="ml-1.5 inline-block rounded bg-gradient-to-br from-[#6366f1] to-[#8b5cf6] px-1.5 py-px align-middle text-[9px] font-bold uppercase tracking-[0.5px] text-white">
                            Reference
                          </span>
                        )}
                      </div>
                      <div className="mb-2 text-[12.5px] leading-[1.35] text-[var(--text-2)]">
                        {project.description || 'No description.'}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <span className="inline-flex items-center gap-[5px] rounded-xl border px-2 py-0.5 text-[11px] font-semibold border-[rgba(59,130,246,0.2)] bg-[rgba(59,130,246,0.12)] text-[var(--blue)] text-[10.5px]">
                          {project.environment}
                        </span>
                        <span className="inline-flex items-center gap-[5px] rounded-xl border px-2 py-0.5 text-[11px] font-semibold text-[10.5px]">
                          {nodeCount} nodes
                        </span>
                        <span className="inline-flex items-center gap-[5px] rounded-xl border px-2 py-0.5 text-[11px] font-semibold text-[10.5px]">
                          {envCount} env{envCount !== 1 ? 's' : ''}
                        </span>
                        <span className="inline-flex items-center gap-[5px] rounded-xl border px-2 py-0.5 text-[11px] font-semibold text-[10.5px]">
                          {(project.members ?? []).length} member{(project.members ?? []).length !== 1 ? 's' : ''}
                        </span>
                      </div>
                    </button>
                  </div>
                  <div className="mt-1 flex gap-1 border-t border-[var(--border-c)] px-4 pb-3 pt-2">
                    <button
                      className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors flex-1"
                      onClick={() => openProjectEditor(project.id)}
                    >
                      Open editor
                    </button>
                    <button
                      className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
                      onClick={() => handleDuplicateProject(project.id)}
                      title="Duplicate"
                    >
                      Duplicate
                    </button>
                    <button
                      className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)] text-[var(--text-3)]"
                      onClick={async () => {
                        await updateEntity('projects', project.id, {
                          status: project.status === 'archived' ? 'active' : 'archived',
                        });
                        pushToast(project.status === 'archived' ? 'Project restored' : 'Project archived');
                      }}
                    >
                      {project.status === 'archived' ? <RefreshCw size={12} /> : <Archive size={12} />}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {projectTab === 'list' && visibleProjects.length > 0 && (
          <div className="flex flex-col">
            {visibleProjects.map((project) => {
              const envCount = (project.nodes ?? []).filter((n) => n.type.startsWith('environment.')).length;
              const nodeCount = (project.nodes ?? []).length;
              return (
                <div
                  key={project.id}
                  className="flex items-center gap-3 border-b border-[var(--border-c)] px-4 py-3 transition-colors last:border-b-0 hover:bg-[var(--bg-2)]"
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={selectedProjectIds.has(project.id)}
                      onChange={() => toggleProjectSelection(project.id)}
                    />
                  </div>
                  {/* The row carries a checkbox and its own actions, so the primary action wraps icon + text. */}
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left"
                    onClick={() => openProjectEditor(project.id)}
                  >
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-3)] text-[var(--text-1)] [&>svg]:h-4 [&>svg]:w-4">
                      <Package />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-[13.5px] font-semibold">
                        {project.name}
                        {project.id === 'project-lofiaistudio' && (
                          <span className="ml-1.5 inline-block rounded bg-gradient-to-br from-[#6366f1] to-[#8b5cf6] px-1.5 py-px align-middle text-[9px] font-bold uppercase tracking-[0.5px] text-white">
                            Reference
                          </span>
                        )}
                        <span
                          className={`inline-flex items-center gap-[5px] rounded-xl border px-2 py-0.5 text-[11px] font-semibold ${project.status === 'active' ? 'border-[rgba(16,185,129,0.2)] bg-[rgba(16,185,129,0.12)] text-[var(--green)]' : project.status === 'paused' ? 'border-[rgba(245,158,11,0.2)] bg-[rgba(245,158,11,0.12)] text-[var(--amber)]' : 'border-[var(--border-c)] bg-[var(--bg-3)] text-[var(--text-1)]'} ml-2`}
                        >
                          {project.status}
                        </span>
                        <span className="inline-flex items-center gap-[5px] rounded-xl border px-2 py-0.5 text-[11px] font-semibold border-[rgba(59,130,246,0.2)] bg-[rgba(59,130,246,0.12)] text-[var(--blue)] ml-1.5">
                          {project.environment}
                        </span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-2)]">
                        {project.description}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-2)]">
                        {nodeCount} node{nodeCount !== 1 ? 's' : ''} · {envCount} environment{envCount !== 1 ? 's' : ''}{' '}
                        · {(project.members ?? []).length} member{(project.members ?? []).length !== 1 ? 's' : ''} ·
                        retention {project.retentionDays}d
                      </div>
                    </div>
                  </button>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors"
                      onClick={() => openProjectEditor(project.id)}
                    >
                      Open editor
                    </button>
                    <button
                      className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
                      onClick={() => handleDuplicateProject(project.id)}
                      title="Duplicate"
                    >
                      Duplicate
                    </button>
                    <button
                      className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)] text-[var(--text-3)]"
                      onClick={async () => {
                        await updateEntity('projects', project.id, {
                          status: project.status === 'archived' ? 'active' : 'archived',
                        });
                        pushToast(project.status === 'archived' ? 'Project restored' : 'Project archived');
                      }}
                    >
                      {project.status === 'archived' ? <RefreshCw size={12} /> : <Archive size={12} />}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {visibleProjects.length === 0 && projects.length > 0 && (
          <div className="p-6 text-center text-[var(--text-2)]">No projects match your filters.</div>
        )}
      </div>
    </div>
  );
}
