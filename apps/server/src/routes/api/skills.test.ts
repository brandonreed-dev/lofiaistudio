import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Express } from 'express';
import type { Skill } from '@lofiaistudio/shared';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { apiRequest } from '../../test-utils/transportAuth.js';

/**
 * Tests for the skill routes.
 *
 * It was at 31.3% — 24 uncovered lines, and they are all in `POST /skills/:id/execute`,
 * which is the half of the file that does anything beyond the shared CRUD helper. The
 * route is a guard ladder in front of `executeHttpSkillRequest`, so the tests are about
 * what it refuses rather than what it runs.
 *
 * The executor is stubbed: it makes outbound HTTP requests and has its own tests
 * (`httpSkillExecutor.test.ts`). What matters here is that the route hands it the right
 * skill and input, and shapes the answer.
 */
vi.mock('../../httpSkillExecutor.js', () => ({
  executeHttpSkillRequest: vi.fn(async () => ({ status: 200, result: { ok: true } })),
}));

let createSkillsRouter: typeof import('./skills.js').createSkillsRouter;
let httpSkillExecutor: typeof import('../../httpSkillExecutor.js');
let repos: typeof import('../../services/repositories/index.js');
let app: Express;
let root: string;

/**
 * Stands in for the real runner, so the workflow branch is tested without a graph.
 *
 * The route takes it as a dependency precisely so a skill-triggered run goes through the
 * one runner rather than a second execution path — and so this file can assert the
 * dispatch without building a workflow.
 */
const runWorkflow = vi.fn(async (workflow: { id: string; name?: string }) => ({
  id: 'run-1',
  workflowId: workflow.id,
  workflowName: workflow.name ?? workflow.id,
  status: 'completed' as const,
  trigger: 'manual' as const,
  startedAt: new Date().toISOString(),
}));

