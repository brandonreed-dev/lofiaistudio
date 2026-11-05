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
import { defined, isCloudProvider, resolveProjectId } from '@lofiaistudio/shared';
import { evaluateBranch, lookupTemplatePath, resolveTemplate, resolveTemplateDeep } from '@lofiaistudio/shared';
import { safeFetch } from '../../services/ssrfGuard.js';
import { v4 as uuidv4 } from 'uuid';
import { existsSync, mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import type { AdapterRegistry } from '../../adapters/index.js';
import type { CloudAdapterRegistry } from '../../adapters/cloud/index.js';
import {
  resolveImageModel,
  resolveSttModel,
  resolveTextModel,
  resolveTtsModel,
  resolveVideoModel,
} from './modelResolver.js';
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
  agentRepository,
  appSettingsRepository,
  inboxAccountRepository,
  projectRepository,
  skillRepository,
  workflowRepository,
  workflowResultRepository,
  workflowRunRepository,
} from '../../services/repositories/index.js';
import { runAgentTask } from '../../services/agents/agentTaskRunner.js';
import { emailSendService } from '../../services/email/index.js';

const log = createLogger('workflow-runner');

/**
 * How deep a `utility.subworkflow` may nest before the runner refuses.
 *
 * The node **awaits** the nested run — its point is composition, so its result has to be available to
 * the next node — which turns a cycle (A calls B, B calls A) into a hang rather than an error. The
 * depth travels in the run input under a reserved key, so no signature changes and a three-workflow
 * cycle is caught as surely as a two-workflow one.
 */
const MAX_SUBWORKFLOW_DEPTH = 5;
const SUBWORKFLOW_DEPTH_KEY = '__subworkflowDepth';

/**
 * Hard ceiling on a `logic.loop`'s iterations, whatever the node asks for.
 *
 * The editor offers 10 by default and lets you type up to 1000; this is the number the *runner* will not
 * exceed even then, because each iteration is a full nested run — with model calls in it — and a graph
 * that says "10 000" should hit a named limit rather than a wedged server.
 */
const MAX_LOOP_ITERATIONS = 200;

/**
 * The list a `logic.loop` should iterate, from whatever the node carries.
 *
 * Three shapes, because three are natural to author:
 *
 * 1. an **array** in config — each entry rendered (so `["{{n1.text}}", "fixed"]` works);
 * 2. a **template** that renders to a JSON array — the shape a previous node's output arrives in;
 * 3. a **template** that renders to lines — because a list typed by a human, or a model's answer, is
 *    usually one item per line and asking for JSON would be a worse experience than accepting both.
 *
 * A string that parses as JSON but is not an array is an **error**, not a one-item list: silently
 * looping once over an object is the kind of quiet wrongness this runner keeps removing.
 */
function resolveIterable(raw: unknown, context: Record<string, unknown>): { items: unknown[]; error?: string } {
  if (Array.isArray(raw)) {
    return { items: raw.map((entry) => resolveTemplateDeep(entry, context)) };
  }
  if (typeof raw !== 'string') return { items: [] };
  /**
   * A config that is **nothing but** one placeholder yields the value itself, not its string form.
   *
   * `iterable: '{{items}}'` is the natural way to say "the list the caller passed", and going through
   * `resolveTemplate` would stringify an array — `String(['a','b'])` is `"a,b"` — which then splits into
   * one item. Found by running the shipped `batch-summarise` workflow against a real array.
   */
  const whole = /^\{\{([^}]+)\}\}$/.exec(raw.trim());
  if (whole) {
    const value = lookupTemplatePath(context, whole[1] ?? '');
    if (Array.isArray(value)) return { items: value };
    if (value != null && typeof value !== 'string') return { items: [value] };
    if (typeof value === 'string') return splitIterable(value);
  }
  return splitIterable(resolveTemplate(raw, context));
}

/** A rendered list: a JSON array if it parses as one, otherwise one item per non-empty line. */
function splitIterable(rendered: string): { items: unknown[]; error?: string } {
  const text = rendered.trim();
  if (!text) return { items: [] };
  try {
    const parsed: unknown = JSON.parse(text);
    if (Array.isArray(parsed)) return { items: parsed };
    return { items: [], error: 'Iterable renders to JSON that is not an array' };
  } catch {
    return {
      items: text
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean),
    };
  }
}

