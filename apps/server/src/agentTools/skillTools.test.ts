import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Skill } from '@lofiaistudio/shared';

/**
 * Point the store at a throwaway directory **before** the module graph loads.
 *
 * This suite stubs every repository, but `.js`/`db` sit on the import path of the modules
 * under test, so the real store opened — the user's own database, from a test. That is both a
 * write hazard and a lock race with any other process using it, which is how it first showed
 * up here (`disk I/O error` on a run where the store was busy). Same fix, same reason as
 * P-1 in `docs/refactor/15-projects-sprint.md`: the env var has to be set before the dynamic
 * import, because a static import is hoisted above every statement in the file.
 */
const configDir = mkdtempSync(join(tmpdir(), 'lofiai-skill-tools-'));
process.env.LOFIAISTUDIO_CONFIG_DIR = configDir;

const { cleanupIsolatedStore } = await import('../test-utils/cleanupStore.js');

/**
 * Tests for the skill-backed agent tools.
 *
 * These were at 5%: `buildOllamaToolsFromSkills` decides what the model is even
 * told it can call, and `invokeSkillForAgentChat` decides what happens when it
 * does. The repositories are stubbed rather than seeded — this file is about the
 * mapping, not about storage.
 */
const mocks = vi.hoisted(() => ({
  agents: [] as Array<{ id: string; skillIds?: string[]; projectId?: string }>,
  skills: [] as Skill[],
  executeHttpSkillRequest: vi.fn(),
  measureSkillRun: vi.fn(),
  recordSkillRun: vi.fn(),
}));

vi.mock('../services/repositories/index.js', () => ({
  agentRepository: { list: () => mocks.agents },
  skillRepository: { list: () => mocks.skills },
  // The attribution lookup: with no projects stored, every agent resolves to Internal, which is
  // exactly what this suite's fixtures are (they carry no project field).
  projectRepository: { list: () => [] },
}));

vi.mock('../httpSkillExecutor.js', () => ({
  executeHttpSkillRequest: mocks.executeHttpSkillRequest,
}));

/**
 * The recorder is stubbed to a pass-through. This file is about the tool *mapping*;
 * `services/skills/skillRunRecorder.test.ts` owns the recording rules. The two spies are
 * asserted here only to pin that an agent call records a run, and with which provenance.
 */
vi.mock('../services/skills/skillRunRecorder.js', () => ({
  measureSkillRun: mocks.measureSkillRun,
  recordSkillRun: mocks.recordSkillRun,
}));

const { buildOllamaToolsFromSkills, invokeSkillForAgentChat, loadEnabledAgentSkills } = await import('./skillTools.js');

afterAll(async () => {
  await cleanupIsolatedStore(configDir);
});

/** A skill with sensible defaults. Extra keys are for the paths under test. */
function skill(overrides: Record<string, unknown> = {}): Skill {
  return {
    id: 'skill-1',
    name: 'Summarise',
    category: 'Text',
    description: '',
    usedBy: 0,
    runs7d: 0,
    avgLatency: '—',
    cost: 'Free',
    enabled: true,
    executionType: 'internal',
    ...overrides,
  } as Skill;
}

/** The tool object `buildOllamaToolsFromSkills` emits. */
type OllamaTool = { function: { name: string; description: string; parameters: Record<string, unknown> } };

function firstTool(tools: unknown[]): OllamaTool {
  const tool = tools[0] as OllamaTool | undefined;
  if (!tool) throw new Error('No tool was built');
  return tool;
}