beforeAll(async () => {
  // Point the DB at a throwaway config dir *before* importing (the db module
  // resolves its path at import time and must not read the dev machine's data).
  root = mkdtempSync(join(tmpdir(), 'lofi-skills-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  ({ createSkillsRouter } = await import('./skills.js'));
  httpSkillExecutor = await import('../../httpSkillExecutor.js');
  repos = await import('../../services/repositories/index.js');

  app = express();
  app.use(express.json());
  app.use('/api/skills', createSkillsRouter({ runWorkflow }));
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

/** Stores a skill directly, so a test only names the fields it cares about. */
function seedSkill(overrides: Partial<Skill> & { id: string }): Skill {
  const skill = {
    name: overrides.id,
    enabled: true,
    executionType: 'http',
    endpoint: 'https://skills.test/run',
    ...overrides,
  } as Skill;
  repos.skillRepository.add(skill as never);
  return skill;
}

describe('POST /api/skills/:id/execute', () => {
  /** The runs recorded for one skill — the panel's figures come from these. */
  const recordedRuns = (skillId: string) => repos.skillRunRepository.list().filter((run) => run.skillId === skillId);

  beforeEach(() => {
    vi.mocked(httpSkillExecutor.executeHttpSkillRequest).mockClear();
    vi.mocked(httpSkillExecutor.executeHttpSkillRequest).mockResolvedValue({ status: 200, result: { ok: true } });
    runWorkflow.mockClear();
    // The store is shared by the whole file, so a run left by an earlier test would be
    // counted by a later one.
    repos.skillRunRepository.replace([]);
  });

  it('runs an enabled HTTP skill and returns its status and result', async () => {
    seedSkill({ id: 'ok' });

    const res = await apiRequest(app)
      .post('/api/skills/ok/execute')
      .send({ input: { q: 'x' } })
      .expect(200);

    // `kind` is what lets the panel's Test tab render the answer per execution type.
    expect(res.body.data).toEqual({ kind: 'http', status: 200, result: { ok: true } });
    expect(recordedRuns('ok')[0]).toMatchObject({ trigger: 'panel', status: 'completed', httpStatus: 200 });
  });

  it('hands the executor the stored skill and the request input', async () => {
    seedSkill({ id: 'args', endpoint: 'https://skills.test/args' });

    await apiRequest(app)
      .post('/api/skills/args/execute')
      .send({ input: { q: 'hello' } })
      .expect(200);

    expect(httpSkillExecutor.executeHttpSkillRequest).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'args', endpoint: 'https://skills.test/args' }),
      { q: 'hello' },
      undefined,
    );
  });

  it('defaults the input to an empty object when the body has none', async () => {
    // A skill with no arguments is still callable; the executor should not receive
    // `undefined` where it expects a record.
    seedSkill({ id: 'noargs' });

    await apiRequest(app).post('/api/skills/noargs/execute').send({}).expect(200);

    expect(httpSkillExecutor.executeHttpSkillRequest).toHaveBeenCalledWith(expect.anything(), {}, undefined);
  });

  it('404s a skill that does not exist', async () => {
    const res = await apiRequest(app).post('/api/skills/absent/execute').send({}).expect(404);

    expect(res.body.error).toBe('Skill not found or disabled');
    expect(httpSkillExecutor.executeHttpSkillRequest).not.toHaveBeenCalled();
  });

  it('404s a skill that is disabled', async () => {
    // Disabling a skill has to stop it executing, not just hide it from the list.
    seedSkill({ id: 'off', enabled: false });

    const res = await apiRequest(app).post('/api/skills/off/execute').send({}).expect(404);

    expect(res.body.error).toBe('Skill not found or disabled');
    expect(httpSkillExecutor.executeHttpSkillRequest).not.toHaveBeenCalled();
  });

  it('runs a workflow skill through the injected runner and records the run', async () => {
    seedSkill({ id: 'wf', executionType: 'workflow', workflowId: 'w1' });
    repos.workflowRepository.add({ id: 'w1', name: 'Nested' } as never);

    const res = await apiRequest(app)
      .post('/api/skills/wf/execute')
      .send({ input: { q: 'x' } })
      .expect(200);

    expect(runWorkflow).toHaveBeenCalledWith(expect.objectContaining({ id: 'w1' }), 'manual', { q: 'x' });
    expect(res.body.data).toMatchObject({ kind: 'workflow', run: { workflowId: 'w1' } });
    // No duration: the nested run carries its own in `workflowRuns`, so this skill's
    // latency is never a mix of the trigger's clock and the workflow's.
    const run = recordedRuns('wf')[0];
    expect(run).toMatchObject({ status: 'completed', trigger: 'panel' });
    expect('durationMs' in (run ?? {})).toBe(false);
  });

  it("records the nested run's failure as the skill's failure", async () => {
    seedSkill({ id: 'wf-fail', executionType: 'workflow', workflowId: 'w2' });
    repos.workflowRepository.add({ id: 'w2', name: 'Broken' } as never);
    runWorkflow.mockResolvedValueOnce({
      id: 'run-2',
      workflowId: 'w2',
      workflowName: 'Broken',
      status: 'failed',
      trigger: 'manual',
      startedAt: new Date().toISOString(),
      error: 'node blew up',
    } as never);

    await apiRequest(app).post('/api/skills/wf-fail/execute').send({}).expect(200);

    expect(recordedRuns('wf-fail')[0]).toMatchObject({ status: 'failed', error: 'node blew up' });
  });

  it('400s a workflow skill that names no workflow', async () => {
    seedSkill({ id: 'wf-noid', executionType: 'workflow', workflowId: '' });

    const res = await apiRequest(app).post('/api/skills/wf-noid/execute').send({}).expect(400);

    expect(res.body.error).toBe('This skill names no workflow to run');
    expect(runWorkflow).not.toHaveBeenCalled();
    // Refused before anything was recorded, so the run log has no phantom row.
    expect(recordedRuns('wf-noid')).toEqual([]);
  });

  it('400s a workflow skill whose workflow is gone', async () => {
    seedSkill({ id: 'wf-gone', executionType: 'workflow', workflowId: 'deleted' });

    const res = await apiRequest(app).post('/api/skills/wf-gone/execute').send({}).expect(400);

    expect(res.body.error).toBe('Workflow not found: deleted');
    expect(recordedRuns('wf-gone')).toEqual([]);
  });

  it('records a skip for an internal skill rather than claiming it ran', async () => {
    seedSkill({ id: 'internal-skip', executionType: 'internal' });

    const res = await apiRequest(app).post('/api/skills/internal-skip/execute').send({}).expect(200);

    expect(res.body.data).toMatchObject({ kind: 'internal' });
    expect(recordedRuns('internal-skip')[0]).toMatchObject({ status: 'skipped' });
  });

  describe('studio skills', () => {
    /** Installs the late-bound executor the API router installs in a real boot. */
    async function installExecutor(runWorkflow = vi.fn() as never) {
      const executor = await import('../../services/skills/studioSkillExecutor.js');
      executor.installStudioSkillExecutor({
        adapterRegistry: {
          getStatuses: async () => [{ type: 'ollama', connected: true, endpoint: 'http://x', models: [] }],
        } as never,
        runWorkflow,
      });
    }

    it('runs the operation and answers it with the result', async () => {
      await installExecutor();
      seedSkill({ id: 'studio-ok', executionType: 'studio', operation: 'studio.runtime_status' });

      const res = await apiRequest(app).post('/api/skills/studio-ok/execute').send({}).expect(200);

      expect(res.body.data).toMatchObject({ kind: 'studio', operation: 'studio.runtime_status' });
      expect(res.body.data.label).toBe('Runtime status');
      // The run is recorded with a duration: a studio operation really does the work here.
      expect(recordedRuns('studio-ok')[0]).toMatchObject({ status: 'completed', trigger: 'panel' });
      expect(typeof recordedRuns('studio-ok')[0]?.durationMs).toBe('number');
    });

    it('reports a refused operation as a 400 with its reason', async () => {
      await installExecutor();
      seedSkill({ id: 'studio-fail', executionType: 'studio', operation: 'studio.run_workflow' });

      const res = await apiRequest(app)
        .post('/api/skills/studio-fail/execute')
        .send({ input: { workflowId: 'gone' } })
        .expect(400);

      expect(res.body.error).toContain('No workflow with id gone');
      expect(recordedRuns('studio-fail')[0]).toMatchObject({ status: 'failed' });
    });

    it('refuses an operation that is not a string', async () => {
      const res = await apiRequest(app)
        .post('/api/skills')
        .send({ name: 'bad-op', executionType: 'studio', operation: 42 })
        .expect(400);

      expect(res.body.error).toBe('operation must be a string');
    });

    it('keeps the stored operation when an update does not name one', async () => {
      // A `PUT` merges, so the validator has to judge the record the patch would produce.
      const created = await apiRequest(app)
        .post('/api/skills')
        .send({ name: 'keeps-op', executionType: 'studio', operation: 'calendar.list' })
        .expect(201);
      const id = created.body.data.id as string;

      const res = await apiRequest(app).put(`/api/skills/${id}`).send({ description: 'Updated.' }).expect(200);

      expect(res.body.data).toMatchObject({ operation: 'calendar.list', description: 'Updated.' });
    });
  });

  it('400s an HTTP skill with no endpoint', async () => {
    seedSkill({ id: 'noendpoint', endpoint: '' });

    const res = await apiRequest(app).post('/api/skills/noendpoint/execute').send({}).expect(400);

    expect(res.body.error).toBe('Not an HTTP skill or missing endpoint');
  });

  it('400s an endpoint that is only whitespace', async () => {
    // `.trim()` is the check, so a whitespace-only endpoint is as missing as an empty one.
    seedSkill({ id: 'blank', endpoint: '   ' });

    const res = await apiRequest(app).post('/api/skills/blank/execute').send({}).expect(400);

    expect(res.body.error).toBe('Not an HTTP skill or missing endpoint');
  });

  it('reports a failing execution as a 400 with its message', async () => {
    // A skill that fails is the caller's problem to see, not a 500 -- the request was
    // understood, the remote end just did not like it.
    seedSkill({ id: 'fails' });
    vi.mocked(httpSkillExecutor.executeHttpSkillRequest).mockRejectedValueOnce(new Error('skill returned 422'));

    const res = await apiRequest(app).post('/api/skills/fails/execute').send({}).expect(400);

    expect(res.body).toMatchObject({ success: false, error: 'skill returned 422' });
  });

  it('passes a non-Error rejection through to the envelope as a string', async () => {
    seedSkill({ id: 'throws' });
    vi.mocked(httpSkillExecutor.executeHttpSkillRequest).mockRejectedValueOnce('plain string failure');

    const res = await apiRequest(app).post('/api/skills/throws/execute').send({}).expect(400);

    expect(res.body.error).toBe('plain string failure');
  });
});

describe('skill versions', () => {
  const versionsOf = (skillId: string) => repos.skillVersionRepository.list().filter((v) => v.skillId === skillId);
  const storedSkill = (id: string) => repos.skillRepository.list().find((s) => s.id === id);

  beforeEach(() => {
    repos.skillVersionRepository.replace([]);
  });

  /** Creates a skill and returns its id. */
  async function makeSkill(payload: Record<string, unknown>): Promise<string> {
    const res = await apiRequest(app).post('/api/skills').send(payload).expect(201);
    return res.body.data.id as string;
  }

  it("publishes the skill's current body, numbered from 1", async () => {
    const id = await makeSkill({
      name: 'versioned',
      category: 'Web',
      executionType: 'http',
      endpoint: 'https://a.test/run',
    });

    const res = await apiRequest(app).post(`/api/skills/${id}/versions`).send({ note: 'first cut' }).expect(201);

    expect(res.body.data).toMatchObject({
      skillId: id,
      versionNumber: 1,
      name: 'versioned',
      endpoint: 'https://a.test/run',
      note: 'first cut',
    });
    // Provenance and the retired counters are not part of a version.
    expect(res.body.data.source).toBeUndefined();
    expect(res.body.data.runs7d).toBeUndefined();
  });

  it('numbers the next version one higher', async () => {
    const id = await makeSkill({ name: 'numbered' });

    await apiRequest(app).post(`/api/skills/${id}/versions`).send({}).expect(201);
    const second = await apiRequest(app).post(`/api/skills/${id}/versions`).send({}).expect(201);

    expect(second.body.data.versionNumber).toBe(2);
    expect(
      versionsOf(id)
        .map((v) => v.versionNumber)
        .sort(),
    ).toEqual([1, 2]);
  });

  it("lists one skill's versions newest first", async () => {
    const id = await makeSkill({ name: 'listed' });
    await apiRequest(app).post(`/api/skills/${id}/versions`).send({ note: 'one' }).expect(201);
    await apiRequest(app).post(`/api/skills/${id}/versions`).send({ note: 'two' }).expect(201);

    const res = await apiRequest(app).get(`/api/skills/${id}/versions`).expect(200);

    expect((res.body.data as Array<{ versionNumber: number }>).map((v) => v.versionNumber)).toEqual([2, 1]);
  });

  it('restores a version, clearing a field the version never had', async () => {
    // v1 is an internal skill with no endpoint; the skill later gains one. Restoring v1 has
    // to *remove* it — a restore that kept the newer endpoint would not be a restore.
    const id = await makeSkill({ name: 'restored', executionType: 'internal' });
    const published = await apiRequest(app).post(`/api/skills/${id}/versions`).send({}).expect(201);

    await apiRequest(app)
      .put(`/api/skills/${id}`)
      .send({ executionType: 'http', endpoint: 'https://later.test/run' })
      .expect(200);
    expect(storedSkill(id)?.endpoint).toBe('https://later.test/run');

    const res = await apiRequest(app)
      .post(`/api/skills/${id}/versions/${published.body.data.id}/restore`)
      .send({})
      .expect(200);

    expect(res.body.data.executionType).toBe('internal');
    // Read back through the store: the key is gone, not merely undefined in the response.
    expect(storedSkill(id)?.endpoint).toBeUndefined();
    expect('endpoint' in (storedSkill(id) ?? {})).toBe(false);
  });

  it('logs the restore', async () => {
    const id = await makeSkill({ name: 'logged' });
    const published = await apiRequest(app).post(`/api/skills/${id}/versions`).send({}).expect(201);

    await apiRequest(app).post(`/api/skills/${id}/versions/${published.body.data.id}/restore`).send({}).expect(200);

    const events = repos.activityRepository.list().filter((event) => event.type === 'skill.version.restored');
    expect(events[events.length - 1]).toMatchObject({ entityType: 'skills', entityId: id, status: 'info' });
  });

  it('404s a version that belongs to another skill', async () => {
    const mine = await makeSkill({ name: 'mine' });
    const theirs = await makeSkill({ name: 'theirs' });
    const published = await apiRequest(app).post(`/api/skills/${theirs}/versions`).send({}).expect(201);

    // The id exists, but not for *this* skill — so it is a 404 rather than a cross-skill write.
    const res = await apiRequest(app)
      .post(`/api/skills/${mine}/versions/${published.body.data.id}/restore`)
      .send({})
      .expect(404);

    expect(res.body.error).toBe('Version not found');
  });

  it('404s publishing for a skill that does not exist', async () => {
    await apiRequest(app).post('/api/skills/absent/versions').send({}).expect(404);
  });

  it('404s a restore for a skill that does not exist', async () => {
    const res = await apiRequest(app).post('/api/skills/absent/versions/v1/restore').send({}).expect(404);

    expect(res.body.error).toBe('Skill not found: absent');
  });

  it('404s a restore whose write matched no row', async () => {
    // The lookup found both the skill and the version, but the write reported nothing.
    // The route refuses rather than answering with a record it did not store.
    const id = await makeSkill({ name: 'race' });
    const published = await apiRequest(app).post(`/api/skills/${id}/versions`).send({}).expect(201);
    const spy = vi.spyOn(repos.skillRepository, 'update').mockReturnValueOnce(undefined);

    const res = await apiRequest(app)
      .post(`/api/skills/${id}/versions/${published.body.data.id}/restore`)
      .send({})
      .expect(404);

    expect(res.body.error).toBe(`Skill not found: ${id}`);
    spy.mockRestore();
  });

  it('reports a publish failure instead of a silent success', async () => {
    const id = await makeSkill({ name: 'publish-fails' });
    const spy = vi.spyOn(repos.skillVersionRepository, 'add').mockImplementationOnce(() => {
      throw new Error('store is read-only');
    });

    const res = await apiRequest(app).post(`/api/skills/${id}/versions`).send({}).expect(500);

    expect(res.body.error).toBe('store is read-only');
    spy.mockRestore();
  });

  it('reports a version-list failure', async () => {
    const id = await makeSkill({ name: 'list-fails' });
    const spy = vi.spyOn(repos.skillVersionRepository, 'list').mockImplementationOnce(() => {
      throw new Error('store unavailable');
    });

    const res = await apiRequest(app).get(`/api/skills/${id}/versions`).expect(500);

    expect(res.body.error).toBe('store unavailable');
    spy.mockRestore();
  });

  it('reports a restore failure', async () => {
    const id = await makeSkill({ name: 'restore-fails' });
    const published = await apiRequest(app).post(`/api/skills/${id}/versions`).send({}).expect(201);
    const spy = vi.spyOn(repos.skillRepository, 'update').mockImplementationOnce(() => {
      throw new Error('write refused');
    });

    const res = await apiRequest(app)
      .post(`/api/skills/${id}/versions/${published.body.data.id}/restore`)
      .send({})
      .expect(500);

    expect(res.body.error).toBe('write refused');
    spy.mockRestore();
  });
});

describe('skill CRUD', () => {
  it('creates and lists a skill', async () => {
    const res = await apiRequest(app).post('/api/skills').send({ name: 'Summarizer' }).expect(201);

    expect(res.body.data).toMatchObject({ name: 'Summarizer' });
    const list = await apiRequest(app).get('/api/skills').expect(200);
    expect((list.body.data as Skill[]).map((skill) => skill.name)).toContain('Summarizer');
  });

  it('refuses an http skill with no usable endpoint', async () => {
    // A row that fails on every run — and that the panel could only render as
    // "unavailable" — is refused at the write instead.
    const res = await apiRequest(app)
      .post('/api/skills')
      .send({ name: 'no-endpoint', executionType: 'http', endpoint: '   ' })
      .expect(400);

    expect(res.body.error).toBe('an http skill needs an endpoint');
  });

  it('refuses a workflow skill with no workflowId', async () => {
    const res = await apiRequest(app)
      .post('/api/skills')
      .send({ name: 'no-workflow', executionType: 'workflow' })
      .expect(400);

    expect(res.body.error).toBe('a workflow skill needs a workflowId');
  });

  it('refuses an executionType outside the union', async () => {
    const res = await apiRequest(app)
      .post('/api/skills')
      .send({ name: 'telepathy', executionType: 'telepathy' })
      .expect(400);

    // The list is the shared table's, so it grew a member when `studio` landed — deliberately,
    // and the message names every kind the write will accept.
    expect(res.body.error).toBe('executionType must be one of: http, workflow, studio, internal');
  });

  it('refuses a studio skill with no operation', async () => {
    // A studio row with nothing to run would fail on every call, so it is refused here rather
    // than rendered by the panel as "unavailable".
    const res = await apiRequest(app)
      .post('/api/skills')
      .send({ name: 'no-operation', executionType: 'studio' })
      .expect(400);

    expect(res.body.error).toContain('a studio skill needs an operation');
  });

  it('refuses a studio skill naming an operation this build does not have', async () => {
    const res = await apiRequest(app)
      .post('/api/skills')
      .send({ name: 'upscaler', executionType: 'studio', operation: 'image.upscale' })
      .expect(400);

    expect(res.body.error).toContain('a studio skill needs an operation');
  });

  it('refuses a project attribution the scope filter could not read', async () => {
    // A skill whose `scope` was a typo would be silently project-bound and vanish from every other
    // project, which is invisible from the panel — so the write names the field instead.
    const badScope = await apiRequest(app)
      .post('/api/skills')
      .send({ name: 'scoped', scope: 'everywhere' })
      .expect(400);
    expect(badScope.body.error).toBe("scope must be 'global' or 'project'");

    const badId = await apiRequest(app).post('/api/skills').send({ name: 'scoped', projectId: 7 }).expect(400);
    expect(badId.body.error).toBe('projectId must be a string');
  });

  it('stores the attribution a create names', async () => {
    const res = await apiRequest(app)
      .post('/api/skills')
      .send({ name: 'Scoped skill', projectId: 'project-lofiaistudio', scope: 'project' })
      .expect(201);

    expect(res.body.data).toMatchObject({ projectId: 'project-lofiaistudio', scope: 'project' });
  });

  it('accepts a studio skill with a real operation', async () => {
    const res = await apiRequest(app)
      .post('/api/skills')
      .send({ name: 'summarise', executionType: 'studio', operation: 'text.complete' })
      .expect(201);

    expect(res.body.data).toMatchObject({ executionType: 'studio', operation: 'text.complete' });
  });

  it('refuses a non-boolean enabled', async () => {
    // `"false"` reads as *checked* to a human and as truthy to a check.
    const res = await apiRequest(app).post('/api/skills').send({ name: 'stringy', enabled: 'false' }).expect(400);

    expect(res.body.error).toBe('enabled must be a boolean');
  });

  it('refuses a configSchema that is not an object', async () => {
    const res = await apiRequest(app)
      .post('/api/skills')
      .send({ name: 'bad-schema', configSchema: 'nope' })
      .expect(400);

    expect(res.body.error).toBe('configSchema must be an object');
  });

  it('refuses a method outside the union', async () => {
    const res = await apiRequest(app).post('/api/skills').send({ name: 'bad-method', method: 'PATCH' }).expect(400);

    expect(res.body.error).toBe('method must be one of: GET, POST');
  });

  it('refuses a non-string category', async () => {
    const res = await apiRequest(app).post('/api/skills').send({ name: 'bad-category', category: 5 }).expect(400);

    expect(res.body.error).toBe('category must be a string');
  });

  it('refuses a non-string endpoint', async () => {
    const res = await apiRequest(app).post('/api/skills').send({ name: 'bad-endpoint', endpoint: 5 }).expect(400);

    expect(res.body.error).toBe('endpoint must be a string');
  });

  it('refuses a non-string workflowId', async () => {
    const res = await apiRequest(app).post('/api/skills').send({ name: 'bad-workflow', workflowId: 5 }).expect(400);

    expect(res.body.error).toBe('workflowId must be a string');
  });

  it('refuses an array where an object is required', async () => {
    // `isRecord` rejects an array as well as a scalar: an array passes `typeof === 'object'`,
    // and a JSON array is not a parameter schema.
    const res = await apiRequest(app)
      .post('/api/skills')
      .send({ name: 'array-schema', runInputDefaults: ['nope'] })
      .expect(400);

    expect(res.body.error).toBe('runInputDefaults must be an object');
  });

  it('refuses a whitespace-only workflowId', async () => {
    // The check is `.trim()`, so a workflow skill cannot be pointed at a blank id.
    const res = await apiRequest(app)
      .post('/api/skills')
      .send({ name: 'blank-workflow', executionType: 'workflow', workflowId: '   ' })
      .expect(400);

    expect(res.body.error).toBe('a workflow skill needs a workflowId');
  });

  it('judges a partial update against the row it would produce', async () => {
    const created = await apiRequest(app)
      .post('/api/skills')
      .send({ name: 'partial', executionType: 'http', endpoint: 'https://a.test/run' })
      .expect(201);

    // The patch names no endpoint, so it must be judged against the stored one.
    await apiRequest(app).put(`/api/skills/${created.body.data.id}`).send({ category: 'Web' }).expect(200);
  });

  it('still refuses an update that would leave an http skill without an endpoint', async () => {
    const created = await apiRequest(app)
      .post('/api/skills')
      .send({ name: 'blank-out', executionType: 'http', endpoint: 'https://a.test/run' })
      .expect(201);

    const res = await apiRequest(app).put(`/api/skills/${created.body.data.id}`).send({ endpoint: '  ' }).expect(400);

    expect(res.body.error).toBe('an http skill needs an endpoint');
  });
});
