import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, describe, expect, it } from 'vitest';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';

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

function makeServices(registry: unknown = makeFakeAdapterRegistry(makeFakeTextAdapter())) {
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
    },
    new CloudAdapterRegistry(),
  );
  return { services, activities };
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

    it('persists output.database nodes into the workflowResults collection', async () => {
      const { services } = makeServices();
      const workflow = makeWorkflow('wf-db', [
        { id: 'd1', type: 'output.database', label: 'db', config: { label: 'Saved results' } },
      ]);

      const run = await services.runWorkflow(workflow as never, 'manual');

      expect(outputOf(run).d1).toMatchObject({ saved: true, label: 'Saved results' });
      expect(dbOperations.getCollection<Row>('workflowResults').some((r) => r.label === 'Saved results')).toBe(
        true,
      );
    });
  });

  describe('skipped results for unavailable runtimes and missing entities', () => {
    it('skips model.text when no Ollama adapter is registered', async () => {
      const { services } = makeServices(emptyRegistry());
      const workflow = makeWorkflow('wf-text-skip', [
        { id: 't1', type: 'model.text', label: 'llm', config: {} },
      ]);

      const run = await services.runWorkflow(workflow as never, 'manual');

      expect(run.status).toBe('completed');
      expect(outputOf(run).t1).toEqual({
        skipped: true,
        reason: 'Ollama unavailable or no text model selected',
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
      const workflow = makeWorkflow('wf-text-ok', [
        { id: 't1', type: 'model.text', label: 'llm', config: {} },
      ]);

      const run = await services.runWorkflow(workflow as never, 'manual');

      // The fake adapter answers `completed: <prompt>`; with no prompt in the
      // node config or input, the workflow description is used.
      expect(outputOf(run).t1).toEqual({ text: 'completed: Test workflow' });
    });
  });

  describe('model resolution delegation (Step 9 target)', () => {
    it('returns the adapter + model reported by the registry', async () => {
      const { services } = makeServices();

      const audio = await services.getAudioModel('fake-text-model');
      expect(audio?.model.id).toBe('fake-text-model');

      const video = await services.getVideoModel('fake-text-model');
      expect(video?.model.id).toBe('fake-text-model');
    });

    it('returns undefined when the registry cannot resolve the model', async () => {
      const { services } = makeServices(emptyRegistry());

      expect(await services.getAudioModel('nope')).toBeUndefined();
      expect(await services.getVideoModel('nope')).toBeUndefined();
    });

    it('applies no modality filtering today (weaker than modelResolver)', async () => {
      const { services } = makeServices();

      // `getAudioModel` happily returns an *image* model — Step 9 replaces these
      // helpers with resolveAudioModel/resolveVideoModel, which reject it.
      const mismatched = await services.getAudioModel('fake-image-model');
      expect(mismatched?.model.modality).toBe('image');
    });
  });
});
