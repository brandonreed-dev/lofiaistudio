import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Skill } from '@lofiaistudio/shared';

/**
 * Tests for the skill-backed agent tools.
 *
 * These were at 5%: `buildOllamaToolsFromSkills` decides what the model is even
 * told it can call, and `invokeSkillForAgentChat` decides what happens when it
 * does. The repositories are stubbed rather than seeded — this file is about the
 * mapping, not about storage.
 */
const mocks = vi.hoisted(() => ({
  agents: [] as Array<{ id: string; skillIds?: string[] }>,
  skills: [] as Skill[],
  executeHttpSkillRequest: vi.fn(),
}));

vi.mock('../services/repositories/index.js', () => ({
  agentRepository: { list: () => mocks.agents },
  skillRepository: { list: () => mocks.skills },
}));

vi.mock('../httpSkillExecutor.js', () => ({
  executeHttpSkillRequest: mocks.executeHttpSkillRequest,
}));

import { buildOllamaToolsFromSkills, invokeSkillForAgentChat, loadEnabledAgentSkills } from './skillTools.js';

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
  });

  it('says an internal skill has nothing to run rather than pretending it ran', async () => {
    const result = await invokeSkillForAgentChat(skill({ executionType: 'internal', name: 'Local' }), {}, '');

    expect(result).toEqual({ note: 'Internal skill — no automatic execution in chat', skillName: 'Local' });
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
});