/**
 * Does this node output say "nothing happened"?
 *
 * Every skip in this runner writes `{ skipped: true, reason }`, so one predicate answers the question
 * for all of them — and skip propagation (below) is what makes the flag load-bearing rather than
 * cosmetic.
 */
function isSkippedOutput(value: unknown): boolean {
  return Boolean(value) && typeof value === 'object' && (value as { skipped?: unknown }).skipped === true;
}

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
      // Copied at start, so history stays attributable after the workflow is re-scoped or deleted.
      projectId: resolveProjectId(workflow, projectRepository.list()),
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
      /** What each `logic.branch` decided, so the edges leaving it can be routed. */
      const branchDecisions: Record<string, boolean> = {};

      for (const nodeId of executionOrder) {
        const node = nodeMap.get(nodeId);
        if (!node) continue;
        /**
         * Skip propagation: a node whose every incoming edge is dead does not run.
         *
         * An output is **live** unless it says `skipped: true` — which is why every skip in this
         * runner writes that flag rather than omitting an output. An edge leaving a `logic.branch`
         * is dead when it disagrees with the branch's decision: a labelled edge (`'true'` /
         * `'false'`) is routed by its label, and an unlabelled one is the "then" path, so a graph
         * that predates branching keeps following the true arm.
         *
         * The join rule is "all incoming dead", which makes `logic.merge` a plain OR-join without
         * needing to exist in the loop at all. A root node (no incoming edges) always runs.
         */
        const incoming = workflow.edges.filter((edge) => edge.to === nodeId);
        if (incoming.length > 0) {
          const live = incoming.some((edge) => {
            if (isSkippedOutput(output[edge.from])) return false;
            const decision = branchDecisions[edge.from];
            if (decision === undefined) return true;
            const label = String(edge.label ?? 'true').toLowerCase();
            return label === (decision ? 'true' : 'false');
          });
          if (!live) {
            output[nodeId] = { skipped: true, reason: 'No live upstream path' };
            continue;
          }
        }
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
        } else if (node.type === 'model.audio.stt') {
          /**
           * Speech-to-text, the one silent node type that needed no new plumbing: the adapters already
           * transcribe (the Audio panel calls the same method), so the missing piece was a branch.
           *
           * The audio arrives as `config.audioData` — a data URL, exactly what `POST /audio/transcribe`
           * accepts and what a `model.audio.tts` node upstream produces — and it is **templated**, so a
           * voice-memo workflow can chain: speak, then transcribe `{{speak.audioFile}}`.
           */
          const match = await resolveSttModel(adapterRegistry, String(node.config.modelId ?? ''));
          if (!match || !match.adapter.isConnected()) {
            output[node.id] = { skipped: true, reason: 'No speech-to-text model available' };
            continue;
          }
          const rawAudio = node.config.audioData ?? runInput?.audioData;
          if (typeof rawAudio !== 'string' || rawAudio.length === 0) {
            output[node.id] = { skipped: true, reason: 'No audio to transcribe' };
            continue;
          }
          output[node.id] = await measureUsage(
            {
              modality: 'audio',
              operation: 'transcribe',
              source: 'workflow',
              modelId: match.model.id,
              runtime: match.model.runtime,
              units: 1,
            },
            () =>
              match.adapter.transcribe(match.model.id, resolveTemplate(rawAudio, runInput), {
                ...defined('language', typeof node.config.language === 'string' ? node.config.language : undefined),
                ...defined('translate', typeof node.config.translate === 'boolean' ? node.config.translate : undefined),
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
            // The run's own project, so a skill run and the workflow run that caused it agree.
            projectId: run.projectId ?? resolveProjectId(workflow, projectRepository.list()),
          };
          if (!skill || !skill.enabled) {
            // A skip, not a failure: nothing was attempted, so this must not count as a
            // run and must not drag the success rate down either. The *reason* stays in
            // the node output above, which is where a workflow problem belongs.
            recordSkillRun({ ...runOrigin, status: 'skipped' });
            output[node.id] = { skipped: true, reason: skill ? 'Skill disabled' : `Skill not found: ${skillId}` };
            continue;
          }
          // One rendered input map for all three execution types. A skill node's `input` is where a
          // workflow hands an upstream answer to a skill, so it is templated here rather than in each
          // arm: three copies of `resolveTemplateDeep` is how one of them ends up rendering.
          const nodeInput = resolveTemplateDeep((node.config.input ?? {}) as Record<string, unknown>, runInput);
          // Execute the skill based on its execution type
          if (skill.executionType === 'http' && skill.endpoint) {
            try {
              const { status, result } = await measureSkillRun(
                { ...runOrigin, httpStatus: (out: { status: number }) => out.status },
                () => executeHttpSkillRequest(skill, nodeInput, runInput),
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
              runWorkflow(wf, 'task', { ...nodeInput, ...(runInput ?? {}) }).catch((error) => {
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
              const outcome = await measureSkillRun(runOrigin, () => executeStudioSkill(skill, nodeInput));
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
        } else if (node.type === 'agent.ref') {
          /**
           * One agent turn, through the same runner the Agents panel's ▶ Run and a cron schedule use.
           *
           * That is the whole point of the node: an agent already knows its own model, system prompt and
           * the skills and workflows it is allowed to use, so a graph that needs judgement hands the work
           * to one instead of re-implementing a prompt. The run is recorded by `measureAgentRun` — one
           * row, one duration, one token count — with `trigger: 'workflow'` and this node as its origin,
           * so the Agents panel can say what asked.
           *
           * A missing agent, an agent with no model, and an unconnected model are all recorded on the
           * node: the graph finishing is a separate fact from the agent answering.
           */
          const agentId = String(node.config.agentId ?? '');
          const agent = agentRepository.list().find((candidate) => candidate.id === agentId);
          const prompt = resolveTemplate(String(node.config.prompt ?? ''), ctx).trim();
          if (!agent) {
            output[node.id] = { skipped: true, reason: `Agent not found: ${agentId}` };
          } else if (!prompt) {
            output[node.id] = { skipped: true, reason: 'No prompt configured' };
          } else {
            try {
              const result = await runAgentTask(
                { adapterRegistry },
                {
                  agent,
                  prompt,
                  trigger: 'workflow',
                  workflowId: workflow.id,
                  workflowRunId: run.id,
                  nodeId: node.id,
                },
              );
              output[node.id] = {
                agentId: agent.id,
                agentName: agent.name,
                reply: result.reply,
                runId: result.run.id,
                toolsEnabled: result.toolsEnabled,
              };
            } catch (error) {
              output[node.id] = { agentId: agent.id, error: error instanceof Error ? error.message : String(error) };
            }
          }
        } else if (node.type === 'logic.branch') {
          /**
           * Compares two rendered values and records the decision, which the edges then route on.
           *
           * The output carries both sides and the operator so the Output tab explains *why* a path was
           * taken — a branch that reports only `false` is the hardest node in a graph to debug.
           */
          const operator = String(node.config.operator ?? 'equals');
          const left = resolveTemplate(String(node.config.left ?? ''), ctx);
          const right = resolveTemplate(String(node.config.right ?? ''), ctx);
          const result = evaluateBranch(operator, left, right);
          branchDecisions[node.id] = result;
          output[node.id] = { result, operator, left, right };
        } else if (node.type === 'logic.transform') {
          // One rendered template in, one value out — the declarative stand-in for the
          // `(input) => …` expression this node's editor used to promise.
          output[node.id] = { value: resolveTemplate(String(node.config.template ?? ''), ctx) };
        } else if (node.type === 'logic.merge') {
          /**
           * The OR-join, recorded rather than computed.
           *
           * Skip propagation already let this node run because at least one incoming path was live, so
           * all it has to do is say which. `strategy` is kept in the output because a graph that names
           * one deserves to see it: the merge *behaviour* is the join rule, and every arm of a graph
           * still writes its own key in `output`.
           */
          output[node.id] = {
            merged: true,
            strategy: String(node.config.strategy ?? 'concat'),
            sources: workflow.edges
              .filter((edge) => edge.to === node.id && !isSkippedOutput(output[edge.from]))
              .map((edge) => edge.from),
          };
        } else if (node.type === 'logic.loop') {
          /**
           * A bounded map: run a **named body workflow** once per item.
           *
           * The honest shape for this runner. Iterating nodes drawn *downstream* of the loop would mean
           * re-running part of the graph inside its own execution loop — a second runner, not a node —
           * so the body is a workflow the node names, and each iteration is exactly the nested run
           * `utility.subworkflow` already performs and guards. What a body gets per iteration is
           * `{{item}}` and `{{index}}`.
           */
          const bodyId = String(node.config.workflowId ?? '');
          const body = workflowRepository.list().find((candidate) => candidate.id === bodyId);
          const { items, error: iterableError } = resolveIterable(node.config.iterable, ctx);
          const requested = Number(node.config.maxIterations ?? 10);
          const limit = Math.min(
            MAX_LOOP_ITERATIONS,
            Number.isFinite(requested) && requested >= 1 ? Math.floor(requested) : 10,
          );
          const depth = Number(runInput?.[SUBWORKFLOW_DEPTH_KEY] ?? 0) || 0;
          if (!body) {
            output[node.id] = {
              skipped: true,
              reason: `Workflow not found: ${bodyId} — a loop needs a body workflow to run per item`,
            };
          } else if (iterableError) {
            output[node.id] = { skipped: true, reason: iterableError };
          } else if (depth >= MAX_SUBWORKFLOW_DEPTH) {
            output[node.id] = {
              skipped: true,
              reason: `Subworkflow limit reached (${MAX_SUBWORKFLOW_DEPTH} deep) — is there a cycle?`,
            };
          } else {
            const slice = items.slice(0, limit);
            const results: Array<{ index: number; item: unknown; runId: string; status: WorkflowRun['status'] }> = [];
            for (const [index, item] of slice.entries()) {
              const bodyRun = await runWorkflow(body, 'task', {
                item,
                index,
                [SUBWORKFLOW_DEPTH_KEY]: depth + 1,
              });
              results.push({ index, item, runId: bodyRun.id, status: bodyRun.status });
            }
            // An empty list is a legitimate no-op, not a skip — it ran, zero times.
            output[node.id] = {
              iterations: results.length,
              truncated: items.length > results.length,
              results,
            };
          }
        } else if (node.type === 'utility.subworkflow') {
          /**
           * A nested run, awaited so the next node can use its result.
           *
           * The skill node's `workflow` arm fires and forgets (a skill is a side effect); this is the
           * opposite, and deliberately: `inputMapping` exists to feed a subworkflow, which only makes
           * sense if something downstream can read what came back. The depth guard above is the price.
           */
          const nestedId = String(node.config.workflowId ?? '');
          const nested = workflowRepository.list().find((w) => w.id === nestedId);
          const depth = Number(runInput?.[SUBWORKFLOW_DEPTH_KEY] ?? 0) || 0;
          if (!nested) {
            output[node.id] = { skipped: true, reason: `Workflow not found: ${nestedId}` };
          } else if (depth >= MAX_SUBWORKFLOW_DEPTH) {
            // Named, not silent: a cycle is a workflow bug the author has to see.
            output[node.id] = {
              skipped: true,
              reason: `Subworkflow limit reached (${MAX_SUBWORKFLOW_DEPTH} deep) — is there a cycle?`,
            };
          } else {
            const nestedRun = await runWorkflow(nested, 'task', {
              ...resolveTemplateDeep((node.config.inputMapping ?? {}) as Record<string, unknown>, runInput),
              [SUBWORKFLOW_DEPTH_KEY]: depth + 1,
            });
            // A failed child is recorded on the node, not raised: the graph finishing is a separate
            // fact from the child succeeding, the same rule every other node follows.
            output[node.id] = {
              workflowId: nestedId,
              runId: nestedRun.id,
              status: nestedRun.status,
              ...(nestedRun.error ? { error: nestedRun.error } : {}),
            };
          }
        } else if (node.type === 'utility.comment') {
          /**
           * A comment is documentation that happens to run.
           *
           * It records its rendered text instead of nothing, for two reasons: the Output tab then shows
           * what the author wrote rather than an empty node, and `{{c1.note}}` lets a note-to-self be
           * referenced like any other value.
           */
          output[node.id] = { note: resolveTemplate(String(node.config.text ?? ''), ctx) };
        } else if (node.type === 'utility.http') {
          /**
           * A plain guarded HTTP call — the `utility.http` node the inspector has always drawn.
           *
           * Three things make it worth having: the URL, headers and body are **templated**, so it can
           * post one node's answer to an API; it goes through `safeFetch`, the same SSRF guard every
           * HTTP skill uses (a workflow is imported content, so its URL is untrusted); and a refusal
           * lands on the node rather than failing the run.
           */
          const url = resolveTemplate(String(node.config.url ?? ''), runInput).trim();
          if (!url) {
            output[node.id] = { skipped: true, reason: 'No URL configured' };
            continue;
          }
          const method = ['GET', 'POST', 'PUT', 'DELETE'].includes(String(node.config.method))
            ? String(node.config.method)
            : 'GET';
          const headers = resolveTemplateDeep((node.config.headers ?? {}) as Record<string, string>, runInput);
          const init: RequestInit = { method, headers };
          if (method !== 'GET') {
            init.headers = { 'Content-Type': 'application/json', ...headers };
            init.body = JSON.stringify(resolveTemplateDeep(node.config.body ?? {}, runInput));
          }
          try {
            const response = await safeFetch(url, init);
            const text = await response.text();
            let body: unknown;
            try {
              body = JSON.parse(text);
            } catch {
              body = text;
            }
            output[node.id] = { status: response.status, body };
          } catch (error) {
            output[node.id] = { error: error instanceof Error ? error.message : String(error) };
          }
        } else if (node.type === 'output.note') {
          output[node.id] = { note: resolveTemplate(String(node.config.note ?? workflow.description), ctx) };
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
          const filename = resolveTemplate(
            String(node.config.filename ?? `workflow-${workflow.name}-${now()}.json`),
            ctx,
          );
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
        } else if (node.type === 'output.email') {
          /**
           * Mails the run's result through the account the Inbox already sends from.
           *
           * Delivery is the one thing here that leaves the machine, so the node is explicit about it:
           * no recipient is a **skip**, no connected account is a **skip that names the gap** (the
           * Inbox is where one is connected), and a transport failure is recorded on the node rather
           * than failing the run — the graph finishing and the mail arriving are separate facts.
           *
           * `accountId` is optional and not in the inspector: without it the first *connected*
           * account sends, which is the same rule password reset follows, so a workflow cannot send
           * from an account the Inbox has not verified.
           */
          const to = resolveTemplate(String(node.config.to ?? ''), ctx)
            .split(',')
            .map((entry) => entry.trim())
            .filter(Boolean);
          const accounts = inboxAccountRepository.list().filter((candidate) => candidate.status === 'connected');
          const wantedId = String(node.config.accountId ?? '');
          const account = wantedId ? accounts.find((candidate) => candidate.id === wantedId) : accounts[0];
          if (to.length === 0) {
            output[node.id] = { skipped: true, reason: 'No recipient configured' };
          } else if (!account) {
            output[node.id] = { skipped: true, reason: 'No connected mail account to send from' };
          } else {
            const result = await emailSendService.sendEmail(account, {
              accountId: account.id,
              to,
              subject: resolveTemplate(String(node.config.subject ?? `Workflow: ${workflow.name}`), ctx),
              body: resolveTemplate(String(node.config.body ?? ''), ctx),
            });
            output[node.id] = result.success
              ? { sent: true, to, accountId: account.id, messageId: result.messageId ?? null }
              : { error: result.error ?? 'Send failed', to };
          }
        } else if (node.type === 'output.database') {
          // Save results to the workflowResults collection
          const label = resolveTemplate(String(node.config.label ?? node.label), ctx);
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
