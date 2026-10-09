import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useCollection, useWorkflowRuns, runWorkflow, createEntity, updateEntity } from '@/lib/queries/collections';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import type { Workflow as WorkflowType, Skill, WorkflowNode, WorkflowEdge } from '@lofiaistudio/shared';
import { convertComfyUI, convertN8N } from '@lofiaistudio/shared';
import { ReactFlowProvider } from '@xyflow/react';
import type { Node, Edge } from '@xyflow/react';
import { Download, Plus, Upload } from 'lucide-react';
import { triggerDownload } from '@/components/ui/dialog';
import {
  type Tab,
  detectFormat,
  isOrchestrationWorkflow,
  workflowCategory,
  comfySkillName,
  comfySkillId,
  extractComfyClassTypes,
  createFluxImageWorkflow,
  flowToWorkflow,
  EXT_FORMAT_LABEL,
} from './workflowHelpers';
import { RunListWithPolling } from './WorkflowRunsView';
import { TriggersView } from './TriggersView';
import { VersionsView } from './VersionsView';
import { MarketplaceWorkflowsList, WorkflowCategoriesView, AllWorkflowsList } from './WorkflowListsView';
import { WorkflowEditorView } from './parts/WorkflowEditorView';
import { PalettePanel } from './parts/PalettePanel';
import { InspectorPanel } from './parts/InspectorPanel';
import { nodeTypes } from './palette';


