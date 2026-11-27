import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Agent } from '@lofiaistudio/shared';
import { buildSubagentTool, invokeSubagentForAgentChat, resolveSubagent, SUBAGENT_RUN } from './subagentTools.js';

function agent(overrides: Partial<Agent> = {}): Agent {
  return { id: 'a2', name: 'Scout', role: 'Researcher', model: 'm', status: 'active', ...overrides } as Agent;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('subagentTools', () => {
  it('offers one tool naming the allowed agents', () => {
    const tool = buildSubagentTool([agent(), agent({ id: 'a3', name: 'Writer' })]) as {
      function: { name: string; parameters: { properties: { agent: { description: string } } } };
    };

    expect(tool.function.name).toBe(SUBAGENT_RUN);
    expect(tool.function.parameters.properties.agent.description).toContain('Scout, Writer');
  });

  it('resolves by id or case-insensitive name', () => {
    const subagents = [agent(), agent({ id: 'a3', name: 'Writer' })];

    expect(resolveSubagent(subagents, 'a2')?.name).toBe('Scout');
    expect(resolveSubagent(subagents, 'writer')?.id).toBe('a3');
    expect(resolveSubagent(subagents, 'missing')).toBeUndefined();
  });

  it('runs the subagent through the manual-run route', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 201,
      json: async () => ({ success: true, data: { reply: 'Found it.', toolsEnabled: true } }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await invokeSubagentForAgentChat(agent(), { task: 'Find the notes' }, 'http://studio');

    expect(fetchMock).toHaveBeenCalledWith(
      'http://studio/api/agents/a2/run',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ prompt: 'Find the notes', trigger: 'manual' }),
      }),
    );
    expect(result).toEqual({ agent: 'Scout', reply: 'Found it.', toolsEnabled: true });
  });
});
