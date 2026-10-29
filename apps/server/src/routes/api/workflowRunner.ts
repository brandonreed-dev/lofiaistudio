import type {
  ActivityEvent,
  GenerationTokenUsage,
  RuntimeType,
  Workflow,
  WorkflowEdge,
  WorkflowNode,
  WorkflowResult,
  WorkflowRun,
} from '@lofiaistudio/shared';
import { defined, isCloudProvider } from '@lofiaistudio/shared';
import { resolveTemplate } from '@lofiaistudio/shared';
import { v4 as uuidv4 } from 'uuid';
import { existsSync, mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import type { AdapterRegistry } from '../../adapters/index.js';
import type { CloudAdapterRegistry } from '../../adapters/cloud/index.js';
import { resolveImageModel, resolveTextModel, resolveTtsModel, resolveVideoModel } from './modelResolver.js';
import { outputsDir } from '../../services/paths.js';
import { executeHttpSkillRequest } from '../../httpSkillExecutor.js';
import { estimateWorkflowCost } from '../../costEstimates.js';
import { measureUsage } from '../../services/usage/usageRecorder.js';
import { measureSkillRun, recordSkillRun } from '../../services/skills/skillRunRecorder.js';
import { executeStudioSkill } from '../../services/skills/studioSkillExecutor.js';
import { currentEventOrigin } from '../../services/jobs/eventLedger.js';
import { createLogger } from '../../services/logger.js';
import type { EmitJobEvent } from '../../services/jobs/jobEvents.js';
import {
  appSettingsRepository,
  skillRepository,
  workflowRepository,
  workflowResultRepository,
  workflowRunRepository,
} from '../../services/repositories/index.js';

const log = createLogger('workflow-runner');

type WorkflowRunnerHelpers = {
  now: () => string;
  addActivity: (
    event: Omit<ActivityEvent, 'id' | 'createdAt'> & Partial<Pick<ActivityEvent, 'id' | 'createdAt'>>,
  ) => ActivityEvent;
  /**
   * Hand a job event over. Absent for a caller that does not wire job events (a unit test), in which
   * case the emits below are no-ops.
   */
  emit?: EmitJobEvent;
};

export function createWorkflowServices(
  adapterRegistry: AdapterRegistry,
  helpers: WorkflowRunnerHelpers,
  cloudAdapterRegistry: CloudAdapterRegistry,
) {
  const { now, addActivity } = helpers;

  /**
   * The emit seam for this runner.
   *
   * Wrapped rather than called directly, because both call sites sit where a throw is expensive: the
   * completion emit is inside the `try`, so an exception there would mark a **completed** run as
   * failed. `emitJobEvent` already never rejects; this also contains a throwing test double.
   */
  const emitEvent: EmitJobEvent = async (event) => {
    try {
      return (await helpers.emit?.(event)) ?? [];
    } catch {
      return [];
    }
  };

  function buildContextMap(
    nodeId: string,
    workflow: Workflow,
    output: Record<string, unknown>,
    input?: Record<string, unknown>,
  ): Record<string, unknown> {
    const ctx: Record<string, unknown> = { ...input };
    // Find all incoming edges to this node
    const incomingEdges = workflow.edges.filter((e) => e.to === nodeId);
    for (const edge of incomingEdges) {
      const upstreamOutput = output[edge.from];
      if (upstreamOutput) {
        ctx[edge.from] = upstreamOutput;
        // Also flatten top-level keys into context for easy access
        if (typeof upstreamOutput === 'object' && upstreamOutput !== null) {
          for (const [k, v] of Object.entries(upstreamOutput as Record<string, unknown>)) {
            if (!(k in ctx)) {
              ctx[k] = v;
            }
          }
        }
      }
    }
    return ctx;
  }

  // Topological sort: returns node IDs in execution order based on edges
  function topologicalSort(nodes: WorkflowNode[], edges: WorkflowEdge[]): string[] {
    const inDegree: Record<string, number> = {};
    const adj: Record<string, string[]> = {};
    const allIds = new Set(nodes.map((n) => n.id));

    for (const id of allIds) {
      inDegree[id] = 0;
      adj[id] = [];
    }
    for (const edge of edges) {
      if (allIds.has(edge.from) && allIds.has(edge.to)) {
        adj[edge.from]?.push(edge.to);
        inDegree[edge.to] = (inDegree[edge.to] ?? 0) + 1;
      }
    }

    const queue: string[] = [];
    for (const id of allIds) {
      if (inDegree[id] === 0) queue.push(id);
    }

    const sorted: string[] = [];
    while (queue.length > 0) {
      const id = queue.shift()!;
      sorted.push(id);
      for (const neighbor of adj[id] ?? []) {
        inDegree[neighbor] = (inDegree[neighbor] ?? 0) - 1;
        if (inDegree[neighbor] === 0) queue.push(neighbor);
      }
    }

    // Append any nodes not reached (no edges) at the end
    for (const id of allIds) {
      if (!sorted.includes(id)) sorted.push(id);
    }

    return sorted;
  }

  const runWorkflow = async (
    workflow: Workflow,
    trigger: WorkflowRun['trigger'],
    input?: Record<string, unknown>,
  ): Promise<WorkflowRun> => {
    const run: WorkflowRun = {
      id: uuidv4(),
      workflowId: workflow.id,
      workflowName: workflow.name,
      status: 'running',
      trigger,
      startedAt: now(),
      ...defined('input', input),
      output: {},
    };
    workflowRunRepository.add(run);
    addActivity({
      type: 'workflow.run.started',
      title: 'Workflow started',
      message: `${workflow.name} started from ${trigger}.`,
      tone: 'cyan',
      status: 'info',
      trigger,
      entityType: 'workflow',
      entityId: workflow.id,
    });

    try {
      const output: Record<string, unknown> = {};
      const toasts: string[] = [];
      const executionOrder = topologicalSort(workflow.nodes, workflow.edges);
      const nodeMap = new Map(workflow.nodes.map((n) => [n.id, n]));

      for (const nodeId of executionOrder) {
        const node = nodeMap.get(nodeId);
        if (!node) continue;
        const ctx = buildContextMap(nodeId, workflow, output, input);
        const runInput = { ...input, ...ctx };

        /**
         * The text a node is about to send, with `{{nodeId.field}}` resolved.
         *
         * One helper for every model node, because the alternative — five copies of the same
         * fallback chain — is how the runner would drift. The chain itself is unchanged
         * (`node.config[key]`, then the run's own `[key]`, then the workflow description); what
         * is new is that the winner is *rendered against this node's upstream context*, which is
         * what lets a second model node consume the first one's answer:
         *
         *     { "prompt": "Translate to French: {{summary.text}}" }
         *
         * `key` is `'prompt'` for the `model.text` / `model.image` / `model.video` nodes and
         * `'text'` for `model.audio.tts`, matching the field each one has always read.
         */
        const promptText = (key: 'prompt' | 'text'): string =>
          resolveTemplate(String(node.config[key] ?? runInput?.[key] ?? workflow.description), runInput);

        if (node.type === 'model.text') {
          const cloudProvider = isCloudProvider(node.config.cloudProvider) ? node.config.cloudProvider : undefined;
          const cloudModel = typeof node.config.cloudModel === 'string' ? node.config.cloudModel : undefined;
          if (cloudProvider && cloudModel) {
            const cloudAdapter = cloudAdapterRegistry.get(cloudProvider);
            if (cloudAdapter) {
              const prompt = promptText('prompt');
              try {
                let reported: GenerationTokenUsage | undefined;
                const text = await measureUsage(
                  {
                    modality: 'text',
                    operation: 'completion',
                    source: 'workflow',
                    modelId: cloudModel,
                    runtime: cloudProvider,
                    tokens: () => reported,
                  },
                  () =>
                    cloudAdapter.complete(
                      cloudModel,
                      prompt,
                      {
                        temperature: Number(node.config.temperature ?? 0.7),
                        maxTokens: Number(node.config.maxTokens ?? 512),
                      },
                      undefined,
                      (usage) => {
                        reported = usage;
                      },
                    ),
                );
                output[node.id] = { text, provider: cloudProvider };
              } catch (error) {
                output[node.id] = {
                  error: error instanceof Error ? error.message : String(error),
                  provider: cloudProvider,
                };
              }
            } else {
              output[node.id] = { skipped: true, reason: `Cloud provider not configured: ${cloudProvider}` };
            }
          } else {
            // Resolved through the shared resolver, so any connected text runtime can
            // serve a workflow node — not just Ollama (the built-in llama.cpp engine
            // was previously unreachable here).
            const match = await resolveTextModel(adapterRegistry, String(node.config.modelId ?? ''));
            if (!match || !match.adapter.isConnected()) {
              output[node.id] = { skipped: true, reason: 'No text model available' };
              continue;
            }
            const prompt = promptText('prompt');
            let reported: GenerationTokenUsage | undefined;
            const text = await measureUsage(
              {
                modality: 'text',
                operation: 'completion',
                source: 'workflow',
                modelId: match.model.id,
                runtime: match.model.runtime,
                tokens: () => reported,
              },
              () =>
                match.adapter.complete(
                  match.model.id,
                  prompt,
                  {
                    temperature: Number(node.config.temperature ?? 0.7),
                    maxTokens: Number(node.config.maxTokens ?? 512),
                  },
                  undefined,
                  (usage) => {
                    reported = usage;
                  },
                ),
            );
            output[node.id] = { text };
          }
        } else if (node.type === 'model.image') {
          const cloudProvider = isCloudProvider(node.config.cloudProvider) ? node.config.cloudProvider : undefined;
          const cloudModel = typeof node.config.cloudModel === 'string' ? node.config.cloudModel : undefined;
          if (cloudProvider && cloudModel) {
            const cloudAdapter = cloudAdapterRegistry.get(cloudProvider);
            if (cloudAdapter && cloudAdapter.textToImage) {
              const prompt = promptText('prompt');
              try {
                const result = await measureUsage(
                  {
                    modality: 'image',
                    operation: 'text-to-image',
                    source: 'workflow',
                    modelId: cloudModel,
                    runtime: cloudProvider,
                    units: (value) => value.images.length,
                  },
                  () =>
                    cloudAdapter.textToImage!(cloudModel, prompt, null, {
                      steps: Number(node.config.steps ?? 20),
                      cfgScale: Number(node.config.cfgScale ?? 7.5),
                      width: Number(node.config.width ?? 1024),
                      height: Number(node.config.height ?? 1024),
                      batchSize: 1,
                    }),
                );
                output[node.id] = { ...result, provider: cloudProvider };
              } catch (error) {
                output[node.id] = {
                  error: error instanceof Error ? error.message : String(error),
                  provider: cloudProvider,
                };
              }
            } else {
              output[node.id] = {
                skipped: true,
                reason: `Cloud provider ${cloudProvider} does not support image generation`,
              };
            }
          } else {
            const match = await resolveImageModel(adapterRegistry, String(node.config.modelId ?? ''));
            if (!match || !match.adapter.isConnected()) {
              output[node.id] = { skipped: true, reason: 'No image model available' };
              continue;
            }
            const prompt = promptText('prompt');
            output[node.id] = await measureUsage(
              {
                modality: 'image',
                operation: 'text-to-image',
                source: 'workflow',
                modelId: match.model.id,
                runtime: match.model.runtime,
                units: (value) => value.images.length,
              },
              () =>
                match.adapter.textToImage(match.model.id, prompt, null, {
                  steps: Number(node.config.steps ?? 20),
                  cfgScale: Number(node.config.cfgScale ?? 7.5),
                  width: Number(node.config.width ?? 512),
                  height: Number(node.config.height ?? 512),
                  batchSize: 1,
                }),
            );
          }
        } else if (node.type === 'model.video') {
          const match = await getVideoModel(String(node.config.modelId ?? ''));
          if (!match || !match.adapter.isConnected()) {
            output[node.id] = { skipped: true, reason: 'Video model unavailable' };
            continue;
          }
          const prompt = promptText('prompt');
          output[node.id] = await measureUsage(
            {
              modality: 'video',
              operation: 'text-to-video',
              source: 'workflow',
              modelId: match.model.id,
              runtime: match.model.runtime,
              units: 1,
            },
            () =>
              match.adapter.textToVideo(
                match.model.id,
                prompt,
                {
                  frames: Number(node.config.frames ?? 16),
                  fps: Number(node.config.fps ?? 20),
                  steps: Number(node.config.steps ?? 15),
                  cfgScale: Number(node.config.cfgScale ?? 5),
                  width: Number(node.config.width ?? 768),
                  height: Number(node.config.height ?? 512),
                },
                typeof node.config.negativePrompt === 'string'
                  ? resolveTemplate(node.config.negativePrompt, runInput)
                  : null,
              ),
          );
        } else if (node.type === 'model.audio.tts') {
          // Any connected TTS model, not only the qwen3 wrapper: the transformers
          // engine serves TTS too, and a workflow should not skip because of it.
          const match = await resolveTtsModel(adapterRegistry, String(node.config.modelId ?? ''));
          if (!match || !match.adapter.isConnected()) {
            output[node.id] = { skipped: true, reason: 'No text-to-speech model available' };
            continue;
          }
          output[node.id] = await measureUsage(
            {
              modality: 'audio',
              operation: 'synthesize',
              source: 'workflow',
              modelId: match.model.id,
              runtime: match.model.runtime,
              units: 1,
            },
            () =>
              match.adapter.synthesize(match.model.id, promptText('text'), {
                outputFormat: 'wav',
                speed: 1,
              }),
          );
        } else if (node.type === 'skill') {
          const skillId = String(node.config.skillId ?? '');
          const skill = skillRepository.list().find((s) => s.id === skillId);
          /**
           * Provenance for the run log.
           *
           * Built before the branches so every outcome — executed, failed or skipped —
           * records the same shape, and so a workflow-triggered run can name the graph
           * and node it came from. `skillName` falls back to the configured id, because a
           * run must outlive the skill it names.
           */
          const runOrigin = {
            skillId,
            skillName: skill?.name ?? skillId,
            trigger: 'workflow' as const,
            workflowId: workflow.id,
            workflowRunId: run.id,
            nodeId: node.id,
          };
          if (!skill || !skill.enabled) {
            // A skip, not a failure: nothing was attempted, so this must not count as a
            // run and must not drag the success rate down either. The *reason* stays in
            // the node output above, which is where a workflow problem belongs.
            recordSkillRun({ ...runOrigin, status: 'skipped' });
            output[node.id] = { skipped: true, reason: skill ? 'Skill disabled' : `Skill not found: ${skillId}` };
            continue;
          }
          // Execute the skill based on its execution type
          if (skill.executionType === 'http' && skill.endpoint) {
            try {
              const { status, result } = await measureSkillRun(
                { ...runOrigin, httpStatus: (out: { status: number }) => out.status },
                () => executeHttpSkillRequest(skill, (node.config.input ?? {}) as Record<string, unknown>, runInput),
              );
              output[node.id] = { result, status };
            } catch (error) {
              output[node.id] = { error: error instanceof Error ? error.message : String(error) };
            }
          } else if (skill.executionType === 'workflow' && skill.workflowId) {
            const wf = workflowRepository.list().find((w) => w.id === skill.workflowId);
            if (wf) {
              // Fire and forget: the nested run records itself in `workflowRuns` and its duration
              // is its own. This node's skill run therefore records *that it fired* and no
              // duration — the same rule the panel's Test run and the agent tool call follow, so
              // one skill's average is never a mix of two different clocks.
              //
              // This arm is a last-resort guard: `runWorkflow` records a failed run and resolves
              // rather than rejecting, so a nested failure is visible in `workflowRuns` either
              // way. It is named here (and in `vitest.config.ts`) rather than left as a silent
              // swallow, because a rejection escaping it would otherwise be unhandled.
              runWorkflow(wf, 'task', { ...(node.config.input ?? {}), ...(runInput ?? {}) }).catch((error) => {
                log.warn(
                  `skill '${skill.name}' background workflow run failed: ${
                    error instanceof Error ? error.message : String(error)
                  }`,
                );
              });
              recordSkillRun({ ...runOrigin, status: 'completed' });
              output[node.id] = { triggered: skill.workflowId, note: 'Workflow triggered in background' };
            } else {
              recordSkillRun({ ...runOrigin, status: 'skipped' });
              output[node.id] = { skipped: true, reason: `Workflow not found: ${skill.workflowId}` };
            }
          } else if (skill.executionType === 'studio') {
            // In-process, so this node's skill run records a real duration — the only execution
            // path that can (`docs/skills.md`).
            try {
              const outcome = await measureSkillRun(runOrigin, () =>
                executeStudioSkill(skill, (node.config.input ?? {}) as Record<string, unknown>),
              );
              output[node.id] = { operation: outcome.operation, result: outcome.result };
            } catch (error) {
              output[node.id] = { error: error instanceof Error ? error.message : String(error) };
            }
          } else {
            // 'internal' or default: this runner has no executor for it. Recorded as a
            // skip rather than a completion, so the Skills panel's run figures do not
            // count work that never happened. The node output keeps its existing wording.
            recordSkillRun({ ...runOrigin, status: 'skipped' });
            output[node.id] = { skillName: skill.name, note: 'Skill executed' };
          }
        } else if (node.type === 'output.note') {
          output[node.id] = { note: node.config.note ?? workflow.description };
        } else if (node.type === 'output.toast') {
          // `{{nodeId.field}}` or `{{field}}` placeholders, resolved against this node's context.
          // The rule now lives in `resolveTemplate` (shared with every model node's prompt), so a
          // toast and a prompt cannot disagree about what an unresolvable placeholder means.
          const message = resolveTemplate(String(node.config.message ?? 'Workflow task completed.'), ctx);
          output[node.id] = { toast: message };
        } else if (node.type === 'output.file') {
          // Save output to a file on disk
          const settings = appSettingsRepository.get();
          // Falls back to the single source of truth for the outputs directory.
          // (This used to call `require('os')`, which is not defined in an ESM
          // module, so the fallback threw instead of writing the file.)
          const outputDir = settings?.outputDir ?? outputsDir();
          const filename = String(node.config.filename ?? `workflow-${workflow.name}-${now()}.json`);
          const format = String(node.config.format ?? 'json');
          const data = node.config.dataSelector
            ? resolveDataSelector(String(node.config.dataSelector), ctx)
            : { runId: run.id, workflow: workflow.name, output, timestamp: now() };

          if (!existsSync(outputDir)) {
            mkdirSync(outputDir, { recursive: true });
          }
          const filePath = join(outputDir, filename.replace(/[^a-zA-Z0-9._-]/g, '_'));
          let content: string;
          if (format === 'csv') {
            // Simple CSV flattening
            const rows = Array.isArray(data) ? data : [data];
            const headers = new Set<string>();
            for (const row of rows) {
              if (typeof row === 'object' && row !== null) {
                for (const key of Object.keys(row as Record<string, unknown>)) {
                  headers.add(key);
                }
              }
            }
            const headerArr = Array.from(headers);
            const csvLines = [headerArr.join(',')];
            for (const row of rows) {
              if (typeof row === 'object' && row !== null) {
                const vals = headerArr.map((h) => {
                  const v = (row as Record<string, unknown>)[h];
                  const s = v != null ? String(v) : '';
                  return s.includes(',') || s.includes('"') ? `"${s.replace(/"/g, '""')}"` : s;
                });
                csvLines.push(vals.join(','));
              }
            }
            content = csvLines.join('\n');
          } else {
            content = JSON.stringify(data, null, 2);
          }
          writeFileSync(filePath, content, 'utf-8');
          output[node.id] = { filePath, format, filename, savedTo: filePath };
        } else if (node.type === 'output.database') {
          // Save results to the workflowResults collection
          const label = String(node.config.label ?? node.label);
          const data = node.config.dataSelector
            ? resolveDataSelector(String(node.config.dataSelector), ctx)
            : { runId: run.id, workflow: workflow.name, output, timestamp: now() };

          const result: WorkflowResult = {
            id: uuidv4(),
            workflowId: workflow.id,
            workflowName: workflow.name,
            runId: run.id,
            label,
            data: data as Record<string, unknown>,
            createdAt: now(),
          };
          workflowResultRepository.add(result);
          output[node.id] = { saved: true, resultId: result.id, label };
        }
      }

      // Compute cost estimate if any cloud provider was used
      let totalEstimatedCost = 0;
      let costProvider = '';
      let costCurrency = '';
      for (const node of workflow.nodes) {
        const provider = typeof node.config.cloudProvider === 'string' ? node.config.cloudProvider : undefined;
        const cloudModel = typeof node.config.cloudModel === 'string' ? node.config.cloudModel : undefined;
        if (provider && cloudModel) {
          const nodeOutput = output[node.id];
          const estimate = estimateWorkflowCost(
            provider,
            cloudModel,
            node.type,
            nodeOutput && typeof nodeOutput === 'object' ? (nodeOutput as Record<string, unknown>) : undefined,
          );
          if (estimate) {
            totalEstimatedCost += estimate.estimatedCost;
            costProvider = estimate.provider;
            costCurrency = estimate.currency;
          }
        }
      }
      const costEstimate =
        totalEstimatedCost > 0
          ? { provider: costProvider, estimatedCost: totalEstimatedCost, currency: costCurrency }
          : undefined;

      const completed = workflowRunRepository.update(run.id, {
        status: 'completed',
        completedAt: now(),
        output,
        ...defined('toastMessages', toasts.length > 0 ? toasts : undefined),
        ...defined('costEstimate', costEstimate),
      });
      addActivity({
        type: 'workflow.run.completed',
        title: 'Workflow completed',
        message: toasts[toasts.length - 1] ?? `${workflow.name} completed successfully.`,
        tone: 'green',
        status: 'success',
        trigger,
        durationMs: Math.max(
          0,
          Date.parse(completed?.completedAt ?? new Date().toISOString()) - Date.parse(run.startedAt),
        ),
        entityType: 'workflow',
        entityId: workflow.id,
      });
      // A job listening for "a workflow run finishes" runs from here. `void`, because starting a job
      // is not part of this run's outcome — the row is already written, and the emit cannot throw.
      void emitEvent({
        type: 'workflow.run.completed',
        payload: { runId: run.id, workflowId: workflow.id, workflowName: workflow.name, trigger },
        origin: currentEventOrigin(),
      });
      return (
        completed ?? {
          ...run,
          status: 'completed',
          completedAt: now(),
          output,
          ...defined('toastMessages', toasts.length > 0 ? toasts : undefined),
          ...defined('costEstimate', costEstimate),
        }
      );
    } catch (error) {
      const failed = workflowRunRepository.update(run.id, {
        status: 'failed',
        completedAt: now(),
        error: error instanceof Error ? error.message : String(error),
      });
      const failureMessage = error instanceof Error ? error.message : String(error);
      addActivity({
        type: 'workflow.run.failed',
        title: 'Workflow failed',
        message: `${workflow.name} failed: ${failureMessage}`,
        tone: 'red',
        status: 'error',
        trigger,
        durationMs: Math.max(
          0,
          Date.parse(failed?.completedAt ?? new Date().toISOString()) - Date.parse(run.startedAt),
        ),
        error: failureMessage,
        entityType: 'workflow',
        entityId: workflow.id,
      });
      // The event this whole subsystem exists for: "when a workflow run fails, run this". The run row
      // is already `failed` above, so a dispatched job reads the real outcome rather than a `running`
      // one. `currentEventOrigin()` is what lets the ledger refuse to fire the job that caused it.
      void emitEvent({
        type: 'workflow.run.failed',
        payload: {
          runId: run.id,
          workflowId: workflow.id,
          workflowName: workflow.name,
          trigger,
          error: failureMessage,
        },
        origin: currentEventOrigin(),
      });
      return failed ?? { ...run, status: 'failed', completedAt: now(), error: String(error) };
    }
  };

  // Resolve a dot-separated selector path (e.g. "node-abc.text") from a context object
  function resolveDataSelector(selector: string, ctx: Record<string, unknown>): unknown {
    if (!selector) return ctx;
    const parts = selector.split('.');
    let current: unknown = ctx;
    for (const part of parts) {
      if (current && typeof current === 'object') {
        current = (current as Record<string, unknown>)[part];
      } else {
        return undefined;
      }
    }
    return current;
  }

  // Exposed on the router context for callers that resolve their own models. Both
  // delegate to the shared resolver so the capability checks cannot drift from the
  // generation routes'.
  const getTtsModel = (modelId: string, runtime?: RuntimeType) => resolveTtsModel(adapterRegistry, modelId, runtime);

  const getVideoModel = (modelId: string, runtime?: RuntimeType) =>
    resolveVideoModel(adapterRegistry, modelId, runtime);

  return { runWorkflow, getTtsModel, getVideoModel };
}
