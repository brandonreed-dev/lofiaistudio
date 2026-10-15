import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useCollection, useWorkflowRuns, runWorkflow, createEntity, updateEntity } from '@/lib/queries/collections';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { useWorkflowsStore } from '@/stores/workflowsStore';
import type { Workflow as WorkflowType, Skill, WorkflowNode, WorkflowEdge } from '@lofiaistudio/shared';
import { convertComfyUI, convertN8N } from '@lofiaistudio/shared';
import { ReactFlowProvider } from '@xyflow/react';
import type { Node, Edge } from '@xyflow/react';
import { triggerDownload } from '@/components/ui/dialog';
import {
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
import { lastRunByWorkflow } from './workflowEditorHelpers';
import { RunListWithPolling } from './WorkflowRunsView';
import { TriggersView } from './TriggersView';
import { VersionsView } from './VersionsView';
import { MarketplaceWorkflowsList, WorkflowCategoriesView } from './WorkflowListsView';
import { WorkflowHeader } from './parts/WorkflowHeader';
import { WorkflowCardsView } from './parts/WorkflowCardsView';
import { WorkflowEditorTab } from './parts/editor/WorkflowEditorTab';

/**
 * Workflows panel root.
 *
 * Deliberately thin (see `docs/panel-refactor-pattern.md`): the header, the
 * editor (toolbar, canvas, inspector, execution log), the card grid, Runs,
 * Triggers and Versions each read what they need themselves. Only genuinely
 * cross-component state stays here — the active tab, the open workflow and the
 * category filter (all in `workflowsStore`) — plus the import/export actions,
 * which are the one thing that has to talk to the panel's file input.
 */
export function WorkflowsPanel() {
  const { openDrawer, pushToast } = useOrchestrationStore();
  const tab = useWorkflowsStore((state) => state.tab);
  const setTab = useWorkflowsStore((state) => state.setTab);
  const selectedWorkflowId = useWorkflowsStore((state) => state.selectedWorkflowId);
  const setSelectedWorkflowId = useWorkflowsStore((state) => state.setSelectedWorkflowId);
  const openWorkflow = useWorkflowsStore((state) => state.openWorkflow);
  const categoryFilter = useWorkflowsStore((state) => state.categoryFilter);
  const setCategoryFilter = useWorkflowsStore((state) => state.setCategoryFilter);

  const { data: workflows = [] } = useCollection('workflows');
  const { data: workflowRuns = [] } = useWorkflowRuns();
  const { data: skills = [] } = useCollection('skills');
  const fileRef = useRef<HTMLInputElement>(null);
  const comfySkillCacheRef = useRef<Map<string, string>>(new Map());

  useEffect(() => {
    for (const skill of skills) {
      if (skill.category === 'ComfyUI') {
        comfySkillCacheRef.current.set(skill.name, skill.id);
      }
    }
  }, [skills]);

  const selected = workflows.find((workflow) => workflow.id === selectedWorkflowId) ?? workflows[0] ?? null;
  const latestRuns = useMemo(() => lastRunByWorkflow(workflowRuns), [workflowRuns]);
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

  /** Export a workflow as JSON. */
  const exportWorkflow = (workflow: WorkflowType) => triggerDownload(`${workflow.name}.json`, workflow);

  /** Save the editor's canvas back to the workflow. */
  const handleSave = useCallback(
    async (workflow: WorkflowType, flowNodes: Node[], flowEdges: Edge[]) => {
      const updated = flowToWorkflow(workflow, flowNodes, flowEdges);
      try {
        await updateEntity('workflows', workflow.id, updated);
        pushToast('Workflow saved');
      } catch {
        pushToast('Failed to save workflow');
        throw new Error('save failed');
      }
    },
    [pushToast],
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
    [pushToast, skills],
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

          setTab('editor');
        }
      }
    },
    [ensureComfySkills, pushToast, setTab],
  );

  const installMarketplaceWorkflow = useCallback(
    async (id: string) => {
      if (id !== 'mkt-flux-image-creation') return;
      try {
        const created = await createEntity('workflows', createFluxImageWorkflow());
        setSelectedWorkflowId(created.id);
        setTab('editor');
        pushToast('Installed workflow: Flux Image Creation');
      } catch {
        pushToast('Failed to install Flux Image Creation');
      }
    },
    [pushToast, setSelectedWorkflowId, setTab],
  );

  return (
    <div className="mx-auto max-w-[1600px] px-7 pb-12 pt-6">
      <WorkflowHeader
        canExport={Boolean(selected)}
        onExport={() => selected && exportWorkflow(selected)}
        onImport={() => fileRef.current?.click()}
        onNewWorkflow={() => openDrawer('workflow')}
      />
      <input
        ref={fileRef}
        type="file"
        accept=".json"
        multiple
        aria-label="Import workflow JSON"
        className="hidden"
        onChange={(event) => {
          void importFiles(event.target.files);
          event.target.value = '';
        }}
      />

      {tab === 'editor' &&
        (selected ? (
          <ReactFlowProvider>
            <WorkflowEditorTab
              key={selected.id}
              workflow={selected}
              latestRun={latestRuns.get(selected.id) ?? null}
              onSave={handleSave}
            />
          </ReactFlowProvider>
        ) : (
          <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] p-12 text-center text-[var(--text-2)]">
            No workflow selected. Create a new one or import a JSON file.
          </div>
        ))}

      {tab === 'all' && (
        <WorkflowCardsView
          workflows={visibleWorkflows}
          runs={workflowRuns}
          categoryFilter={categoryFilter}
          categories={workflowCategories}
          onCategoryChange={setCategoryFilter}
          onOpen={openWorkflow}
          onRun={(id) => void runWorkflow(id)}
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
