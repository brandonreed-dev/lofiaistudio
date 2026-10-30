import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { fileURLToPath } from 'url';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';

/**
 * The skill node dispatches through `executeHttpSkillRequest`, which makes a real
 * outbound HTTP call. Stubbed so the skill node's own branches -- which execution type,
 * whether the skill is enabled, and the usage counters it updates -- are what is tested.
 */
vi.mock('../../httpSkillExecutor.js', () => ({
  executeHttpSkillRequest: vi.fn(async () => ({ status: 200, result: { ok: true } })),
}));

/**
 * `utility.http` goes through `safeFetch`, the SSRF guard — which does real DNS lookups. Stubbed so
 * the node's own behaviour (rendering, method/body shaping, error handling) is what is tested, and so
 * the suite never reaches the network. The guard has its own tests.
 */
const guardMocks = vi.hoisted(() => ({ safeFetch: vi.fn() }));

vi.mock('../../services/ssrfGuard.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/ssrfGuard.js')>();
  return { ...actual, safeFetch: guardMocks.safeFetch };
});

/**
 * `output.email` sends through `emailSendService`, which opens a real SMTP connection. Stubbed so the
 * node's decisions (which account, which recipient, what happens when either is missing) are what is
 * tested. The sender has its own suite.
 */
const emailMocks = vi.hoisted(() => ({ sendEmail: vi.fn() }));

vi.mock('../../services/email/index.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/email/index.js')>();
  return { ...actual, emailSendService: { sendEmail: emailMocks.sendEmail } };
});

/**
 * `agent.ref` runs a whole agent task — model resolution and a tool loop — so the runner is stubbed
 * here. What is tested is the node's own decisions: which agent, what prompt, and how an unavailable
 * agent or model is reported.
 */
const agentMocks = vi.hoisted(() => ({ runAgentTask: vi.fn() }));

vi.mock('../../services/agents/agentTaskRunner.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/agents/agentTaskRunner.js')>();
  return { ...actual, runAgentTask: agentMocks.runAgentTask };
});

/**
 * Characterization tests for the workflow execution engine.
 *
 * `workflowRunner.ts` is the largest untested server module and is touched by
 * Steps 8 (route unification), 9 (single model resolution) and 11 (outputs).
 * These tests pin the observable behavior those steps must preserve:
 *
 *  - the run lifecycle (`running` -> `completed`/`failed`) and its persisted
 *    `workflowRuns` record,
 *  - topological execution order and `{{node.field}}` context templating,
 *  - the "skipped" result shapes for unavailable runtimes / missing skills,
 *  - `output.database` persistence into `workflowResults`,
 *  - and the `getAudioModel`/`getVideoModel` delegation (including the fact that
 *    they apply **no** modality filtering today — Step 9 replaces them with the
 *    strict resolvers in `modelResolver.ts`).
 *
 * NOTE: `output.file` with no configured `outputDir` falls back to
 * `require('os').homedir()`, and `require` is undefined in ESM, so that branch
 * throws (Step 8/11 cleanup). It is deliberately not exercised: if `require`
 * ever resolved, the test would write into the real `~/.lofiaistudio/outputs`.
 * Every test below configures `outputDir`.
 */

const configDir = mkdtempSync(join(tmpdir(), 'lofiai-wfrunner-'));
process.env.LOFIAISTUDIO_CONFIG_DIR = configDir;

const { createWorkflowServices } = await import('./workflowRunner.js');
const { dbOperations } = await import('../../db/index.js');
const { makeFakeTextAdapter, makeFakeAdapterRegistry } = await import('../../test-utils/sharedTestLoaders.js');
const { CloudAdapterRegistry } = await import('../../adapters/cloud/index.js');

type Row = Record<string, unknown>;

/** Registry stub with no adapters at all — every lookup misses. */
const emptyRegistry = () => ({ get: () => undefined, getAll: () => [], findModel: async () => undefined });

function makeServices(
  registry: unknown = makeFakeAdapterRegistry(makeFakeTextAdapter()),
  cloudRegistry: InstanceType<typeof CloudAdapterRegistry> = new CloudAdapterRegistry(),
  emit?: (event: never) => unknown,
) {
  const activities: Row[] = [];
  const now = () => new Date().toISOString();
  const services = createWorkflowServices(
    registry as never,
    {
      now,
      addActivity: (event: never) => {
        const activity = { id: `act-${activities.length + 1}`, createdAt: now(), ...(event as Row) };
        activities.push(activity);
        dbOperations.addToCollection('activity', activity);
        return activity as never;
      },
      ...(emit ? { emit: emit as never } : {}),
    },
    cloudRegistry,
  );
  return { services, activities };
}

/** An adapter that answers every generation modality the runner can dispatch to. */
function makeMediaAdapter() {
  return {
    type: 'comfyui',
    endpoint: 'http://localhost:8188',
    isConnected: () => true,
    getSupportedModalities: () => ['image', 'video', 'audio'],
    textToImage: async (id: string, prompt: string) => ({ images: [`${id}:${prompt}`], seeds: [1] }),
    textToVideo: async (id: string, prompt: string) => ({ videoFile: `${id}:${prompt}`, frames: 16, duration: 1 }),
    synthesize: async (id: string, text: string) => ({ audioFile: `${id}:${text}`, duration: 1 }),
    transcribe: async (id: string, audioFile: string, params?: { language?: string }) => ({
      text: `${id}:${audioFile}:${params?.language ?? 'auto'}`,
      duration: 2,
    }),
    // `resolveSttModel` / `resolveTtsModel` enumerate the adapter's models when a node names none,
    // so a fixture without this fails the way a real adapter never does.
    getModels: async () => [
      { id: 'tts-kokoro', name: 'tts-kokoro', modality: 'audio', type: 'tts', runtime: 'comfyui', status: 'loaded' },
      { id: 'stt-whisper', name: 'stt-whisper', modality: 'audio', type: 'stt', runtime: 'comfyui', status: 'loaded' },
    ],
  } as never;
}

/**
 * Registry whose `findModel` reports the modality the caller asked for.
 *
 * The runner resolves per modality through `modelResolver`, so one adapter that answers
 * every kind is what lets a single fixture drive the image, video and audio nodes.
 */
function makeMediaRegistry(adapter: unknown = makeMediaAdapter()) {
  const isAudio = (id: string) => id.startsWith('tts') || id.startsWith('stt');
  const modalityOf = (id: string) => (id.startsWith('vid') ? 'video' : isAudio(id) ? 'audio' : 'image');
  return {
    get: () => adapter,
    getAll: () => [adapter],
    findModel: async (modelId: string) => ({
      adapter,
      model: {
        id: modelId,
        modality: modalityOf(modelId),
        runtime: 'comfyui',
        // `resolveTtsModel` / `resolveSttModel` are the two resolvers that filter on `model.type` as
        // well as modality -- image and video do not -- so an audio model has to declare which it is.
        ...(modelId.startsWith('tts') ? { type: 'tts' } : modelId.startsWith('stt') ? { type: 'stt' } : {}),
      },
    }),
  } as never;
}

/** A cloud registry with one adapter registered under the given provider id. */
function makeCloudRegistry(provider: string, adapter: Record<string, unknown>) {
  const registry = new CloudAdapterRegistry();
  registry.register({ provider, ...adapter } as never);
  return registry;
}

function makeWorkflow(id: string, nodes: Row[], edges: Row[] = []) {
  const stamp = new Date().toISOString();
  return {
    id,
    name: `Workflow ${id}`,
    description: 'Test workflow',
    project: 'Internal',
    category: 'General',
    enabled: true,
    nodes,
    edges,
    createdAt: stamp,
    updatedAt: stamp,
  };
}

const outputOf = (run: unknown) => (run as { output: Record<string, Record<string, unknown>> }).output;
const storedRun = (id: string) => dbOperations.getCollection<Row>('workflowRuns').find((r) => r.id === id);