beforeEach(() => {
  mocks.agents = [];
  mocks.skills = [];
  mocks.executeHttpSkillRequest.mockReset();
  mocks.recordSkillRun.mockReset();
  mocks.measureSkillRun.mockReset();
  // Faithful pass-through. The real wrapper resolves the `httpStatus` picker against
  // the result before recording it, so this stub does too — a stub that skipped the
  // picker left it uncovered *and* left the recorded status unasserted, which is the
  // mock-fidelity trap `refactor/08` records.
  mocks.measureSkillRun.mockImplementation(async (meta: { httpStatus?: unknown }, fn: () => Promise<unknown>) => {
    const result = await fn();
    const spec = meta.httpStatus;
    const status = typeof spec === 'function' ? (spec as (out: unknown) => number | undefined)(result) : spec;
    mocks.recordSkillRun({ ...meta, httpStatus: status });
    return result;
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('buildOllamaToolsFromSkills', () => {
  it('returns nothing for no skills', () => {
    expect(buildOllamaToolsFromSkills([])).toEqual({ tools: [], toolNameToSkillId: new Map() });
  });

  it('sanitises the skill id into a function name and maps it back', () => {
    // Model-facing tool names have to be identifier-safe, so the id is rewritten
    // and the map is the only way back to the real skill.
    const { tools, toolNameToSkillId } = buildOllamaToolsFromSkills([skill({ id: 'skill-a.b:c' })]);

    expect(firstTool(tools).function.name).toBe('s_skill_a_b_c');
    expect(toolNameToSkillId.get('s_skill_a_b_c')).toBe('skill-a.b:c');
  });

  it('joins the skill name and description for the tool description', () => {
    const { tools } = buildOllamaToolsFromSkills([skill({ name: 'Summarise', description: 'Summarise text' })]);

    expect(firstTool(tools).function.description).toBe('Summarise. Summarise text');
  });

  it('still ends the description with a full stop when there is none', () => {
    const { tools } = buildOllamaToolsFromSkills([skill({ name: 'Summarise', description: '' })]);

    expect(firstTool(tools).function.description).toBe('Summarise.');
  });

  it('passes a configSchema straight through as the parameter schema', () => {
    const schema = { type: 'object', properties: { q: { type: 'string' } } };
    const { tools } = buildOllamaToolsFromSkills([skill({ configSchema: schema })]);

    expect(firstTool(tools).function.parameters).toBe(schema);
  });

  it('derives parameters from runInputDefaults, typing numbers as numbers', () => {
    const { tools } = buildOllamaToolsFromSkills([skill({ runInputDefaults: { text: 'x', count: 3 } })]);

    expect(firstTool(tools).function.parameters).toEqual({
      type: 'object',
      properties: {
        text: { type: 'string', description: 'text' },
        count: { type: 'number', description: 'count' },
      },
      required: ['text', 'count'],
    });
  });

  it('falls back to a single free-form query property', () => {
    const { tools } = buildOllamaToolsFromSkills([skill()]);

    expect(firstTool(tools).function.parameters).toEqual({
      type: 'object',
      properties: { query: { type: 'string', description: 'Arguments as JSON string hints' } },
    });
  });
});

describe('loadEnabledAgentSkills', () => {
  it('returns nothing for an undefined agent id', () => {
    expect(loadEnabledAgentSkills(undefined)).toEqual([]);
  });

  it('returns nothing for an unknown agent', () => {
    expect(loadEnabledAgentSkills('ghost')).toEqual([]);
  });

  it('returns nothing when the agent lists no skills', () => {
    mocks.agents = [{ id: 'a1' }];

    expect(loadEnabledAgentSkills('a1')).toEqual([]);
  });

  it('returns only the enabled skills the agent lists', () => {
    mocks.agents = [{ id: 'a1', skillIds: ['s1', 's2', 'missing'] }];
    mocks.skills = [skill({ id: 's1' }), skill({ id: 's2', enabled: false })];

    expect(loadEnabledAgentSkills('a1').map((s) => s.id)).toEqual(['s1']);
  });
});

describe('invokeSkillForAgentChat', () => {
  it('runs an http skill through the executor and reports the status', async () => {
    mocks.executeHttpSkillRequest.mockResolvedValue({ status: 200, result: { ok: true } });

    const result = await invokeSkillForAgentChat(
      skill({ executionType: 'http', endpoint: 'https://example.com' }),
      { a: 1 },
      'http://api',
    );

    expect(result).toEqual({ httpStatus: 200, result: { ok: true } });
    // The run log's `httpStatus` is read from this picker rather than from a second
    // read of the response, and the Skills panel's run table renders it.
    expect(mocks.recordSkillRun).toHaveBeenCalledWith(expect.objectContaining({ httpStatus: 200 }));
  });

  it('says an internal skill has nothing to run rather than pretending it ran', async () => {
    const result = await invokeSkillForAgentChat(skill({ executionType: 'internal', name: 'Local' }), {}, '');

    expect(result).toEqual({ note: 'Internal skill — no automatic execution in chat', skillName: 'Local' });
    // Nothing executed, so the log records a **skip** — a completion here would inflate the
    // Skills panel's run count with work that never happened.
    expect(mocks.recordSkillRun).toHaveBeenCalledWith(
      expect.objectContaining({ skillId: 'skill-1', trigger: 'agent', status: 'skipped' }),
    );
    expect(mocks.measureSkillRun).not.toHaveBeenCalled();
  });

  it('runs a studio operation and hands back its result', async () => {
    // The executor is late-bound, exactly as the API router installs it in a real boot.
    const executor = await import('../services/skills/studioSkillExecutor.js');
    executor.installStudioSkillExecutor({
      adapterRegistry: {
        getStatuses: async () => [{ type: 'ollama', connected: true, endpoint: 'http://x', models: [] }],
      } as never,
      runWorkflow: vi.fn() as never,
    });
    // The recorder stub is a pass-through for this call, so the tool's own code path runs.
    mocks.measureSkillRun.mockImplementationOnce((_meta: unknown, run: () => Promise<unknown>) => run());

    const result = await invokeSkillForAgentChat(
      skill({ executionType: 'studio', operation: 'studio.runtime_status' }),
      {},
      '',
    );

    expect(result).toMatchObject({ operation: 'studio.runtime_status', label: 'Runtime status' });
  });

  it('records the agent and session that called the skill', async () => {
    mocks.executeHttpSkillRequest.mockResolvedValue({ status: 200, result: {} });

    await invokeSkillForAgentChat(skill({ executionType: 'http', endpoint: 'https://example.com' }), {}, '', {
      agentId: 'a1',
      sessionId: 'sess-1',
    });

    expect(mocks.measureSkillRun).toHaveBeenCalledWith(
      expect.objectContaining({ skillId: 'skill-1', trigger: 'agent', agentId: 'a1', sessionId: 'sess-1' }),
      expect.any(Function),
    );
  });

  it('attributes the run to the caller project, without looking the agent up when it is given', async () => {
    mocks.executeHttpSkillRequest.mockResolvedValue({ status: 200, result: {} });

    // A chat request already knows the project it is running in, so the agent lookup is the *fallback* —
    // which is what keeps a run attributable even when the calling agent has since been deleted.
    await invokeSkillForAgentChat(skill({ executionType: 'http', endpoint: 'https://example.com' }), {}, '', {
      agentId: 'a1',
      projectId: 'project-aiclip',
    });

    const meta = mocks.measureSkillRun.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(meta.projectId).toBe('project-aiclip');
  });

  it('falls back to the calling agent project when the origin has none', async () => {
    mocks.executeHttpSkillRequest.mockResolvedValue({ status: 200, result: {} });

    // The chat request did not know the project, so the agent record is the source — which is why the
    // lookup is a fallback rather than a second write path.
    mocks.agents = [{ id: 'a1', projectId: 'project-aiclip' }];
    await invokeSkillForAgentChat(skill({ executionType: 'http', endpoint: 'https://example.com' }), {}, '', {
      agentId: 'a1',
    });

    const meta = mocks.measureSkillRun.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(meta.projectId).toBe('project-aiclip');
  });

  it('leaves an unknown caller out of the run rather than recording undefined', async () => {
    mocks.executeHttpSkillRequest.mockResolvedValue({ status: 200, result: {} });

    await invokeSkillForAgentChat(skill({ executionType: 'http', endpoint: 'https://example.com' }), {}, '');

    const meta = mocks.measureSkillRun.mock.calls[0]?.[0] as Record<string, unknown>;
    // `exactOptionalPropertyTypes` plus `defined()` is what keeps these keys out entirely.
    expect('agentId' in meta).toBe(false);
    expect('sessionId' in meta).toBe(false);
  });

  it('treats an http skill with no endpoint as internal', async () => {
    const result = await invokeSkillForAgentChat(skill({ executionType: 'http' }), {}, '');

    expect(result).toHaveProperty('note');
  });

  it('posts to the workflow run endpoint and returns its data', async () => {
    const fetchMock = vi.fn(async () => ({ status: 200, json: async () => ({ success: true, data: { done: 1 } }) }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await invokeSkillForAgentChat(
      skill({ executionType: 'workflow', workflowId: 'wf 1' }),
      { in: 1 },
      'http://api/',
    );

    expect(result).toEqual({ done: 1 });
    // The trailing slash is normalised away and the id is encoded.
    expect(fetchMock).toHaveBeenCalledWith(
      'http://api/api/workflows/wf%201/run',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('throws the workflow error when the run reports failure', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ status: 500, json: async () => ({ success: false, error: 'boom' }) })),
    );

    await expect(
      invokeSkillForAgentChat(skill({ executionType: 'workflow', workflowId: 'w' }), {}, 'http://api'),
    ).rejects.toThrow('boom');
  });

  it('falls back to the status code when the failure carries no message', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ status: 503, json: async () => ({ success: false }) })),
    );

    await expect(
      invokeSkillForAgentChat(skill({ executionType: 'workflow', workflowId: 'w' }), {}, 'http://api'),
    ).rejects.toThrow('Workflow run failed (503)');
  });

  it('records a non-Error failure by its string form, not as [object Object]', async () => {
    // A rejected fetch can carry anything; the run log has to stay readable.
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject('socket hang up')),
    );

    await expect(
      invokeSkillForAgentChat(skill({ executionType: 'workflow', workflowId: 'w' }), {}, 'http://api'),
    ).rejects.toBe('socket hang up');

    expect(mocks.recordSkillRun).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'failed', error: 'socket hang up' }),
    );
  });
});
