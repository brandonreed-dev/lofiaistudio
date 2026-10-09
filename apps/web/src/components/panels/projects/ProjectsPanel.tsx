import { useMemo, useState } from 'react';
import { createEntity } from '@/lib/queries/collections';
import { useCollection, useUsers, updateEntity, deleteEntity } from '@/lib/queries/collections';
import { Activity, Archive, CheckCircle, Globe, Grid3X3, List as ListIcon, Package, PauseCircle, Plus, RefreshCw, Trash2 } from 'lucide-react';

import { useNavigate } from 'react-router-dom';
import { useOrchestrationStore } from '@/stores/orchestrationStore';

export function ProjectsPanel() {


  const { openDrawer, pushToast } = useOrchestrationStore();
  const { data: projects = [] } = useCollection('projects');
  const { data: integrations = [] } = useCollection('integrations');
  const { data: users = [] } = useUsers();
  const { data: agents = [] } = useCollection('agents');
  const { data: workflows = [] } = useCollection('workflows');

  const [selectedProject, setSelectedProject] = useState<string>('all');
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
  
  const projectStats = useMemo(() => ({
    total: projects.length,
    active: projects.filter((p) => p.status === 'active').length,
    paused: projects.filter((p) => p.status === 'paused').length,
    archived: projects.filter((p) => p.status === 'archived').length,
  }), [projects]);

  
  const toggleProjectSelection = (id: string) => {
    setSelectedProjectIds((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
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
    <div className="orch-card">
          <div className="orch-card-header">
            <div className="orch-card-title"><Package size={16} /> Projects</div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <div className="orch-segmented">
                <button className={projectTab === 'grid' ? 'active' : ''} onClick={() => setProjectTab('grid')} title="Grid view"><Grid3X3 size={14} /></button>
                <button className={projectTab === 'list' ? 'active' : ''} onClick={() => setProjectTab('list')} title="List view"><ListIcon size={14} /></button>
              </div>
              <button className="orch-btn primary" onClick={() => openDrawer('project')}><Plus size={14} /> New project</button>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, padding: '8px 16px', borderBottom: '1px solid var(--border-c)', flexWrap: 'wrap' }}>
            {[{ key: 'all', label: `All (${projectStats.total})` }, { key: 'active', label: `Active (${projectStats.active})`, cls: 'green' }, { key: 'paused', label: `Paused (${projectStats.paused})`, cls: 'amber' }, { key: 'archived', label: `Archived (${projectStats.archived})` }].map((chip) => (
              <span key={chip.key} className={`orch-chip${projectStatusFilter === chip.key ? ' blue' : ''}${chip.cls ? ` ${chip.cls}` : ''}`} style={{ cursor: 'pointer', opacity: projectStatusFilter === chip.key || chip.key === 'all' ? 1 : 0.6 }} onClick={() => setProjectStatusFilter(chip.key)}>
                {chip.key !== 'all' && chip.key === 'active' ? <CheckCircle size={10} /> : chip.key === 'paused' ? <PauseCircle size={10} /> : chip.key === 'archived' ? <Archive size={10} /> : null} {chip.label}
              </span>
            ))}
          </div>
          <div className="orch-filter" style={{ padding: '8px 16px' }}>
            <input className="orch-input" placeholder="Search projects..." value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)} style={{ flex: 1 }} />
            <select className="orch-select" value={projectEnvFilter} onChange={(e) => setProjectEnvFilter(e.target.value)}>
              <option value="all">All environments</option>
              <option value="local">Local</option>
              <option value="staging">Staging</option>
              <option value="production">Production</option>
            </select>
          </div>
          {selectedProjectIds.size > 0 && (
            <div style={{ padding: '8px 16px', background: 'var(--bg-3)', display: 'flex', gap: 8, alignItems: 'center' }}>
              <span style={{ fontSize: 12, color: 'var(--text-2)' }}>{selectedProjectIds.size} selected</span>
              <button className="orch-btn xs" onClick={handleBulkArchive}><Archive size={12} /> Archive</button>
              <button className="orch-btn xs" style={{ color: 'var(--red)' }} onClick={handleBulkDelete}><Trash2 size={12} /> Delete</button>
              <button className="orch-btn xs ghost" onClick={() => setSelectedProjectIds(new Set())}>Clear</button>
            </div>
          )}
          <div className="orch-card-body">
            {projects.length === 0 && (
              <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-2)' }}>
                <Package size={48} style={{ opacity: 0.2, marginBottom: 12 }} />
                <p>No projects yet. Create one to organize workflows, agents, and files.</p>
                <button className="orch-btn primary" style={{ marginTop: 12 }} onClick={() => openDrawer('project')}><Plus size={14} /> New project</button>
              </div>
            )}
            {projectTab === 'grid' && visibleProjects.length > 0 && (
              <div className="orch-grid orch-grid-3">
                {visibleProjects.map((project) => {
                  const envCount = (project.nodes ?? []).filter((n) => n.type.startsWith('environment.')).length;
                  const nodeCount = (project.nodes ?? []).length;
                  return (
                    <div key={project.id} className="orch-card" style={{ position: 'relative' }}>
                      <div className="orch-card-body" style={{ cursor: 'pointer' }} onClick={() => openProjectEditor(project.id)}>
                        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 8 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <input type="checkbox" checked={selectedProjectIds.has(project.id)} onChange={(e) => { e.stopPropagation(); toggleProjectSelection(project.id); }} onClick={(e) => e.stopPropagation()} />
                            <Package size={20} style={{ color: 'var(--accent)' }} />
                          </div>
                          <span className={`orch-chip ${project.status === 'active' ? 'green' : project.status === 'paused' ? 'amber' : ''}`}>{project.status}</span>
                        </div>
                        <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 4 }}>
                          {project.name}
                          {project.id === 'project-lofiaistudio' && <span style={{ display: 'inline-block', fontSize: 9, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px', padding: '1px 6px', borderRadius: 4, background: 'linear-gradient(135deg, #6366f1, #8b5cf6)', color: '#fff', marginLeft: 6, verticalAlign: 'middle' }}>Reference</span>}
                        </div>
                        <div style={{ fontSize: 12.5, color: 'var(--text-2)', marginBottom: 8, lineHeight: 1.35 }}>{project.description || 'No description.'}</div>
                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                          <span className="orch-chip blue" style={{ fontSize: 10.5 }}>{project.environment}</span>
                          <span className="orch-chip" style={{ fontSize: 10.5 }}>{nodeCount} nodes</span>
                          <span className="orch-chip" style={{ fontSize: 10.5 }}>{envCount} env{envCount !== 1 ? 's' : ''}</span>
                          <span className="orch-chip" style={{ fontSize: 10.5 }}>{(project.members ?? []).length} member{(project.members ?? []).length !== 1 ? 's' : ''}</span>
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 4, padding: '0 16px 12px', borderTop: '1px solid var(--border-c)', paddingTop: 8, marginTop: 4 }}>
                        <button className="orch-btn xs" style={{ flex: 1 }} onClick={() => openProjectEditor(project.id)}>Open editor</button>
                        <button className="orch-btn xs ghost" onClick={() => handleDuplicateProject(project.id)} title="Duplicate">Duplicate</button>
                        <button className="orch-btn xs ghost" style={{ color: 'var(--text-3)' }} onClick={async () => { await updateEntity('projects', project.id, { status: project.status === 'archived' ? 'active' : 'archived' }); pushToast(project.status === 'archived' ? 'Project restored' : 'Project archived'); }}>{project.status === 'archived' ? <RefreshCw size={12} /> : <Archive size={12} />}</button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            {projectTab === 'list' && visibleProjects.length > 0 && (
              <div className="orch-list">
                {visibleProjects.map((project) => {
                  const envCount = (project.nodes ?? []).filter((n) => n.type.startsWith('environment.')).length;
                  const nodeCount = (project.nodes ?? []).length;
                  return (
                    <div key={project.id} className="orch-row" style={{ cursor: 'pointer' }} onClick={() => openProjectEditor(project.id)}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }} onClick={(e) => e.stopPropagation()}>
                        <input type="checkbox" checked={selectedProjectIds.has(project.id)} onChange={() => toggleProjectSelection(project.id)} />
                      </div>
                      <div className="orch-row-icon"><Package /></div>
                      <div className="orch-row-main">
                        <div className="orch-row-title">
                          {project.name}
                          {project.id === 'project-lofiaistudio' && <span style={{ display: 'inline-block', fontSize: 9, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px', padding: '1px 6px', borderRadius: 4, background: 'linear-gradient(135deg, #6366f1, #8b5cf6)', color: '#fff', marginLeft: 6, verticalAlign: 'middle' }}>Reference</span>}
                          <span className={`orch-chip ${project.status === 'active' ? 'green' : project.status === 'paused' ? 'amber' : ''}`} style={{ marginLeft: 8 }}>{project.status}</span>
                          <span className="orch-chip blue" style={{ marginLeft: 6 }}>{project.environment}</span>
                        </div>
                        <div className="orch-row-sub">{project.description}</div>
                        <div className="orch-row-sub">{nodeCount} node{nodeCount !== 1 ? 's' : ''} · {envCount} environment{envCount !== 1 ? 's' : ''} · {(project.members ?? []).length} member{(project.members ?? []).length !== 1 ? 's' : ''} · retention {project.retentionDays}d</div>
                      </div>
                      <div className="orch-row-actions" style={{ display: 'flex', gap: '6px' }} onClick={(e) => e.stopPropagation()}>
                        <button className="orch-btn xs" onClick={() => openProjectEditor(project.id)}>Open editor</button>
                        <button className="orch-btn xs ghost" onClick={() => handleDuplicateProject(project.id)} title="Duplicate">Duplicate</button>
                        <button className="orch-btn xs ghost" style={{ color: 'var(--text-3)' }} onClick={async () => { await updateEntity('projects', project.id, { status: project.status === 'archived' ? 'active' : 'archived' }); pushToast(project.status === 'archived' ? 'Project restored' : 'Project archived'); }}>{project.status === 'archived' ? <RefreshCw size={12} /> : <Archive size={12} />}</button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            {visibleProjects.length === 0 && projects.length > 0 && (
              <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-2)' }}>No projects match your filters.</div>
            )}
          </div>
        </div>
  );
}