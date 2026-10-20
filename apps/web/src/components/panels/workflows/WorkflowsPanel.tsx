import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useCollection, useWorkflowRuns, runWorkflow, createEntity, updateEntity } from '@/lib/queries/collections';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { useWorkflowsStore, type PendingWorkflowImport } from '@/stores/workflowsStore';
import type { Workflow as WorkflowType } from '@lofiaistudio/shared';
import { ReactFlowProvider } from '@xyflow/react';
import type { Node, Edge } from '@xyflow/react';
import { triggerDownload } from '@/components/ui/dialog';
import { importOutcomeMessage, importWorkflowJson } from '@/lib/services/workflowImport';
import { createFluxImageWorkflow, flowToWorkflow, workflowCategory } from './workflowHelpers';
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
  const fileRef = useRef<HTMLInputElement>(null);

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

  // Import JSON: orchestration format → store, external format → convert + store.
  // The conversion itself lives in `lib/services/workflowImport` so the Code panel's
  // "Import to Workflows" action runs the identical path.
  const importText = useCallback(
    async (text: string, name: string) => {
      const outcome = await importWorkflowJson(text, name);
      pushToast(importOutcomeMessage(outcome));
      if (outcome.kind !== 'failed') setTab('editor');
    },
    [pushToast, setTab],
  );

  const importFiles = useCallback(
    async (files: FileList | null) => {
      if (!files) return;
      for (const file of Array.from(files)) {
        const text = await file.text().catch(() => null);
        if (!text) continue;
        await importText(text, file.name);
      }
    },
    [importText],
  );

  /**
   * Consume a workflow JSON handed over by the Code panel.
   *
   * Guarded by a ref rather than by clearing the store first, because `importText` is
   * async: clearing on entry would let a re-render start a second import of the same
   * file while the first is still in flight.
   */
  const handledImportRef = useRef<PendingWorkflowImport | null>(null);
  const pendingImport = useWorkflowsStore((state) => state.pendingImport);
  const consumeImport = useWorkflowsStore((state) => state.consumeImport);
  useEffect(() => {
    if (!pendingImport || handledImportRef.current === pendingImport) return;
    handledImportRef.current = pendingImport;
    void importText(pendingImport.text, pendingImport.name).finally(consumeImport);
  }, [pendingImport, importText, consumeImport]);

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