describe('workflowRunner', () => {
  afterAll(async () => {
    await cleanupIsolatedStore(configDir);
  });

  describe('run lifecycle', () => {
    it('completes a run, accumulates node output and persists the run record', async () => {
      const { services, activities } = makeServices();
      const workflow = makeWorkflow('wf-note', [
        { id: 'n1', type: 'output.note', label: 'note', config: { note: 'hello world' } },
      ]);

      const run = await services.runWorkflow(workflow as never, 'manual');

      expect(run.status).toBe('completed');
      expect(outputOf(run)).toEqual({ n1: { note: 'hello world' } });
      expect(storedRun(run.id)?.status).toBe('completed');
      expect(activities.map((a) => a.type)).toEqual(['workflow.run.started', 'workflow.run.completed']);
    });

    it('marks the run failed and records the error when a node throws', async () => {
      const { services, activities } = makeServices();
      // Point outputDir at an existing *file* so the write cannot succeed.
      const fileAsDir = join(configDir, 'not-a-directory');
      writeFileSync(fileAsDir, 'x', 'utf-8');
      dbOperations.setSetting('app', { outputDir: fileAsDir });

      const workflow = makeWorkflow('wf-fail', [
        { id: 'f1', type: 'output.file', label: 'file', config: { filename: 'out.json' } },
      ]);

      const run = await services.runWorkflow(workflow as never, 'manual');

      expect(run.status).toBe('failed');
      expect(String(run.error)).toBeTruthy();
      expect(storedRun(run.id)?.status).toBe('failed');
      expect(activities.some((a) => a.type === 'workflow.run.failed')).toBe(true);
    });
  });

  describe('execution order and context', () => {
    it('runs nodes in topological order regardless of declaration order', async () => {
      const { services } = makeServices();
      const workflow = makeWorkflow(
        'wf-order',
        [
          { id: 'b', type: 'output.toast', label: 'toast', config: { message: 'Got: {{a.note}}' } },
          { id: 'a', type: 'output.note', label: 'note', config: { note: 'hello' } },
        ],
        [{ id: 'e1', from: 'a', to: 'b' }],
      );

      const run = await services.runWorkflow(workflow as never, 'manual');

      expect(run.status).toBe('completed');
      expect(outputOf(run).b).toEqual({ toast: 'Got: hello' });
    });

    it('preserves unresolvable {{placeholders}} verbatim', async () => {
      const { services } = makeServices();
      const workflow = makeWorkflow('wf-toast', [
        { id: 't1', type: 'output.toast', label: 'toast', config: { message: 'X {{nope.missing}} Y' } },
      ]);

      const run = await services.runWorkflow(workflow as never, 'manual');

      expect(outputOf(run).t1).toEqual({ toast: 'X {{nope.missing}} Y' });
    });

    it('renders an output.note from its upstream node', async () => {
      // A note is where a workflow records what it did, so it has to be able to quote a result.
      const { services } = makeServices();
      const workflow = makeWorkflow(
        'wf-note-template',
        [
          { id: 'a', type: 'output.note', label: 'note', config: { note: 'first' } },
          { id: 'b', type: 'output.note', label: 'note', config: { note: 'Saw: {{a.note}}' } },
        ],
        [{ id: 'e1', from: 'a', to: 'b' }],
      );

      const run = await services.runWorkflow(workflow as never, 'manual');

      expect(outputOf(run).b).toEqual({ note: 'Saw: first' });
    });

    it('persists output.database nodes into the workflowResults collection', async () => {
      const { services } = makeServices();
      const workflow = makeWorkflow('wf-db', [
        { id: 'd1', type: 'output.database', label: 'db', config: { label: 'Saved results' } },
      ]);

      const run = await services.runWorkflow(workflow as never, 'manual');

      expect(outputOf(run).d1).toMatchObject({ saved: true, label: 'Saved results' });
      expect(dbOperations.getCollection<Row>('workflowResults').some((r) => r.label === 'Saved results')).toBe(true);
    });
  });

  describe('skipped results for unavailable runtimes and missing entities', () => {
    it('skips model.text when no text model is available', async () => {
      const { services } = makeServices(emptyRegistry());
      const workflow = makeWorkflow('wf-text-skip', [{ id: 't1', type: 'model.text', label: 'llm', config: {} }]);

      const run = await services.runWorkflow(workflow as never, 'manual');

      expect(run.status).toBe('completed');
      expect(outputOf(run).t1).toEqual({
        skipped: true,
        reason: 'No text model available',
      });
    });

    it('skips a skill node whose skillId is not in the skills collection', async () => {
      const { services } = makeServices();
      const workflow = makeWorkflow('wf-skill-skip', [
        { id: 's1', type: 'skill', label: 'skill', config: { skillId: 'no-such-skill' } },
      ]);

      const run = await services.runWorkflow(workflow as never, 'manual');

      expect(outputOf(run).s1).toEqual({ skipped: true, reason: 'Skill not found: no-such-skill' });
    });

    it('completes a model.text node against a connected text adapter', async () => {
      const { services } = makeServices();
      const workflow = makeWorkflow('wf-text-ok', [{ id: 't1', type: 'model.text', label: 'llm', config: {} }]);

      const run = await services.runWorkflow(workflow as never, 'manual');

      // The fake adapter answers `completed: <prompt>`; with no prompt in the
      // node config or input, the workflow description is used.
      expect(outputOf(run).t1).toEqual({ text: 'completed: Test workflow' });
    });

    it('records the tokens a local text node reported', async () => {
      // The runner measures each text node, and the counts come from the adapter's own
      // listener rather than from a second read of the reply.
      const adapter = makeFakeTextAdapter();
      adapter.complete = async (
        id: string,
        prompt: string,
        _params?: unknown,
        _onToken?: unknown,
        onUsage?: (usage: unknown) => void,
      ) => {
        onUsage?.({ prompt: 5, completion: 7, total: 12 });
        return `completed: ${prompt}`;
      };
      const { services } = makeServices(makeFakeAdapterRegistry(adapter));
      const workflow = makeWorkflow('wf-text-usage', [{ id: 't1', type: 'model.text', label: 'llm', config: {} }]);

      await services.runWorkflow(workflow as never, 'manual');

      expect(dbOperations.getCollection('usageEvents').at(-1)).toMatchObject({
        tokens: { prompt: 5, completion: 7, total: 12 },
      });
    });
  });

  describe('model resolution delegation', () => {
    it('resolves through the shared resolver, which checks the modality', async () => {
      const { services } = makeServices();

      // The registry's fake adapter serves text and image; neither may come back as an
      // audio or video model. The old helpers cast whatever `findModel` returned.
      expect(await services.getTtsModel('fake-text-model')).toBeUndefined();
      expect(await services.getVideoModel('fake-image-model')).toBeUndefined();
    });

    it('returns undefined when the registry cannot resolve the model', async () => {
      const { services } = makeServices(emptyRegistry());

      expect(await services.getTtsModel('nope')).toBeUndefined();
      expect(await services.getVideoModel('nope')).toBeUndefined();
    });
  });

  describe('media nodes', () => {
    it('runs a model.image node against a connected image runtime', async () => {
      const { services } = makeServices(makeMediaRegistry());
      const workflow = makeWorkflow('wf-image', [
        { id: 'i1', type: 'model.image', label: 'img', config: { modelId: 'img', prompt: 'a fox' } },
      ]);

      const run = await services.runWorkflow(workflow as never, 'manual');

      expect(outputOf(run).i1).toEqual({ images: ['img:a fox'], seeds: [1] });
    });

    it('skips a model.image node with no image runtime', async () => {
      const { services } = makeServices(emptyRegistry());
      const workflow = makeWorkflow('wf-image-skip', [{ id: 'i1', type: 'model.image', label: 'img', config: {} }]);

      expect(outputOf(await services.runWorkflow(workflow as never, 'manual')).i1).toEqual({
        skipped: true,
        reason: 'No image model available',
      });
    });

    it('runs a model.video node and passes the frame settings through', async () => {
      const { services } = makeServices(makeMediaRegistry());
      const workflow = makeWorkflow('wf-video', [
        { id: 'v1', type: 'model.video', label: 'vid', config: { modelId: 'vid', prompt: 'a kite' } },
      ]);

      const run = await services.runWorkflow(workflow as never, 'manual');

      expect(outputOf(run).v1).toMatchObject({ videoFile: 'vid:a kite', frames: 16 });
    });

    it('skips a model.video node with no video runtime', async () => {
      const { services } = makeServices(emptyRegistry());
      const workflow = makeWorkflow('wf-video-skip', [{ id: 'v1', type: 'model.video', label: 'vid', config: {} }]);

      expect(outputOf(await services.runWorkflow(workflow as never, 'manual')).v1).toEqual({
        skipped: true,
        reason: 'Video model unavailable',
      });
    });

    it('runs a model.audio.tts node', async () => {
      const { services } = makeServices(makeMediaRegistry());
      const workflow = makeWorkflow('wf-tts', [
        { id: 'a1', type: 'model.audio.tts', label: 'speak', config: { modelId: 'tts', text: 'hello' } },
      ]);

      const run = await services.runWorkflow(workflow as never, 'manual');

      expect(outputOf(run).a1).toMatchObject({ audioFile: 'tts:hello' });
    });

    it('skips a model.audio.tts node with no speech runtime', async () => {
      const { services } = makeServices(emptyRegistry());
      const workflow = makeWorkflow('wf-tts-skip', [{ id: 'a1', type: 'model.audio.tts', label: 'speak', config: {} }]);

      expect(outputOf(await services.runWorkflow(workflow as never, 'manual')).a1).toEqual({
        skipped: true,
        reason: 'No text-to-speech model available',
      });
    });

    it('transcribes an audio node and passes the language through', async () => {
      const { services } = makeServices(makeMediaRegistry());
      const workflow = makeWorkflow('wf-stt', [
        {
          id: 's1',
          type: 'model.audio.stt',
          label: 'transcribe',
          config: { modelId: 'stt-whisper', audioData: 'data:audio/wav;base64,AAAA', language: 'en' },
        },
      ]);

      expect(outputOf(await services.runWorkflow(workflow as never, 'manual')).s1).toEqual({
        text: 'stt-whisper:data:audio/wav;base64,AAAA:en',
        duration: 2,
      });
    });

    it('transcribes the audio a previous node produced, through a template', async () => {
      // The chain the node exists for: synthesize, then transcribe what came out.
      const { services } = makeServices(makeMediaRegistry());
      const workflow = makeWorkflow(
        'wf-voice-memo',
        [
          { id: 'a1', type: 'model.audio.tts', label: 'speak', config: { modelId: 'tts-kokoro', text: 'notes' } },
          { id: 's1', type: 'model.audio.stt', label: 'transcribe', config: { audioData: '{{a1.audioFile}}' } },
        ],
        [{ id: 'e1', from: 'a1', to: 's1' }],
      );

      const output = outputOf(await services.runWorkflow(workflow as never, 'manual'));

      expect(output.a1).toEqual({ audioFile: 'tts-kokoro:notes', duration: 1 });
      // The stub echoes its model id and the audio it was handed, so the assertion proves the
      // placeholder was resolved against the upstream node rather than sent literally.
      expect(output.s1).toEqual({ text: 'stt-whisper:tts-kokoro:notes:auto', duration: 2 });
    });

    it('skips an audio node that has no audio to transcribe', async () => {
      const { services } = makeServices(makeMediaRegistry());
      const workflow = makeWorkflow('wf-stt-empty', [
        { id: 's1', type: 'model.audio.stt', label: 'transcribe', config: {} },
      ]);

      expect(outputOf(await services.runWorkflow(workflow as never, 'manual')).s1).toEqual({
        skipped: true,
        reason: 'No audio to transcribe',
      });
    });

    it('skips an audio node with no speech-to-text runtime', async () => {
      const { services } = makeServices(emptyRegistry());
      const workflow = makeWorkflow('wf-stt-skip', [
        { id: 's1', type: 'model.audio.stt', label: 'transcribe', config: { audioData: 'data:audio/wav;base64,AAAA' } },
      ]);

      expect(outputOf(await services.runWorkflow(workflow as never, 'manual')).s1).toEqual({
        skipped: true,
        reason: 'No speech-to-text model available',
      });
    });
  });

  describe('prompt templating', () => {
    // The reason `resolveTemplate` exists in the runner: before this, `node.config.prompt` was sent
    // verbatim, so a workflow could not use one node's answer in the next node's prompt.
    it("feeds one model node's answer into the next node's prompt", async () => {
      const cloud = makeCloudRegistry('openai', {
        complete: async (_model: string, prompt: string) => `cloud: ${prompt}`,
      });
      const { services } = makeServices(emptyRegistry(), cloud);
      const workflow = makeWorkflow(
        'wf-chain',
        [
          {
            id: 't1',
            type: 'model.text',
            label: 'summarise',
            config: { cloudProvider: 'openai', cloudModel: 'gpt-4o', prompt: 'hello' },
          },
          {
            id: 't2',
            type: 'model.text',
            label: 'translate',
            config: { cloudProvider: 'openai', cloudModel: 'gpt-4o', prompt: 'Translate: {{t1.text}}' },
          },
        ],
        [{ id: 'e1', from: 't1', to: 't2' }],
      );

      const run = await services.runWorkflow(workflow as never, 'manual');

      expect(outputOf(run).t2).toEqual({ text: 'cloud: Translate: cloud: hello', provider: 'openai' });
    });

    it('leaves an unresolvable placeholder visible rather than sending an empty string', async () => {
      const cloud = makeCloudRegistry('openai', {
        complete: async (_model: string, prompt: string) => `cloud: ${prompt}`,
      });
      const { services } = makeServices(emptyRegistry(), cloud);
      const workflow = makeWorkflow('wf-template-miss', [
        {
          id: 't1',
          type: 'model.text',
          label: 'llm',
          config: { cloudProvider: 'openai', cloudModel: 'gpt-4o', prompt: 'Hi {{nope.field}}' },
        },
      ]);

      const run = await services.runWorkflow(workflow as never, 'manual');

      expect(outputOf(run).t1).toEqual({ text: 'cloud: Hi {{nope.field}}', provider: 'openai' });
    });

    it('renders a placeholder from the run input, not only from upstream nodes', async () => {
      const cloud = makeCloudRegistry('openai', {
        complete: async (_model: string, prompt: string) => `cloud: ${prompt}`,
      });
      const { services } = makeServices(emptyRegistry(), cloud);
      const workflow = makeWorkflow('wf-template-input', [
        {
          id: 't1',
          type: 'model.text',
          label: 'llm',
          config: { cloudProvider: 'openai', cloudModel: 'gpt-4o', prompt: 'about {{topic}}' },
        },
      ]);

      const run = await services.runWorkflow(workflow as never, 'manual', { topic: 'coral reefs' });

      expect(outputOf(run).t1).toMatchObject({ text: 'cloud: about coral reefs' });
    });
  });

  describe('cloud provider nodes', () => {
    it('completes a model.text node through a configured cloud provider', async () => {
      const cloud = makeCloudRegistry('openai', {
        complete: async (_model: string, prompt: string) => `cloud: ${prompt}`,
      });
      const { services } = makeServices(emptyRegistry(), cloud);
      const workflow = makeWorkflow('wf-cloud-text', [
        {
          id: 't1',
          type: 'model.text',
          label: 'llm',
          config: { cloudProvider: 'openai', cloudModel: 'gpt-4o', prompt: 'hi' },
        },
      ]);

      const run = await services.runWorkflow(workflow as never, 'manual');

      expect(outputOf(run).t1).toEqual({ text: 'cloud: hi', provider: 'openai' });
    });

    it('records the tokens a cloud text node reported', async () => {
      const cloud = makeCloudRegistry('openai', {
        complete: async (
          _model: string,
          prompt: string,
          _params?: unknown,
          _onToken?: unknown,
          onUsage?: (usage: unknown) => void,
        ) => {
          onUsage?.({ prompt: 3, completion: 4, total: 7 });
          return `cloud: ${prompt}`;
        },
      });
      const { services } = makeServices(emptyRegistry(), cloud);
      const workflow = makeWorkflow('wf-cloud-usage', [
        {
          id: 't1',
          type: 'model.text',
          label: 'llm',
          config: { cloudProvider: 'openai', cloudModel: 'gpt-4o', prompt: 'hi' },
        },
      ]);

      await services.runWorkflow(workflow as never, 'manual');

      expect(dbOperations.getCollection('usageEvents').at(-1)).toMatchObject({
        tokens: { prompt: 3, completion: 4, total: 7 },
      });
    });

    it('skips a cloud text node whose provider is not configured', async () => {
      // A node naming a provider with no stored key is a configuration gap, not a
      // failure -- the rest of the workflow still runs.
      const { services } = makeServices(emptyRegistry(), new CloudAdapterRegistry());
      const workflow = makeWorkflow('wf-cloud-missing', [
        { id: 't1', type: 'model.text', label: 'llm', config: { cloudProvider: 'anthropic', cloudModel: 'claude' } },
      ]);

      expect(outputOf(await services.runWorkflow(workflow as never, 'manual')).t1).toEqual({
        skipped: true,
        reason: 'Cloud provider not configured: anthropic',
      });
    });

    it('records a cloud failure on the node rather than failing the run', async () => {
      const cloud = makeCloudRegistry('openai', {
        complete: async () => {
          throw new Error('quota exceeded');
        },
      });
      const { services } = makeServices(emptyRegistry(), cloud);
      const workflow = makeWorkflow('wf-cloud-throws', [
        { id: 't1', type: 'model.text', label: 'llm', config: { cloudProvider: 'openai', cloudModel: 'gpt-4o' } },
      ]);

      const run = await services.runWorkflow(workflow as never, 'manual');

      expect(run.status).toBe('completed');
      expect(outputOf(run).t1).toEqual({ error: 'quota exceeded', provider: 'openai' });
    });

    it('generates an image through a cloud provider', async () => {
      const cloud = makeCloudRegistry('openai', {
        textToImage: async (_model: string, prompt: string) => ({ images: [`cloud:${prompt}`], seeds: [2] }),
      });
      const { services } = makeServices(emptyRegistry(), cloud);
      const workflow = makeWorkflow('wf-cloud-image', [
        {
          id: 'i1',
          type: 'model.image',
          label: 'img',
          config: { cloudProvider: 'openai', cloudModel: 'dall-e-3', prompt: 'a fox' },
        },
      ]);

      expect(outputOf(await services.runWorkflow(workflow as never, 'manual')).i1).toEqual({
        images: ['cloud:a fox'],
        seeds: [2],
        provider: 'openai',
      });
    });

    it('skips a cloud image node whose provider cannot generate images', async () => {
      // The adapter exists (a key is stored) but has no `textToImage`, which is a
      // capability gap worth naming rather than crashing on.
      const cloud = makeCloudRegistry('deepseek', { complete: async () => 'text only' });
      const { services } = makeServices(emptyRegistry(), cloud);
      const workflow = makeWorkflow('wf-cloud-image-unsupported', [
        { id: 'i1', type: 'model.image', label: 'img', config: { cloudProvider: 'deepseek', cloudModel: 'x' } },
      ]);

      expect(outputOf(await services.runWorkflow(workflow as never, 'manual')).i1).toEqual({
        skipped: true,
        reason: 'Cloud provider deepseek does not support image generation',
      });
    });

    it('attaches a cost estimate when a priced cloud provider was used', async () => {
      // `estimateWorkflowCost` is the only thing that sets `costEstimate`, so this is
      // what proves the per-node loop after execution runs.
      const cloud = makeCloudRegistry('openai', {
        complete: async (_model: string, prompt: string) => `cloud: ${prompt}`,
      });
      const { services } = makeServices(emptyRegistry(), cloud);
      const workflow = makeWorkflow('wf-cost', [
        {
          id: 't1',
          type: 'model.text',
          label: 'llm',
          config: { cloudProvider: 'openai', cloudModel: 'gpt-4o', prompt: 'hello world' },
        },
      ]);

      const run = await services.runWorkflow(workflow as never, 'manual');

      expect(run.costEstimate).toMatchObject({ provider: 'openai', currency: 'USD' });
      expect(run.costEstimate?.estimatedCost).toBeGreaterThan(0);
    });

    it('leaves the estimate off when the run cost nothing', async () => {
      const { services } = makeServices();
      const workflow = makeWorkflow('wf-free', [{ id: 't1', type: 'model.text', label: 'llm', config: {} }]);

      expect(await services.runWorkflow(workflow as never, 'manual')).not.toHaveProperty('costEstimate');
    });

    it('records a cloud image failure on the node rather than failing the run', async () => {
      const cloud = makeCloudRegistry('openai', {
        textToImage: async () => {
          throw new Error('content policy');
        },
      });
      const { services } = makeServices(emptyRegistry(), cloud);
      const workflow = makeWorkflow('wf-cloud-image-throws', [
        { id: 'i1', type: 'model.image', label: 'img', config: { cloudProvider: 'openai', cloudModel: 'dall-e-3' } },
      ]);

      const run = await services.runWorkflow(workflow as never, 'manual');

      expect(run.status).toBe('completed');
      expect(outputOf(run).i1).toEqual({ error: 'content policy', provider: 'openai' });
    });
  });

  describe('skill nodes', () => {
    /** Stores a skill and returns it. */
    function seedSkill(id: string, overrides: Row = {}) {
      const skill = {
        id,
        name: id,
        enabled: true,
        executionType: 'internal',
        runs7d: 0,
        usedBy: 0,
        ...overrides,
      };
      dbOperations.addToCollection('skills', skill);
      return skill;
    }

    /** The recorded runs for one skill — what replaced the `runs7d`/`usedBy` counters. */
    const skillRunsOf = (skillId: string) =>
      dbOperations.getCollection<Row>('skillRuns').filter((run) => run.skillId === skillId);

    it('runs a studio skill in-process and records a measured duration', async () => {
      // The executor is late-bound, so a test installs the seam the API router installs in a
      // real boot. `studio.runtime_status` needs no model, which is why it is the operation here.
      const executor = await import('../../services/skills/studioSkillExecutor.js');
      executor.installStudioSkillExecutor({
        adapterRegistry: {
          getStatuses: async () => [{ type: 'ollama', connected: true, endpoint: 'http://x', models: [] }],
        } as never,
        runWorkflow: vi.fn() as never,
      });
      seedSkill('sk-studio', { executionType: 'studio', operation: 'studio.runtime_status' });
      const { services } = makeServices();
      const workflow = makeWorkflow('wf-skill-studio', [
        { id: 's1', type: 'skill', label: 'skill', config: { skillId: 'sk-studio' } },
      ]);

      const run = await services.runWorkflow(workflow as never, 'manual');

      expect(outputOf(run).s1).toMatchObject({ operation: 'studio.runtime_status' });
      // A studio operation does the work inside the call, so unlike a workflow trigger its run
      // carries a real duration.
      expect(skillRunsOf('sk-studio')[0]).toMatchObject({ status: 'completed', trigger: 'workflow' });
      expect(typeof skillRunsOf('sk-studio')[0]?.durationMs).toBe('number');
    });

    it('records a failing studio skill on the node and in the run log', async () => {
      const executor = await import('../../services/skills/studioSkillExecutor.js');
      executor.installStudioSkillExecutor({
        adapterRegistry: {} as never,
        runWorkflow: vi.fn() as never,
      });
      seedSkill('sk-studio-fail', { executionType: 'studio', operation: 'studio.run_workflow' });
      const { services } = makeServices();
      const workflow = makeWorkflow('wf-skill-studio-fail', [
        {
          id: 's1',
          type: 'skill',
          label: 'skill',
          config: { skillId: 'sk-studio-fail', input: { workflowId: 'gone' } },
        },
      ]);

      const run = await services.runWorkflow(workflow as never, 'manual');

      expect(outputOf(run).s1).toEqual({ error: 'No workflow with id gone.' });
      expect(skillRunsOf('sk-studio-fail')[0]).toMatchObject({ status: 'failed' });
    });

    it('runs an http skill and records the run', async () => {
      seedSkill('sk-http', { executionType: 'http', endpoint: 'https://skills.test/run' });
      const { services } = makeServices();
      const workflow = makeWorkflow('wf-skill-http', [
        { id: 's1', type: 'skill', label: 'skill', config: { skillId: 'sk-http', input: { q: 'x' } } },
      ]);

      const run = await services.runWorkflow(workflow as never, 'manual');

      expect(outputOf(run).s1).toEqual({ result: { ok: true }, status: 200 });
      // The run log is the panel's "runs" column now, so the provenance has to be complete
      // enough to say which workflow and which node produced it.
      expect(skillRunsOf('sk-http')).toHaveLength(1);
      expect(skillRunsOf('sk-http')[0]).toMatchObject({
        skillId: 'sk-http',
        skillName: 'sk-http',
        trigger: 'workflow',
        status: 'completed',
        httpStatus: 200,
        workflowId: 'wf-skill-http',
        workflowRunId: run.id,
        nodeId: 's1',
      });
      expect(typeof skillRunsOf('sk-http')[0]?.durationMs).toBe('number');
    });

    it('renders a skill node input from the upstream node', async () => {
      // The third templating site (I-31): before this, `input` reached the skill exactly as written,
      // so a workflow could produce a value and then fail to hand it on.
      seedSkill('sk-http-render', { executionType: 'http', endpoint: 'https://skills.test/run' });
      const executor = await import('../../httpSkillExecutor.js');
      const { services } = makeServices(makeFakeAdapterRegistry(makeFakeTextAdapter()));
      const workflow = makeWorkflow(
        'wf-skill-render',
        [
          { id: 'n1', type: 'output.note', label: 'note', config: { note: 'the answer' } },
          {
            id: 's1',
            type: 'skill',
            label: 'skill',
            config: { skillId: 'sk-http-render', input: { q: '{{n1.note}}' } },
          },
        ],
        [{ id: 'e1', from: 'n1', to: 's1' }],
      );

      await services.runWorkflow(workflow as never, 'manual');

      expect(vi.mocked(executor.executeHttpSkillRequest).mock.calls.at(-1)?.[1]).toEqual({ q: 'the answer' });
    });

    it('records a failing http skill on the node and in the run log', async () => {
      seedSkill('sk-http-fail', { executionType: 'http', endpoint: 'https://skills.test/run' });
      const executor = await import('../../httpSkillExecutor.js');
      vi.mocked(executor.executeHttpSkillRequest).mockRejectedValueOnce(new Error('skill returned 422'));
      const { services } = makeServices();
      const workflow = makeWorkflow('wf-skill-http-fail', [
        { id: 's1', type: 'skill', label: 'skill', config: { skillId: 'sk-http-fail' } },
      ]);

      const run = await services.runWorkflow(workflow as never, 'manual');

      expect(outputOf(run).s1).toEqual({ error: 'skill returned 422' });
      expect(skillRunsOf('sk-http-fail')[0]).toMatchObject({ status: 'failed', error: 'skill returned 422' });
    });

    it('triggers a workflow skill in the background', async () => {
      seedSkill('sk-wf', { executionType: 'workflow', workflowId: 'nested-wf' });
      dbOperations.addToCollection('workflows', makeWorkflow('nested-wf', []));
      const { services } = makeServices();
      const workflow = makeWorkflow('wf-skill-nested', [
        { id: 's1', type: 'skill', label: 'skill', config: { skillId: 'sk-wf' } },
      ]);

      const run = await services.runWorkflow(workflow as never, 'manual');

      // Not awaited: the node reports that it fired, and the nested run happens on its own.
      expect(outputOf(run).s1).toEqual({ triggered: 'nested-wf', note: 'Workflow triggered in background' });
      // Recorded as a completion with **no duration**: the nested run carries its own
      // duration in `workflowRuns`, so this skill's latency is never the nested workflow's.
      expect(skillRunsOf('sk-wf')[0]).toMatchObject({ status: 'completed', trigger: 'workflow' });
      expect('durationMs' in (skillRunsOf('sk-wf')[0] ?? {})).toBe(false);
    });

    it('skips a workflow skill whose workflow is gone', async () => {
      seedSkill('sk-wf-missing', { executionType: 'workflow', workflowId: 'deleted-wf' });
      const { services } = makeServices();
      const workflow = makeWorkflow('wf-skill-nested-missing', [
        { id: 's1', type: 'skill', label: 'skill', config: { skillId: 'sk-wf-missing' } },
      ]);

      expect(outputOf(await services.runWorkflow(workflow as never, 'manual')).s1).toEqual({
        skipped: true,
        reason: 'Workflow not found: deleted-wf',
      });
    });

    it('treats any other execution type as an internal call', async () => {
      seedSkill('sk-internal', { executionType: 'internal' });
      const { services } = makeServices();
      const workflow = makeWorkflow('wf-skill-internal', [
        { id: 's1', type: 'skill', label: 'skill', config: { skillId: 'sk-internal' } },
      ]);

      expect(outputOf(await services.runWorkflow(workflow as never, 'manual')).s1).toEqual({
        skillName: 'sk-internal',
        note: 'Skill executed',
      });
    });

    it('skips a disabled skill and records the skip', async () => {
      seedSkill('sk-off', { enabled: false });
      const { services } = makeServices();
      const workflow = makeWorkflow('wf-skill-off', [
        { id: 's1', type: 'skill', label: 'skill', config: { skillId: 'sk-off' } },
      ]);

      const run = await services.runWorkflow(workflow as never, 'manual');

      expect(outputOf(run).s1).toEqual({ skipped: true, reason: 'Skill disabled' });
      // Recorded, but as a skip: nothing was attempted, so it must not count as a run and
      // must not count as a failure either.
      expect(skillRunsOf('sk-off')[0]).toMatchObject({ status: 'skipped' });
      expect('durationMs' in (skillRunsOf('sk-off')[0] ?? {})).toBe(false);
    });

    it('names a skill that is not in the collection', async () => {
      const { services } = makeServices();
      const workflow = makeWorkflow('wf-skill-absent', [
        { id: 's1', type: 'skill', label: 'skill', config: { skillId: 'never-existed' } },
      ]);

      expect(outputOf(await services.runWorkflow(workflow as never, 'manual')).s1).toEqual({
        skipped: true,
        reason: 'Skill not found: never-existed',
      });
    });
  });

  describe('agent.ref nodes', () => {
    const seedAgent = (overrides: Row = {}) =>
      dbOperations.addToCollection('agents', {
        id: 'agent-1',
        name: 'Jayne',
        model: 'llama3',
        systemPrompt: 'You are helpful.',
        enabled: true,
        ...overrides,
      });

    beforeEach(() => {
      dbOperations.setCollection('agents', []);
      agentMocks.runAgentTask.mockReset();
      agentMocks.runAgentTask.mockResolvedValue({
        run: { id: 'run-1', agentId: 'agent-1', status: 'completed' },
        reply: 'the agent reply',
        toolsEnabled: true,
      });
    });

    it('runs the agent and records its reply with the run provenance', async () => {
      seedAgent();
      const { services } = makeServices();
      const workflow = makeWorkflow('wf-agent', [
        { id: 'a1', type: 'agent.ref', label: 'ask Jayne', config: { agentId: 'agent-1', prompt: 'summarise this' } },
      ]);

      const run = await services.runWorkflow(workflow as never, 'manual');

      expect(outputOf(run).a1).toEqual({
        agentId: 'agent-1',
        agentName: 'Jayne',
        reply: 'the agent reply',
        runId: 'run-1',
        toolsEnabled: true,
      });
      // The provenance is what lets the Agents panel say a graph asked, rather than a person.
      expect(agentMocks.runAgentTask.mock.calls.at(-1)?.[1]).toMatchObject({
        prompt: 'summarise this',
        trigger: 'workflow',
        workflowId: 'wf-agent',
        workflowRunId: run.id,
        nodeId: 'a1',
      });
    });

    it('renders the prompt from an upstream node', async () => {
      seedAgent();
      const { services } = makeServices();
      const workflow = makeWorkflow(
        'wf-agent-render',
        [
          { id: 'n1', type: 'output.note', label: 'note', config: { note: 'the notes' } },
          { id: 'a1', type: 'agent.ref', label: 'ask', config: { agentId: 'agent-1', prompt: 'read: {{n1.note}}' } },
        ],
        [{ id: 'e1', from: 'n1', to: 'a1' }],
      );

      await services.runWorkflow(workflow as never, 'manual');

      expect(agentMocks.runAgentTask.mock.calls.at(-1)?.[1]).toMatchObject({ prompt: 'read: the notes' });
    });

    it('skips a node naming an agent that does not exist', async () => {
      const { services } = makeServices();
      const workflow = makeWorkflow('wf-agent-missing', [
        { id: 'a1', type: 'agent.ref', label: 'ask', config: { agentId: 'ghost', prompt: 'hello' } },
      ]);

      expect(outputOf(await services.runWorkflow(workflow as never, 'manual')).a1).toEqual({
        skipped: true,
        reason: 'Agent not found: ghost',
      });
      expect(agentMocks.runAgentTask).not.toHaveBeenCalled();
    });

    it('skips a node with no prompt', async () => {
      seedAgent();
      const { services } = makeServices();
      const workflow = makeWorkflow('wf-agent-empty', [
        { id: 'a1', type: 'agent.ref', label: 'ask', config: { agentId: 'agent-1' } },
      ]);

      expect(outputOf(await services.runWorkflow(workflow as never, 'manual')).a1).toEqual({
        skipped: true,
        reason: 'No prompt configured',
      });
      expect(agentMocks.runAgentTask).not.toHaveBeenCalled();
    });

    it('records an agent that cannot run on the node and lets the run finish', async () => {
      // `runAgentTask` throws for a missing or unconnected model, which is a node-level problem.
      seedAgent();
      agentMocks.runAgentTask.mockRejectedValue(new Error("No connected text model 'llama3' to run Jayne with."));
      const { services } = makeServices();
      const workflow = makeWorkflow('wf-agent-nomodel', [
        { id: 'a1', type: 'agent.ref', label: 'ask', config: { agentId: 'agent-1', prompt: 'hello' } },
      ]);

      const run = await services.runWorkflow(workflow as never, 'manual');

      expect(outputOf(run).a1).toEqual({
        agentId: 'agent-1',
        error: "No connected text model 'llama3' to run Jayne with.",
      });
      expect(run.status).toBe('completed');
    });
  });

  describe('logic nodes and skip propagation', () => {
    /** note → branch → one note per arm, so both arms can be observed. */
    const branchingWorkflow = (id: string, operator: string, right: string) =>
      makeWorkflow(
        id,
        [
          { id: 'n1', type: 'output.note', label: 'note', config: { note: 'yes' } },
          { id: 'b1', type: 'logic.branch', label: 'branch', config: { left: '{{n1.note}}', operator, right } },
          { id: 'yes', type: 'output.note', label: 'then', config: { note: 'took the true arm' } },
          { id: 'no', type: 'output.note', label: 'else', config: { note: 'took the false arm' } },
        ],
        [
          { id: 'e1', from: 'n1', to: 'b1' },
          { id: 'e2', from: 'b1', to: 'yes', label: 'true' },
          { id: 'e3', from: 'b1', to: 'no', label: 'false' },
        ],
      );

    it('follows the true arm and skips the false one', async () => {
      const { services } = makeServices();
      const run = await services.runWorkflow(branchingWorkflow('wf-branch-true', 'equals', 'yes') as never, 'manual');

      expect(outputOf(run).b1).toEqual({ result: true, operator: 'equals', left: 'yes', right: 'yes' });
      expect(outputOf(run).yes).toEqual({ note: 'took the true arm' });
      expect(outputOf(run).no).toEqual({ skipped: true, reason: 'No live upstream path' });
      expect(run.status).toBe('completed');
    });

    it('follows the false arm and skips the true one', async () => {
      const { services } = makeServices();
      const run = await services.runWorkflow(branchingWorkflow('wf-branch-false', 'equals', 'no') as never, 'manual');

      expect(outputOf(run).b1).toMatchObject({ result: false });
      expect(outputOf(run).no).toEqual({ note: 'took the false arm' });
      expect(outputOf(run).yes).toEqual({ skipped: true, reason: 'No live upstream path' });
    });

    it('treats an unlabelled edge out of a branch as the true arm', async () => {
      // The compatibility rule: a graph drawn before branches executed keeps following the same path.
      const { services } = makeServices();
      const workflow = makeWorkflow(
        'wf-branch-unlabelled',
        [
          { id: 'b1', type: 'logic.branch', label: 'branch', config: { left: 'a', operator: 'equals', right: 'b' } },
          { id: 'n1', type: 'output.note', label: 'note', config: { note: 'downstream' } },
        ],
        [{ id: 'e1', from: 'b1', to: 'n1' }],
      );

      const run = await services.runWorkflow(workflow as never, 'manual');

      expect(outputOf(run).b1).toMatchObject({ result: false });
      expect(outputOf(run).n1).toEqual({ skipped: true, reason: 'No live upstream path' });
    });

    it('propagates a skip through a chain', async () => {
      // A node whose only input was skipped does not run: the alternative is a toast built from
      // `{{nope.text}}`, which looks like a result and is not one.
      const { services } = makeServices();
      const workflow = makeWorkflow(
        'wf-skip-chain',
        [
          { id: 'b1', type: 'logic.branch', label: 'branch', config: { left: 'a', operator: 'equals', right: 'b' } },
          { id: 'n1', type: 'output.note', label: 'note', config: { note: 'first' } },
          { id: 'n2', type: 'output.note', label: 'note', config: { note: 'second' } },
          { id: 't1', type: 'output.toast', label: 'toast', config: { message: 'never sent' } },
        ],
        [
          { id: 'e1', from: 'b1', to: 'n1', label: 'true' },
          { id: 'e2', from: 'n1', to: 'n2' },
          { id: 'e3', from: 'n2', to: 't1' },
        ],
      );

      const run = await services.runWorkflow(workflow as never, 'manual');

      expect(outputOf(run).n1).toMatchObject({ skipped: true });
      expect(outputOf(run).n2).toMatchObject({ skipped: true, reason: 'No live upstream path' });
      expect(outputOf(run).t1).toMatchObject({ skipped: true });
    });

    it('runs a merge node when any incoming path is live', async () => {
      // That is what makes `logic.merge` an OR-join without the runner needing a join algorithm.
      const { services } = makeServices();
      const workflow = makeWorkflow(
        'wf-merge',
        [
          { id: 'b1', type: 'logic.branch', label: 'branch', config: { left: 'a', operator: 'equals', right: 'a' } },
          { id: 'm1', type: 'logic.merge', label: 'merge', config: { strategy: 'concat' } },
          { id: 'n1', type: 'output.note', label: 'note', config: { note: 'live arm' } },
          { id: 'n2', type: 'output.note', label: 'note', config: { note: 'dead arm' } },
        ],
        [
          { id: 'e1', from: 'b1', to: 'n1', label: 'true' },
          { id: 'e2', from: 'b1', to: 'n2', label: 'false' },
          { id: 'e3', from: 'n1', to: 'm1' },
          { id: 'e4', from: 'n2', to: 'm1' },
        ],
      );

      const run = await services.runWorkflow(workflow as never, 'manual');

      expect(outputOf(run).m1).toEqual({ merged: true, strategy: 'concat', sources: ['n1'] });
    });

    it('renders a transform template and records it as the value', async () => {
      const { services } = makeServices();
      const workflow = makeWorkflow(
        'wf-transform',
        [
          { id: 'n1', type: 'output.note', label: 'note', config: { note: 'raw text' } },
          { id: 'x1', type: 'logic.transform', label: 'transform', config: { template: 'value: {{n1.note}}' } },
        ],
        [{ id: 'e1', from: 'n1', to: 'x1' }],
      );

      expect(outputOf(await services.runWorkflow(workflow as never, 'manual')).x1).toEqual({
        value: 'value: raw text',
      });
    });

    it('skips a node whose only input was skipped by a missing model', async () => {
      // The behaviour change this rule brings: a chain whose first step skipped no longer produces a
      // second step from an unresolved placeholder.
      const { services } = makeServices(emptyRegistry());
      const workflow = makeWorkflow(
        'wf-skip-model',
        [
          { id: 't1', type: 'model.text', label: 'llm', config: { prompt: 'hi' } },
          { id: 't2', type: 'output.toast', label: 'toast', config: { message: '{{t1.text}}' } },
        ],
        [{ id: 'e1', from: 't1', to: 't2' }],
      );

      const run = await services.runWorkflow(workflow as never, 'manual');

      expect(outputOf(run).t1).toMatchObject({ skipped: true, reason: 'No text model available' });
      expect(outputOf(run).t2).toEqual({ skipped: true, reason: 'No live upstream path' });
    });
  });

  describe('output.email nodes', () => {
    const connectedAccount = (id = 'acct-1') => ({
      id,
      email: `${id}@studio.test`,
      status: 'connected',
      smtpHost: 'smtp.studio.test',
      smtpPort: 587,
      smtpUser: id,
    });

    beforeEach(() => {
      // The store is shared across this file, so the account list is reset here rather than assumed:
      // "no connected account" only means something against an empty list.
      dbOperations.setCollection('inboxAccounts', []);
      emailMocks.sendEmail.mockReset();
      emailMocks.sendEmail.mockResolvedValue({ success: true, messageId: '<sent@studio.test>' });
    });

    it('sends through the connected account and records the message id', async () => {
      dbOperations.addToCollection('inboxAccounts', connectedAccount());
      const { services } = makeServices();
      const workflow = makeWorkflow('wf-mail', [
        {
          id: 'e1',
          type: 'output.email',
          label: 'mail',
          config: { to: 'someone@example.com', subject: 'Done', body: 'The run finished.' },
        },
      ]);

      const run = await services.runWorkflow(workflow as never, 'manual');

      expect(outputOf(run).e1).toEqual({
        sent: true,
        to: ['someone@example.com'],
        accountId: 'acct-1',
        messageId: '<sent@studio.test>',
      });
      expect(emailMocks.sendEmail).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'acct-1' }),
        expect.objectContaining({ accountId: 'acct-1', to: ['someone@example.com'], subject: 'Done' }),
      );
    });

    it('renders the recipient, the subject and the body', async () => {
      dbOperations.addToCollection('inboxAccounts', connectedAccount());
      const { services } = makeServices();
      const workflow = makeWorkflow(
        'wf-mail-render',
        [
          { id: 'n1', type: 'output.note', label: 'note', config: { note: 'weekly digest' } },
          {
            id: 'e1',
            type: 'output.email',
            label: 'mail',
            config: { to: 'a@example.com, b@example.com', subject: 'Report: {{n1.note}}', body: '{{n1.note}}' },
          },
        ],
        [{ id: 'edge-1', from: 'n1', to: 'e1' }],
      );

      await services.runWorkflow(workflow as never, 'manual');

      const [, request] = emailMocks.sendEmail.mock.calls.at(-1) as [unknown, Row];
      expect(request).toMatchObject({
        to: ['a@example.com', 'b@example.com'],
        subject: 'Report: weekly digest',
        body: 'weekly digest',
      });
    });

    it('skips a node with no recipient', async () => {
      dbOperations.addToCollection('inboxAccounts', connectedAccount());
      const { services } = makeServices();
      const workflow = makeWorkflow('wf-mail-no-to', [{ id: 'e1', type: 'output.email', label: 'mail', config: {} }]);

      expect(outputOf(await services.runWorkflow(workflow as never, 'manual')).e1).toEqual({
        skipped: true,
        reason: 'No recipient configured',
      });
      expect(emailMocks.sendEmail).not.toHaveBeenCalled();
    });

    it('skips when no mail account is connected', async () => {
      // A workflow must not invent a sender: the Inbox is where an account is verified, and the
      // password-reset path already treats "no connected account" as a refusal.
      dbOperations.addToCollection('inboxAccounts', { ...connectedAccount('acct-2'), status: 'disconnected' });
      const { services } = makeServices();
      const workflow = makeWorkflow('wf-mail-no-account', [
        { id: 'e1', type: 'output.email', label: 'mail', config: { to: 'someone@example.com' } },
      ]);

      expect(outputOf(await services.runWorkflow(workflow as never, 'manual')).e1).toEqual({
        skipped: true,
        reason: 'No connected mail account to send from',
      });
      expect(emailMocks.sendEmail).not.toHaveBeenCalled();
    });

    it('honours a configured account when several are connected', async () => {
      dbOperations.addToCollection('inboxAccounts', connectedAccount('acct-first'));
      dbOperations.addToCollection('inboxAccounts', connectedAccount('acct-second'));
      const { services } = makeServices();
      const workflow = makeWorkflow('wf-mail-account', [
        {
          id: 'e1',
          type: 'output.email',
          label: 'mail',
          config: { to: 'someone@example.com', accountId: 'acct-second' },
        },
      ]);

      const run = await services.runWorkflow(workflow as never, 'manual');

      expect((outputOf(run).e1 as Row).accountId).toBe('acct-second');
    });

    it('records a transport failure on the node and lets the run finish', async () => {
      dbOperations.addToCollection('inboxAccounts', connectedAccount());
      emailMocks.sendEmail.mockResolvedValue({ success: false, error: 'SMTP connect timeout' });
      const { services } = makeServices();
      const workflow = makeWorkflow('wf-mail-fail', [
        { id: 'e1', type: 'output.email', label: 'mail', config: { to: 'someone@example.com' } },
      ]);

      const run = await services.runWorkflow(workflow as never, 'manual');

      expect(outputOf(run).e1).toEqual({ error: 'SMTP connect timeout', to: ['someone@example.com'] });
      expect(run.status).toBe('completed');
    });
  });

  describe('logic.loop nodes', () => {
    /** A body that echoes what it was given, so every iteration is observable. */
    const seedBody = (id = 'body-wf') =>
      dbOperations.addToCollection(
        'workflows',
        makeWorkflow(id, [{ id: 'n1', type: 'output.note', label: 'note', config: { note: '{{item}} #{{index}}' } }]),
      );

    const runsOf = (bodyId: string) =>
      dbOperations.getCollection('workflowRuns').filter((entry) => entry.workflowId === bodyId);

    beforeEach(() => {
      dbOperations.setCollection('workflowRuns', []);
    });

    it('runs the body once per item, passing item and index', async () => {
      seedBody();
      const { services } = makeServices();
      const workflow = makeWorkflow('wf-loop', [
        {
          id: 'l1',
          type: 'logic.loop',
          label: 'loop',
          config: { workflowId: 'body-wf', iterable: ['alpha', 'beta'] },
        },
      ]);

      const run = await services.runWorkflow(workflow as never, 'manual');

      const out = outputOf(run).l1 as Row;
      expect(out).toMatchObject({ iterations: 2, truncated: false });
      const bodyRuns = runsOf('body-wf');
      expect(bodyRuns).toHaveLength(2);
      // `{{item}}` and `{{index}}` are the whole contract between the loop and its body.
      expect(bodyRuns.map((entry) => (entry.output as Row).n1)).toEqual([{ note: 'alpha #0' }, { note: 'beta #1' }]);
    });

    it('stops at maxIterations and says it truncated', async () => {
      seedBody();
      const { services } = makeServices();
      const workflow = makeWorkflow('wf-loop-cap', [
        {
          id: 'l1',
          type: 'logic.loop',
          label: 'loop',
          config: { workflowId: 'body-wf', iterable: ['a', 'b', 'c'], maxIterations: 2 },
        },
      ]);

      const out = outputOf(await services.runWorkflow(workflow as never, 'manual')).l1 as Row;

      expect(out).toMatchObject({ iterations: 2, truncated: true });
      expect(runsOf('body-wf')).toHaveLength(2);
    });

    it('iterates a JSON array rendered from an upstream node', async () => {
      seedBody();
      const { services } = makeServices();
      const workflow = makeWorkflow(
        'wf-loop-json',
        [
          { id: 'n1', type: 'output.note', label: 'note', config: { note: '["x","y"]' } },
          {
            id: 'l1',
            type: 'logic.loop',
            label: 'loop',
            config: { workflowId: 'body-wf', iterable: '{{n1.note}}' },
          },
        ],
        [{ id: 'e1', from: 'n1', to: 'l1' }],
      );

      const out = outputOf(await services.runWorkflow(workflow as never, 'manual')).l1 as Row;

      expect(out).toMatchObject({ iterations: 2 });
      expect(runsOf('body-wf').map((entry) => (entry.output as Row).n1)).toEqual([{ note: 'x #0' }, { note: 'y #1' }]);
    });

    it('splits a plain list into one item per line', async () => {
      // A typed list, or a model's answer, is usually lines — asking for JSON would be worse.
      seedBody();
      const { services } = makeServices();
      const workflow = makeWorkflow(
        'wf-loop-lines',
        [
          { id: 'n1', type: 'output.note', label: 'note', config: { note: '  one \n\ntwo\n  ' } },
          {
            id: 'l1',
            type: 'logic.loop',
            label: 'loop',
            config: { workflowId: 'body-wf', iterable: '{{n1.note}}' },
          },
        ],
        [{ id: 'e1', from: 'n1', to: 'l1' }],
      );

      const out = outputOf(await services.runWorkflow(workflow as never, 'manual')).l1 as Row;

      expect(out).toMatchObject({ iterations: 2 });
      expect((out.results as Row[]).map((entry) => entry.item)).toEqual(['one', 'two']);
    });

    it('refuses to loop once over an object, and says why', async () => {
      seedBody();
      const { services } = makeServices();
      const workflow = makeWorkflow('wf-loop-object', [
        { id: 'l1', type: 'logic.loop', label: 'loop', config: { workflowId: 'body-wf', iterable: '{"a":1}' } },
      ]);

      expect(outputOf(await services.runWorkflow(workflow as never, 'manual')).l1).toEqual({
        skipped: true,
        reason: 'Iterable renders to JSON that is not an array',
      });
      expect(runsOf('body-wf')).toHaveLength(0);
    });

    it('records zero iterations for an empty list rather than skipping', async () => {
      seedBody();
      const { services } = makeServices();
      const workflow = makeWorkflow('wf-loop-empty', [
        { id: 'l1', type: 'logic.loop', label: 'loop', config: { workflowId: 'body-wf', iterable: [] } },
      ]);

      // It ran — zero times — which is a different fact from "it did not run".
      expect(outputOf(await services.runWorkflow(workflow as never, 'manual')).l1).toEqual({
        iterations: 0,
        truncated: false,
        results: [],
      });
    });

    it('iterates an array handed in as a whole placeholder, without stringifying it', async () => {
      // The trap this pins: `{{items}}` went through `resolveTemplate`, and `String(['a','b'])` is
      // `"a,b"` — two items silently became one. Found by running the shipped batch workflow.
      seedBody();
      const { services } = makeServices();
      const workflow = makeWorkflow('wf-loop-whole', [
        {
          id: 'l1',
          type: 'logic.loop',
          label: 'loop',
          config: { workflowId: 'body-wf', iterable: '{{items}}', maxIterations: 5 },
        },
      ]);

      const run = await services.runWorkflow(workflow as never, 'manual', { items: ['one', 'two', 'three'] });

      expect(outputOf(run).l1).toMatchObject({ iterations: 3, truncated: false });
    });

    it('treats a single non-list value as one item', async () => {
      seedBody();
      const { services } = makeServices();
      const workflow = makeWorkflow('wf-loop-scalar', [
        { id: 'l1', type: 'logic.loop', label: 'loop', config: { workflowId: 'body-wf', iterable: '{{count}}' } },
      ]);

      const run = await services.runWorkflow(workflow as never, 'manual', { count: 7 });

      expect(outputOf(run).l1).toMatchObject({ iterations: 1 });
      expect(((outputOf(run).l1 as Row).results as Row[])[0]?.item).toBe(7);
    });

    it('skips when the node names no body workflow', async () => {
      const { services } = makeServices();
      const workflow = makeWorkflow('wf-loop-nobody', [
        { id: 'l1', type: 'logic.loop', label: 'loop', config: { iterable: ['a'] } },
      ]);

      expect(outputOf(await services.runWorkflow(workflow as never, 'manual')).l1).toEqual({
        skipped: true,
        reason: 'Workflow not found:  — a loop needs a body workflow to run per item',
      });
    });
  });

  describe('utility.subworkflow and utility.comment nodes', () => {
    it('runs a nested workflow and reports its run', async () => {
      dbOperations.addToCollection(
        'workflows',
        makeWorkflow('child-wf', [{ id: 'n1', type: 'output.note', label: 'note', config: { note: 'child ran' } }]),
      );
      const { services } = makeServices();
      const workflow = makeWorkflow('wf-parent', [
        { id: 's1', type: 'utility.subworkflow', label: 'sub', config: { workflowId: 'child-wf' } },
      ]);

      const run = await services.runWorkflow(workflow as never, 'manual');

      const out = outputOf(run).s1 as Row;
      expect(out).toMatchObject({ workflowId: 'child-wf', status: 'completed' });
      expect(typeof out.runId).toBe('string');
      // Awaited, so the child's own record exists by the time the parent resolves -- which is what
      // makes the next node able to use it.
      expect(dbOperations.getCollection('workflowRuns').some((entry) => entry.id === out.runId)).toBe(true);
    });

    it('feeds a rendered input mapping to the nested workflow', async () => {
      // The child's note renders `{{topic}}`, which comes from the parent's mapping rather than from
      // the parent's own input -- so the assertion proves the mapping crossed over.
      dbOperations.addToCollection(
        'workflows',
        makeWorkflow('child-echo', [{ id: 'n1', type: 'output.note', label: 'note', config: { note: '{{topic}}' } }]),
      );
      const { services } = makeServices();
      const workflow = makeWorkflow('wf-parent-map', [
        {
          id: 's1',
          type: 'utility.subworkflow',
          label: 'sub',
          config: { workflowId: 'child-echo', inputMapping: { topic: 'from parent' } },
        },
      ]);

      const run = await services.runWorkflow(workflow as never, 'manual');
      const runId = (outputOf(run).s1 as Row).runId;
      const childRun = dbOperations.getCollection('workflowRuns').find((entry) => entry.id === runId);

      expect((childRun?.output as Row)?.n1).toEqual({ note: 'from parent' });
    });

    it('skips a subworkflow node whose workflow is gone', async () => {
      const { services } = makeServices();
      const workflow = makeWorkflow('wf-parent-missing', [
        { id: 's1', type: 'utility.subworkflow', label: 'sub', config: { workflowId: 'gone-wf' } },
      ]);

      expect(outputOf(await services.runWorkflow(workflow as never, 'manual')).s1).toEqual({
        skipped: true,
        reason: 'Workflow not found: gone-wf',
      });
    });

    it('refuses to nest past the depth limit rather than looping for ever', async () => {
      // A cycle is a workflow bug, and the guard turns it into a skip that names itself.
      dbOperations.addToCollection('workflows', makeWorkflow('child-loop', []));
      const { services } = makeServices();
      const workflow = makeWorkflow('wf-parent-deep', [
        { id: 's1', type: 'utility.subworkflow', label: 'sub', config: { workflowId: 'child-loop' } },
      ]);

      const run = await services.runWorkflow(workflow as never, 'manual', { __subworkflowDepth: 5 });

      expect(outputOf(run).s1).toEqual({
        skipped: true,
        reason: 'Subworkflow limit reached (5 deep) — is there a cycle?',
      });
    });

    it('records a comment so a later node can read it', async () => {
      const { services } = makeServices();
      const workflow = makeWorkflow(
        'wf-comment',
        [
          { id: 'c1', type: 'utility.comment', label: 'comment', config: { text: 'remember the {{n1.note}}' } },
          { id: 'n1', type: 'output.note', label: 'note', config: { note: 'step one' } },
          { id: 't1', type: 'output.toast', label: 'toast', config: { message: '{{c1.note}}' } },
        ],
        [
          { id: 'e1', from: 'n1', to: 'c1' },
          { id: 'e2', from: 'c1', to: 't1' },
        ],
      );

      const run = await services.runWorkflow(workflow as never, 'manual');

      expect(outputOf(run).c1).toEqual({ note: 'remember the step one' });
      expect(outputOf(run).t1).toEqual({ toast: 'remember the step one' });
    });
  });

  describe('utility.http nodes', () => {
    beforeEach(() => {
      guardMocks.safeFetch.mockReset();
    });

    it('fetches a URL and parses the JSON response', async () => {
      guardMocks.safeFetch.mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }));
      const { services } = makeServices();
      const workflow = makeWorkflow('wf-http-get', [
        { id: 'h1', type: 'utility.http', label: 'http', config: { url: 'https://api.test/data' } },
      ]);

      const run = await services.runWorkflow(workflow as never, 'manual');

      expect(outputOf(run).h1).toEqual({ status: 200, body: { ok: true } });
      expect(guardMocks.safeFetch).toHaveBeenCalledWith('https://api.test/data', { method: 'GET', headers: {} });
    });

    it('posts a rendered body and rendered header on a non-GET method', async () => {
      guardMocks.safeFetch.mockResolvedValue(new Response('created', { status: 201 }));
      const { services } = makeServices();
      const workflow = makeWorkflow(
        'wf-http-post',
        [
          { id: 'n1', type: 'output.note', label: 'note', config: { note: 'the answer' } },
          {
            id: 'h1',
            type: 'utility.http',
            label: 'http',
            config: {
              url: 'https://api.test/{{n1.note}}',
              method: 'POST',
              headers: { Authorization: 'Bearer {{n1.note}}' },
              body: { message: '{{n1.note}}', count: 2 },
            },
          },
        ],
        [{ id: 'e1', from: 'n1', to: 'h1' }],
      );

      const run = await services.runWorkflow(workflow as never, 'manual');

      expect(outputOf(run).h1).toEqual({ status: 201, body: 'created' });
      const [url, init] = guardMocks.safeFetch.mock.calls.at(-1) as [string, RequestInit];
      expect(url).toBe('https://api.test/the answer');
      expect(init.method).toBe('POST');
      expect(init.headers).toEqual({ 'Content-Type': 'application/json', Authorization: 'Bearer the answer' });
      // A number in the body stays a number -- rendering must not turn it into "2".
      expect(JSON.parse(String(init.body))).toEqual({ message: 'the answer', count: 2 });
    });

    it('records a refused request on the node and lets the run finish', async () => {
      guardMocks.safeFetch.mockRejectedValue(new Error('Refusing to fetch metadata.test: private address'));
      const { services } = makeServices();
      const workflow = makeWorkflow('wf-http-blocked', [
        { id: 'h1', type: 'utility.http', label: 'http', config: { url: 'http://169.254.169.254/latest' } },
      ]);

      const run = await services.runWorkflow(workflow as never, 'manual');

      expect(outputOf(run).h1).toEqual({ error: 'Refusing to fetch metadata.test: private address' });
      expect(run.status).toBe('completed');
    });

    it('skips a node with no URL configured', async () => {
      const { services } = makeServices();
      const workflow = makeWorkflow('wf-http-empty', [{ id: 'h1', type: 'utility.http', label: 'http', config: {} }]);

      expect(outputOf(await services.runWorkflow(workflow as never, 'manual')).h1).toEqual({
        skipped: true,
        reason: 'No URL configured',
      });
      expect(guardMocks.safeFetch).not.toHaveBeenCalled();
    });
  });

  describe('output.file nodes', () => {
    let outputDir: string;

    beforeAll(() => {
      // Configured explicitly. The fallback is the single source of truth for the real
      // outputs directory, so a test that forgot this would write into the developer's
      // own `~/.lofiaistudio/outputs`.
      outputDir = mkdtempSync(join(tmpdir(), 'lofi-wf-output-'));
      dbOperations.setSetting('app', { outputDir });
    });

    afterAll(() => {
      rmSync(outputDir, { recursive: true, force: true });
    });

    /** Reads back a file the run wrote. */
    const written = (name: string) => readFileSync(join(outputDir, name), 'utf-8');

    it('writes a json file and reports where it landed', async () => {
      const { services } = makeServices();
      const workflow = makeWorkflow('wf-file-json', [
        { id: 'f1', type: 'output.file', label: 'file', config: { filename: 'report.json' } },
      ]);

      const run = await services.runWorkflow(workflow as never, 'manual');

      const out = outputOf(run).f1 as Row;
      expect(out).toMatchObject({ filename: 'report.json', format: 'json' });
      expect(out.savedTo).toBe(join(outputDir, 'report.json'));
      // With no selector the file carries the run summary, so the name is in it.
      expect(JSON.parse(written('report.json'))).toMatchObject({ workflow: 'Workflow wf-file-json' });
    });

    it('sanitises a filename that would be unsafe on disk', async () => {
      const { services } = makeServices();
      const workflow = makeWorkflow('wf-file-name', [
        { id: 'f1', type: 'output.file', label: 'file', config: { filename: 'my report!.json' } },
      ]);

      await services.runWorkflow(workflow as never, 'manual');

      // Spaces and `!` are replaced rather than rejected, so the panel's filename box
      // does not have to police what a user types.
      expect(() => written('my_report_.json')).not.toThrow();
    });

    it('renders the filename from the upstream node before sanitising it', async () => {
      // Rendering first is deliberate: the sanitise step has to see the final name, or a
      // placeholder that renders to something unsafe would slip through.
      const { services } = makeServices();
      const workflow = makeWorkflow(
        'wf-file-templated',
        [
          { id: 'n1', type: 'output.note', label: 'note', config: { note: 'weekly digest' } },
          { id: 'f1', type: 'output.file', label: 'file', config: { filename: '{{n1.note}}.json' } },
        ],
        [{ id: 'e1', from: 'n1', to: 'f1' }],
      );

      const run = await services.runWorkflow(workflow as never, 'manual');

      expect(outputOf(run).f1).toMatchObject({ filename: 'weekly digest.json' });
      expect(() => written('weekly_digest.json')).not.toThrow();
    });

    it('flattens a selected object into csv', async () => {
      const { services } = makeServices();
      const workflow = makeWorkflow(
        'wf-file-csv',
        [
          { id: 'n1', type: 'output.note', label: 'note', config: { note: 'hello' } },
          {
            id: 'f1',
            type: 'output.file',
            label: 'file',
            config: { filename: 'out.csv', format: 'csv', dataSelector: 'n1' },
          },
        ],
        [{ id: 'e1', from: 'n1', to: 'f1' }],
      );

      await services.runWorkflow(workflow as never, 'manual');

      // Header row from the object's keys, then the values.
      expect(written('out.csv')).toBe('note\nhello');
    });

    it('quotes a csv value that contains a comma', async () => {
      const { services } = makeServices();
      const workflow = makeWorkflow(
        'wf-file-csv-quote',
        [
          { id: 'n1', type: 'output.note', label: 'note', config: { note: 'one, two' } },
          {
            id: 'f1',
            type: 'output.file',
            label: 'file',
            config: { filename: 'quoted.csv', format: 'csv', dataSelector: 'n1' },
          },
        ],
        [{ id: 'e1', from: 'n1', to: 'f1' }],
      );

      await services.runWorkflow(workflow as never, 'manual');

      expect(written('quoted.csv')).toBe('note\n"one, two"');
    });

    it('resolves a nested selector path', async () => {
      const { services } = makeServices(makeMediaRegistry());
      const workflow = makeWorkflow(
        'wf-file-nested',
        [
          { id: 'i1', type: 'model.image', label: 'img', config: { modelId: 'img', prompt: 'x' } },
          {
            id: 'f1',
            type: 'output.file',
            label: 'file',
            config: { filename: 'nested.json', dataSelector: 'i1.seeds' },
          },
        ],
        [{ id: 'e1', from: 'i1', to: 'f1' }],
      );

      await services.runWorkflow(workflow as never, 'manual');

      expect(JSON.parse(written('nested.json'))).toEqual([1]);
    });

    it('creates the outputs directory when it does not exist yet', async () => {
      // The run's first write has to make the tree, not just the leaf file.
      const fresh = join(outputDir, 'fresh', 'nested');
      const previous = dbOperations.getSetting<Row>('app') ?? {};
      dbOperations.setSetting('app', { ...previous, outputDir: fresh });
      try {
        const { services } = makeServices();
        const workflow = makeWorkflow('wf-file-mkdir', [
          { id: 'f1', type: 'output.file', label: 'file', config: { filename: 'created.json' } },
        ]);

        await services.runWorkflow(workflow as never, 'manual');

        expect(readFileSync(join(fresh, 'created.json'), 'utf-8')).toContain('wf-file-mkdir');
      } finally {
        dbOperations.setSetting('app', { ...previous, outputDir });
      }
    });

    it('fails the run when a selector resolves to nothing', async () => {
      // `JSON.stringify(undefined)` is `undefined`, which `writeFileSync` rejects -- so a
      // selector pointing past the end of a path fails the run rather than writing a
      // file containing the word "undefined". Pinned as-is: it is the current behaviour
      // and the panel shows the error.
      const { services } = makeServices();
      const workflow = makeWorkflow(
        'wf-file-bad-selector',
        [
          { id: 'n1', type: 'output.note', label: 'note', config: { note: 'hello' } },
          {
            id: 'f1',
            type: 'output.file',
            label: 'file',
            config: { filename: 'nope.json', dataSelector: 'n1.note.deeper' },
          },
        ],
        [{ id: 'e1', from: 'n1', to: 'f1' }],
      );

      const run = await services.runWorkflow(workflow as never, 'manual');

      expect(run.status).toBe('failed');
      expect(run.error).toContain('must be of type string');
    });
  });

  describe('graph shapes', () => {
    it('still runs every node when the graph has a cycle', async () => {
      // `topologicalSort` cannot order a cycle, so its final pass appends whatever the
      // queue never reached. The workflow runs rather than hanging or dropping nodes --
      // and the fallback order is declaration order, not an error.
      const { services } = makeServices();
      const workflow = makeWorkflow(
        'wf-cycle',
        [
          { id: 'a', type: 'output.note', label: 'a', config: { note: 'A' } },
          { id: 'b', type: 'output.note', label: 'b', config: { note: 'B' } },
        ],
        [
          { id: 'e1', from: 'a', to: 'b' },
          { id: 'e2', from: 'b', to: 'a' },
        ],
      );

      const run = await services.runWorkflow(workflow as never, 'manual');

      expect(run.status).toBe('completed');
      expect(Object.keys(outputOf(run)).sort()).toEqual(['a', 'b']);
    });

    it('ignores an edge that names a node which is not in the graph', async () => {
      // Edges are filtered against the node set, so a stale edge from a deleted node
      // does not create a phantom entry or block the sort.
      const { services } = makeServices();
      const workflow = makeWorkflow(
        'wf-stale-edge',
        [{ id: 'a', type: 'output.note', label: 'a', config: { note: 'A' } }],
        [
          { id: 'e1', from: 'deleted-node', to: 'a' },
          { id: 'e2', from: 'a', to: 'also-deleted' },
        ],
      );

      const run = await services.runWorkflow(workflow as never, 'manual');

      expect(run.status).toBe('completed');
      expect(Object.keys(outputOf(run))).toEqual(['a']);
    });
  });

  describe('the workflows this repository ships', () => {
    /**
     * Reads a file from `defaults/` — the shipped content, not a fixture.
     *
     * These two tests are the only place content and runner meet: a workflow is hand-written JSON, and
     * the way one breaks is a template that names a key the runner never writes (`{{recent.count}}`
     * where the node output is `{ operation, result }`). Only a real run notices that.
     */
    const shipped = (kind: 'skills' | 'workflows', name: string): Row =>
      JSON.parse(
        readFileSync(fileURLToPath(new URL(`../../../../../defaults/${kind}/${name}.json`, import.meta.url)), 'utf-8'),
      );

    const asWorkflow = (file: string, id: string) => ({
      ...shipped('workflows', file),
      id,
      project: 'Internal',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });

    it('runs the digest only when there is mail', async () => {
      const skill = shipped('skills', 'seed.inbox.recent');
      dbOperations.setCollection('skills', [{ ...skill, id: 'seed.inbox.recent', enabled: true }]);
      dbOperations.setCollection('inboxMessages', [
        {
          id: 'm1',
          from: 'a@test',
          subject: 'Hello',
          createdAt: '2026-10-01T09:00:00.000Z',
          read: false,
          folder: 'inbox',
        },
      ]);
      const { services } = makeServices();
      const workflow = asWorkflow('seed.workflow.digest-if-anything', 'wf-shipped-digest');

      const run = await services.runWorkflow(workflow as never, 'manual');

      // The skill node's own shape: `{ operation, result }` — the input to the branch's left side.
      expect(outputOf(run).recent).toMatchObject({ operation: 'inbox.recent', result: { count: 1 } });
      expect(outputOf(run).any).toMatchObject({ result: true });
      // The false arm is skipped rather than running a second note…
      expect(outputOf(run).quiet).toMatchObject({ skipped: true, reason: 'No live upstream path' });
      // …and the digest carries the model's answer, so `{{summary.text}}` resolved.
      expect(outputOf(run).digest).toEqual({ note: expect.stringContaining('Summarise the messages below') });
    });

    it('runs the batch loop once per item through its shipped body', async () => {
      const body = asWorkflow('seed.workflow.summarise-one', 'seed.workflow.summarise-one');
      dbOperations.setCollection('workflows', [body]);
      dbOperations.setCollection('workflowRuns', []);
      const { services } = makeServices();

      const run = await services.runWorkflow(
        asWorkflow('seed.workflow.batch-summarise', 'wf-shipped-batch') as never,
        'manual',
        {
          items: ['first item', 'second item'],
        },
      );

      expect(outputOf(run).each).toMatchObject({ iterations: 2, truncated: false });
      const childRuns = dbOperations
        .getCollection('workflowRuns')
        .filter((entry) => entry.workflowId === (body.id as string));
      expect(childRuns).toHaveLength(2);
      // Each item reached the body's prompt, which is what `{{item}}` is for.
      expect(JSON.stringify(childRuns[0]?.output)).toContain('first item');
      expect(outputOf(run).note).toMatchObject({
        note: expect.stringContaining('Summarised 2 item(s)'),
      });
    });
  });

  describe('job-event emission', () => {
    it('completes a run even when the job-event listener throws', async () => {
      // `emitJobEvent` already never rejects; this also contains a throwing listener, so a
      // job that could not be started never turns a finished run into a failed one.
      const { services } = makeServices(undefined, undefined, () => {
        throw new Error('dispatcher down');
      });
      const workflow = makeWorkflow('wf-emit-throws', [{ id: 't1', type: 'model.text', label: 'llm', config: {} }]);

      const run = await services.runWorkflow(workflow as never, 'manual');

      expect(run.status).toBe('completed');
    });
  });
});
