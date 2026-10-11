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
  app.use('/api/skills', createSkillsRouter());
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
  beforeEach(() => {
    vi.mocked(httpSkillExecutor.executeHttpSkillRequest).mockClear();
    vi.mocked(httpSkillExecutor.executeHttpSkillRequest).mockResolvedValue({ status: 200, result: { ok: true } });
  });

  it('runs an enabled HTTP skill and returns its status and result', async () => {
    seedSkill({ id: 'ok' });

    const res = await apiRequest(app)
      .post('/api/skills/ok/execute')
      .send({ input: { q: 'x' } })
      .expect(200);

    expect(res.body.data).toEqual({ status: 200, result: { ok: true } });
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

  it('400s a skill that is not an HTTP skill', async () => {
    seedSkill({ id: 'internal', executionType: 'workflow' });

    const res = await apiRequest(app).post('/api/skills/internal/execute').send({}).expect(400);

    expect(res.body.error).toBe('Not an HTTP skill or missing endpoint');
    expect(httpSkillExecutor.executeHttpSkillRequest).not.toHaveBeenCalled();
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

describe('skill CRUD', () => {
  it('creates and lists a skill', async () => {
    const res = await apiRequest(app).post('/api/skills').send({ name: 'Summarizer' }).expect(201);

    expect(res.body.data).toMatchObject({ name: 'Summarizer' });
    const list = await apiRequest(app).get('/api/skills').expect(200);
    expect((list.body.data as Skill[]).map((skill) => skill.name)).toContain('Summarizer');
  });
});