export function WorkflowsPanel() {
  const { openDrawer, pushToast } = useOrchestrationStore();
  const { data: workflows = [] } = useCollection('workflows');
  const { data: workflowRuns = [] } = useWorkflowRuns();
  const { data: skills = [] } = useCollection('skills');
  const [tab, setTab] = useState<Tab>('editor');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState('All categories');
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const comfySkillCacheRef = useRef<Map<string, string>>(new Map());

  
  useEffect(() => {
    for (const skill of skills) {
      if (skill.category === 'ComfyUI') {
        comfySkillCacheRef.current.set(skill.name, skill.id);
      }
    }
  }, [skills]);

  const selected = workflows.find((w) => w.id === selectedId) ?? workflows[0] ?? null;
  const visibleWorkflows = useMemo(
    () => workflows.filter((workflow) => categoryFilter === 'All categories' || workflowCategory(workflow) === categoryFilter),
    [workflows, categoryFilter]
  );
  const workflowCategories = useMemo(
    () => ['All categories', ...Array.from(new Set(workflows.map(workflowCategory)))],
    [workflows]
  );
  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const workflow of workflows) {
      const category = workflowCategory(workflow);
      counts.set(category, (counts.get(category) ?? 0) + 1);
    }
    return counts;
  }, [workflows]);
  const marketplaceWorkflows = useMemo(
    () => [
      {
        id: 'mkt-flux-image-creation',
        name: 'Flux Image Creation',
        category: 'Image',
        description: 'Native image generation workflow with editable Flux-style prompt and dimensions.',
        nodeCount: 3,
      },
    ],
    []
  );

  // Export the current orchestration workflow as JSON
  const exportWorkflow = (wf: WorkflowType) => triggerDownload(`${wf.name}.json`, wf);

  // Save the current workflow from the editor
  const handleSave = useCallback(async (workflow: WorkflowType, flowNodes: Node[], flowEdges: Edge[]) => {
    setSaving(true);
    const updated = flowToWorkflow(workflow, flowNodes, flowEdges);
    try {
      await updateEntity('workflows', workflow.id, updated);
      pushToast('Workflow saved');
    } catch {
      pushToast('Failed to save workflow');
    }
    setSaving(false);
  }, [updateEntity, pushToast]);

  // Import JSON: orchestration format â†’ store, external format â†’ convert + store
  const ensureComfySkills = useCallback(async (classTypes: string[]) => {
    const skillIdsByName = new Map(skills.map((skill) => [skill.name, skill.id]));
    for (const [name, id] of comfySkillCacheRef.current.entries()) {
      if (!skillIdsByName.has(name)) skillIdsByName.set(name, id);
    }
    const skillIdsByClass = new Map<string, string>();

    for (const classType of classTypes) {
      const name = comfySkillName(classType);
      const existingId = skillIdsByName.get(name);
      if (existingId) {
        skillIdsByClass.set(classType, existingId);
        continue;
      }
      try {
        const created = await createEntity('skills', {
          id: comfySkillId(classType),
          name,
          category: 'ComfyUI',
          description: `Imported ComfyUI node class: ${classType}`,
          usedBy: 0,
          runs7d: 0,
          avgLatency: '-',
          cost: 'Free',
          enabled: true,
          executionType: 'internal',
          runInputDefaults: {},
          configSchema: {
            type: 'object',
            properties: {
              input: { type: 'object', description: 'ComfyUI node input values captured during import.' },
            },
          },
        } as Partial<Skill>);
        skillIdsByClass.set(classType, created.id);
        skillIdsByName.set(name, created.id);
        comfySkillCacheRef.current.set(name, created.id);
      } catch {
        pushToast(`Failed to create ComfyUI skill: ${name}`);
      }
    }

    return skillIdsByClass;
  }, [createEntity, pushToast, skills]);

  const importFiles = useCallback(async (files: FileList | null) => {
    if (!files) return;
    for (const file of Array.from(files)) {
      const text = await file.text().catch(() => null);
      if (!text) continue;
      let data: unknown;
      try { data = JSON.parse(text); } catch { pushToast(`Could not parse ${file.name}`); continue; }

      if (isOrchestrationWorkflow(data)) {
        const { id: _id, createdAt: _c, updatedAt: _u, ...payload } = data as WorkflowType;
        await createEntity('workflows', { ...payload, category: workflowCategory(payload) }).catch(() => pushToast(`Failed to import ${file.name}`));
        pushToast(`Imported workflow: ${payload.name ?? file.name}`);
      } else {
        const format = detectFormat(data);
        // Try to convert ComfyUI and n8n to native workflow format
        let converted: { nodes: WorkflowNode[]; edges: WorkflowEdge[] } | null = null;
        const nativeName = file.name.replace(/\.json$/i, '');

        if (format === 'comfyui') {
          converted = convertComfyUI(data as Record<string, unknown>, nativeName);
          if (converted && converted.nodes.length > 0) {
            const skillIdsByClass = await ensureComfySkills(extractComfyClassTypes(data as Record<string, unknown>));
            converted = {
              ...converted,
              nodes: converted.nodes.map((node) => {
                const classType = typeof node.config.originalClassType === 'string' ? node.config.originalClassType : '';
                const skillId = classType ? skillIdsByClass.get(classType) : undefined;
                if (node.type !== 'skill' || !skillId) return node;
                return {
                  ...node,
                  config: {
                    ...node.config,
                    skillId,
                    input: node.config.originalInputs ?? {},
                  },
                };
              }),
            };
          }
        } else if (format === 'n8n') {
          converted = convertN8N(data as Record<string, unknown>, nativeName);
        }

        if (converted && converted.nodes.length > 0) {
          // Save as native workflow so it can be edited in the graph editor
          await createEntity('workflows', {
            name: nativeName,
            description: `Converted from ${EXT_FORMAT_LABEL[format]}`,
            project: format === 'comfyui' ? 'ComfyUI' : '',
            category: format === 'comfyui' ? 'ComfyUI' : 'Imported',
            enabled: true,
            nodes: converted.nodes,
            edges: converted.edges,
          }).catch(() => pushToast(`Failed to convert ${file.name}`));
          pushToast(`Converted ${EXT_FORMAT_LABEL[format]} â†’ editable workflow: ${nativeName}`);
        } else {
          pushToast(`Failed to convert ${file.name}; read-only JSON imports are discarded`);
        }

        setSelectedId(selectedId); // keep selection
        setTab('editor');
      }
    }
  }, [createEntity, ensureComfySkills, pushToast, selectedId]);

  const installMarketplaceWorkflow = useCallback(async (id: string) => {
    if (id !== 'mkt-flux-image-creation') return;
    try {
      const created = await createEntity('workflows', createFluxImageWorkflow());
      setSelectedId(created.id);
      setTab('editor');
      pushToast('Installed workflow: Flux Image Creation');
    } catch {
      pushToast('Failed to install Flux Image Creation');
    }
  }, [createEntity, pushToast]);

  const allCount = workflows.length;

  return (
    <div className="orch-view">
      <div className="orch-view-header">
        <div>
          <h1 className="orch-view-title">Workflows</h1>
          <p className="orch-view-subtitle">Visual node graphs that chain skills, models, and logic. ComfyUI-style for everything.</p>
        </div>
        <div className="orch-view-actions">
          {selected && tab === 'editor' && (
            <>
              <button className="orch-btn" onClick={() => exportWorkflow(selected)}><Download size={14} />Export</button>
            </>
          )}
          <button className="orch-btn" onClick={() => fileRef.current?.click()}><Upload size={14} />Import</button>
          <input
            ref={fileRef}
            type="file"
            accept=".json"
            multiple
            style={{ display: 'none' }}
            onChange={(e) => { importFiles(e.target.files); e.target.value = ''; }}
          />
          <button className="orch-btn primary" onClick={() => openDrawer('workflow')}><Plus />New workflow</button>
        </div>
      </div>

      <div className="orch-subtabs">
        <button className={`orch-subtab${tab === 'editor' ? ' active' : ''}`} onClick={() => setTab('editor')}>Editor</button>
        <button className={`orch-subtab${tab === 'all' ? ' active' : ''}`} onClick={() => setTab('all')}>All workflows <span className="count">{allCount}</span></button>
        <button className={`orch-subtab${tab === 'marketplace' ? ' active' : ''}`} onClick={() => setTab('marketplace')}>Marketplace</button>
        <button className={`orch-subtab${tab === 'categories' ? ' active' : ''}`} onClick={() => setTab('categories')}>Categories</button>
        <button className={`orch-subtab${tab === 'runs' ? ' active' : ''}`} onClick={() => setTab('runs')}>Runs <span className="count">{workflowRuns.length}</span></button>
        <button className={`orch-subtab${tab === 'triggers' ? ' active' : ''}`} onClick={() => setTab('triggers')}>Triggers</button>
        <button className={`orch-subtab${tab === 'versions' ? ' active' : ''}`} onClick={() => setTab('versions')}>Versions</button>
      </div>

      {tab === 'editor' && (
        selected
            ? <ReactFlowProvider>
                <WorkflowEditorView
                  workflow={selected}
                  workflows={workflows}
                  onRun={() => runWorkflow(selected.id)}
                  onSelect={setSelectedId}
                  onExport={() => exportWorkflow(selected)}
                  onSave={handleSave}
                  saving={saving}
                />
              </ReactFlowProvider>
            : <div className="orch-card" style={{ padding: 48, textAlign: 'center', color: 'var(--text-2)' }}>
                No workflow selected. Create a new one or import a JSON file.
              </div>
      )}
      {tab === 'all' && (
        <AllWorkflowsList
          workflows={visibleWorkflows}
          categoryFilter={categoryFilter}
          categories={workflowCategories}
          onCategoryChange={setCategoryFilter}
          onEdit={(id) => openDrawer('workflow', id)}
          onRun={runWorkflow}
          onExport={exportWorkflow}
          onImport={() => fileRef.current?.click()}
        />
      )}
      {tab === 'marketplace' && (
        <MarketplaceWorkflowsList workflows={marketplaceWorkflows} onInstall={installMarketplaceWorkflow} />
      )}
      {tab === 'categories' && (
        <WorkflowCategoriesView
          categoryCounts={categoryCounts}
          onSelect={(category) => {
            setCategoryFilter(category);
            setTab('all');
          }}
        />
      )}
      {tab === 'runs' && <RunListWithPolling />}
      {tab === 'triggers' && <TriggersView />}
      {tab === 'versions' && <VersionsView workflowId={selected.id} />}
    </div>
  );
}
