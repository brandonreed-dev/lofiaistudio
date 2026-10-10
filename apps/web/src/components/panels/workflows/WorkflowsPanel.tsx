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
    () =>
      workflows.filter(
        (workflow) => categoryFilter === 'All categories' || workflowCategory(workflow) === categoryFilter,
      ),
    [workflows, categoryFilter],
  );
  const workflowCategories = useMemo(
    () => ['All categories', ...Array.from(new Set(workflows.map(workflowCategory)))],
    [workflows],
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
    [],
  );

  // Export the current orchestration workflow as JSON
  const exportWorkflow = (wf: WorkflowType) => triggerDownload(`${wf.name}.json`, wf);

  // Save the current workflow from the editor
  const handleSave = useCallback(
    async (workflow: WorkflowType, flowNodes: Node[], flowEdges: Edge[]) => {
      setSaving(true);
      const updated = flowToWorkflow(workflow, flowNodes, flowEdges);
      try {
        await updateEntity('workflows', workflow.id, updated);
        pushToast('Workflow saved');
      } catch {
        pushToast('Failed to save workflow');
      }
      setSaving(false);
    },
    [updateEntity, pushToast],
  );

  // Import JSON: orchestration format → store, external format → convert + store
  const ensureComfySkills = useCallback(
    async (classTypes: string[]) => {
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
    },
    [createEntity, pushToast, skills],
  );

  const importFiles = useCallback(
    async (files: FileList | null) => {
      if (!files) return;
      for (const file of Array.from(files)) {
        const text = await file.text().catch(() => null);
        if (!text) continue;
        let data: unknown;
        try {
          data = JSON.parse(text);
        } catch {
          pushToast(`Could not parse ${file.name}`);
          continue;
        }

        if (isOrchestrationWorkflow(data)) {
          const { id: _id, createdAt: _c, updatedAt: _u, ...payload } = data as WorkflowType;
          await createEntity('workflows', { ...payload, category: workflowCategory(payload) }).catch(() =>
            pushToast(`Failed to import ${file.name}`),
          );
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
                  const classType =
                    typeof node.config.originalClassType === 'string' ? node.config.originalClassType : '';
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
            pushToast(`Converted ${EXT_FORMAT_LABEL[format]} → editable workflow: ${nativeName}`);
          } else {
            pushToast(`Failed to convert ${file.name}; read-only JSON imports are discarded`);
          }

          setSelectedId(selectedId); // keep selection
          setTab('editor');
        }
      }
    },
    [createEntity, ensureComfySkills, pushToast, selectedId],
  );

  const installMarketplaceWorkflow = useCallback(
    async (id: string) => {
      if (id !== 'mkt-flux-image-creation') return;
      try {
        const created = await createEntity('workflows', createFluxImageWorkflow());
        setSelectedId(created.id);
        setTab('editor');
        pushToast('Installed workflow: Flux Image Creation');
      } catch {
        pushToast('Failed to install Flux Image Creation');
      }
    },
    [createEntity, pushToast],
  );

  const allCount = workflows.length;

  return (
    <div className="mx-auto max-w-[1600px] px-7 pb-12 pt-6">
      <div className="mb-[22px] flex items-start justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-bold tracking-[-0.015em]">Workflows</h1>
          <p className="mt-0.5 text-[13.5px] text-[var(--text-2)]">
            Visual node graphs that chain skills, models, and logic. ComfyUI-style for everything.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {selected && tab === 'editor' && (
            <>
              <button
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors"
                onClick={() => exportWorkflow(selected)}
              >
                <Download size={14} />
                Export
              </button>
            </>
          )}
          <button
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors"
            onClick={() => fileRef.current?.click()}
          >
            <Upload size={14} />
            Import
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".json"
            multiple
            className="hidden"
            onChange={(e) => {
              importFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <button
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
            onClick={() => openDrawer('workflow')}
          >
            <Plus />
            New workflow
          </button>
        </div>
      </div>

      <div className="mb-5 flex gap-0.5 border-b border-[var(--border-c)]">
        <button
          className={
            tab === 'editor'
              ? '-mb-px flex cursor-pointer items-center gap-1.5 whitespace-nowrap border-x-0 border-t-0 border-b-2 border-[var(--accent)] bg-transparent px-3.5 py-2.5 text-[13px] font-medium text-[var(--text-0)] transition-colors'
              : '-mb-px flex cursor-pointer items-center gap-1.5 whitespace-nowrap border-x-0 border-t-0 border-b-2 border-transparent bg-transparent px-3.5 py-2.5 text-[13px] font-medium text-[var(--text-2)] transition-colors hover:text-[var(--text-0)]'
          }
          onClick={() => setTab('editor')}
        >
          Editor
        </button>
        <button
          className={
            tab === 'all'
              ? '-mb-px flex cursor-pointer items-center gap-1.5 whitespace-nowrap border-x-0 border-t-0 border-b-2 border-[var(--accent)] bg-transparent px-3.5 py-2.5 text-[13px] font-medium text-[var(--text-0)] transition-colors'
              : '-mb-px flex cursor-pointer items-center gap-1.5 whitespace-nowrap border-x-0 border-t-0 border-b-2 border-transparent bg-transparent px-3.5 py-2.5 text-[13px] font-medium text-[var(--text-2)] transition-colors hover:text-[var(--text-0)]'
          }
          onClick={() => setTab('all')}
        >
          All workflows{' '}
          <span className="rounded-full bg-[var(--bg-3)] px-1.5 py-px text-[11px] font-semibold text-[var(--text-2)]">
            {allCount}
          </span>
        </button>
        <button
          className={
            tab === 'marketplace'
              ? '-mb-px flex cursor-pointer items-center gap-1.5 whitespace-nowrap border-x-0 border-t-0 border-b-2 border-[var(--accent)] bg-transparent px-3.5 py-2.5 text-[13px] font-medium text-[var(--text-0)] transition-colors'
              : '-mb-px flex cursor-pointer items-center gap-1.5 whitespace-nowrap border-x-0 border-t-0 border-b-2 border-transparent bg-transparent px-3.5 py-2.5 text-[13px] font-medium text-[var(--text-2)] transition-colors hover:text-[var(--text-0)]'
          }
          onClick={() => setTab('marketplace')}
        >
          Marketplace
        </button>
        <button
          className={
            tab === 'categories'
              ? '-mb-px flex cursor-pointer items-center gap-1.5 whitespace-nowrap border-x-0 border-t-0 border-b-2 border-[var(--accent)] bg-transparent px-3.5 py-2.5 text-[13px] font-medium text-[var(--text-0)] transition-colors'
              : '-mb-px flex cursor-pointer items-center gap-1.5 whitespace-nowrap border-x-0 border-t-0 border-b-2 border-transparent bg-transparent px-3.5 py-2.5 text-[13px] font-medium text-[var(--text-2)] transition-colors hover:text-[var(--text-0)]'
          }
          onClick={() => setTab('categories')}
        >
          Categories
        </button>
        <button
          className={
            tab === 'runs'
              ? '-mb-px flex cursor-pointer items-center gap-1.5 whitespace-nowrap border-x-0 border-t-0 border-b-2 border-[var(--accent)] bg-transparent px-3.5 py-2.5 text-[13px] font-medium text-[var(--text-0)] transition-colors'
              : '-mb-px flex cursor-pointer items-center gap-1.5 whitespace-nowrap border-x-0 border-t-0 border-b-2 border-transparent bg-transparent px-3.5 py-2.5 text-[13px] font-medium text-[var(--text-2)] transition-colors hover:text-[var(--text-0)]'
          }
          onClick={() => setTab('runs')}
        >
          Runs{' '}
          <span className="rounded-full bg-[var(--bg-3)] px-1.5 py-px text-[11px] font-semibold text-[var(--text-2)]">
            {workflowRuns.length}
          </span>
        </button>
        <button
          className={
            tab === 'triggers'
              ? '-mb-px flex cursor-pointer items-center gap-1.5 whitespace-nowrap border-x-0 border-t-0 border-b-2 border-[var(--accent)] bg-transparent px-3.5 py-2.5 text-[13px] font-medium text-[var(--text-0)] transition-colors'
              : '-mb-px flex cursor-pointer items-center gap-1.5 whitespace-nowrap border-x-0 border-t-0 border-b-2 border-transparent bg-transparent px-3.5 py-2.5 text-[13px] font-medium text-[var(--text-2)] transition-colors hover:text-[var(--text-0)]'
          }
          onClick={() => setTab('triggers')}
        >
          Triggers
        </button>
        <button
          className={
            tab === 'versions'
              ? '-mb-px flex cursor-pointer items-center gap-1.5 whitespace-nowrap border-x-0 border-t-0 border-b-2 border-[var(--accent)] bg-transparent px-3.5 py-2.5 text-[13px] font-medium text-[var(--text-0)] transition-colors'
              : '-mb-px flex cursor-pointer items-center gap-1.5 whitespace-nowrap border-x-0 border-t-0 border-b-2 border-transparent bg-transparent px-3.5 py-2.5 text-[13px] font-medium text-[var(--text-2)] transition-colors hover:text-[var(--text-0)]'
          }
          onClick={() => setTab('versions')}
        >
          Versions
        </button>
      </div>

      {tab === 'editor' &&
        (selected ? (
          <ReactFlowProvider>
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
        ) : (
          <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors p-12 text-center text-[var(--text-2)]">
            No workflow selected. Create a new one or import a JSON file.
          </div>
        ))}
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
      {tab === 'versions' && selected && <VersionsView workflowId={selected.id} />}
    </div>
  );
}
