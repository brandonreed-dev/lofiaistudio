import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Skill, Workflow } from '@lofiaistudio/shared';

/**
 * Tests for the workflow-backed agent tools.
 *
 * Same shape as `skillTools`, and it was at 4.7% for the same reason: the model's
 * tool list is built here, and `invokeWorkflowForAgentChat` is what runs when the
 * model actually calls one. The repositories are stubbed — this file is about the
 * mapping, not about storage.
 */
const mocks = vi.hoisted(() => ({
  agents: [] as Array<{ id: string; workflowIds?: string[] }>,
  skills: [] as Skill[],
  workflows: [] as Workflow[],
}));

vi.mock('../services/repositories/index.js', () => ({
  agentRepository: { list: () => mocks.agents },
  skillRepository: { list: () => mocks.skills },
  workflowRepository: { list: () => mocks.workflows },
}));

import {
  buildOllamaToolsFromWorkflows,
  invokeWorkflowForAgentChat,
  loadEnabledAgentWorkflows,
} from './workflowTools.js';

/** A skill with sensible defaults. */
function skill(overrides: Record<string, unknown> = {}): Skill {
  return {
    id: 'skill-1',
    name: 'Fetch',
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

/** A workflow with sensible defaults. */
function workflow(overrides: Record<string, unknown> = {}): Workflow {
  return {
    id: 'wf-1',
    name: 'Daily digest',
    description: '',
    enabled: true,
    nodes: [],
    edges: [],
    ...overrides,
  } as unknown as Workflow;
}

/** The tool object `buildOllamaToolsFromWorkflows` emits. */
type OllamaTool = { function: { name: string; description: string; parameters: Record<string, unknown> } };

function firstTool(tools: unknown[]): OllamaTool {
  const tool = tools[0] as OllamaTool | undefined;
  if (!tool) throw new Error('No tool was built');
  return tool;
}

beforeEach(() => {
  mocks.agents = [];
  mocks.skills = [];
  mocks.workflows = [];
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('buildOllamaToolsFromWorkflows', () => {
  it('returns nothing for no workflows', () => {
    expect(buildOllamaToolsFromWorkflows([])).toEqual({ tools: [], toolNameToWorkflowId: new Map() });
  });

  it('sanitises the workflow id into a function name and maps it back', () => {
    const { tools, toolNameToWorkflowId } = buildOllamaToolsFromWorkflows([workflow({ id: 'wf.a:b' })]);

    expect(firstTool(tools).function.name).toBe('w_wf_a_b');
    expect(toolNameToWorkflowId.get('w_wf_a_b')).toBe('wf.a:b');
  });

  it('joins the workflow name and description for the tool description', () => {
    const { tools } = buildOllamaToolsFromWorkflows([workflow({ name: 'Digest', description: 'Sends a digest' })]);

    expect(firstTool(tools).function.description).toBe('Workflow: Digest. Sends a digest');
  });

  it('still ends the description with a full stop when there is none', () => {
    const { tools } = buildOllamaToolsFromWorkflows([workflow({ name: 'Digest', description: '' })]);

    expect(firstTool(tools).function.description).toBe('Workflow: Digest.');
  });

  it('derives parameters from the run-input defaults of its skill nodes', () => {
    mocks.skills = [skill({ id: 'skill-1', name: 'Fetch', runInputDefaults: { url: 'x', retries: 2 } })];
    const wf = workflow({ nodes: [{ type: 'skill', label: 'Fetch', config: { skillId: 'skill-1' } }] });

    const { tools } = buildOllamaToolsFromWorkflows([wf]);

    expect(firstTool(tools).function.parameters).toEqual({
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Fetch — url' },
        retries: { type: 'number', description: 'Fetch — retries' },
      },
      required: ['url', 'retries'],
    });
  });

  it('ignores a skill node whose skill is not installed', () => {
    mocks.skills = [];
    const wf = workflow({ nodes: [{ type: 'skill', label: 'Ghost', config: { skillId: 'missing' } }] });

    const { tools } = buildOllamaToolsFromWorkflows([wf]);

    // Nothing was derivable, so the generic fallback applies.
    expect(firstTool(tools).function.parameters).toEqual({
      type: 'object',
      properties: { input: { type: 'string', description: 'Input to pass to the workflow' } },
    });
  });

  it('adds the prompt, text and modelId of model nodes as parameters', () => {
    const wf = workflow({
      nodes: [
        {
          type: 'model.image',
          label: 'Generate',
          config: { prompt: 'a cat', text: 'also-listed', modelId: 'sd.safetensors', steps: 20 },
        },
      ],
    });

    const { tools } = buildOllamaToolsFromWorkflows([wf]);
    const properties = firstTool(tools).function.parameters.properties as Record<string, { description: string }>;

    expect(Object.keys(properties).sort()).toEqual(['modelId', 'prompt', 'text']);
    expect(properties.prompt?.description).toBe('Generate — prompt');
    // `steps` is not one of the three, so it is not offered to the model.
    expect(properties.steps).toBeUndefined();
  });

  it('keeps a distinct description per parameter across nodes', () => {
    mocks.skills = [skill({ id: 'skill-1', name: 'First', runInputDefaults: { url: 'x' } })];
    const wf = workflow({
      nodes: [
        { type: 'skill', label: 'First', config: { skillId: 'skill-1' } },
        { type: 'model.text', label: 'Second', config: { text: 'y' } },
      ],
    });

    const { tools } = buildOllamaToolsFromWorkflows([wf]);
    const properties = firstTool(tools).function.parameters.properties as Record<string, { description: string }>;

    expect(properties.url?.description).toBe('First — url');
    expect(properties.text?.description).toBe('Second — text');
  });
});

describe('loadEnabledAgentWorkflows', () => {
  it('returns nothing for an undefined agent id', () => {
    expect(loadEnabledAgentWorkflows(undefined)).toEqual([]);
  });

  it('returns nothing for an unknown agent', () => {
    expect(loadEnabledAgentWorkflows('ghost')).toEqual([]);
  });

  it('returns nothing when the agent lists no workflows', () => {
    mocks.agents = [{ id: 'a1' }];

    expect(loadEnabledAgentWorkflows('a1')).toEqual([]);
  });

  it('returns only the enabled workflows the agent lists', () => {
    mocks.agents = [{ id: 'a1', workflowIds: ['w1', 'w2', 'missing'] }];
    mocks.workflows = [workflow({ id: 'w1' }), workflow({ id: 'w2', enabled: false })];

    expect(loadEnabledAgentWorkflows('a1').map((w) => w.id)).toEqual(['w1']);
  });
});

describe('invokeWorkflowForAgentChat', () => {
  it('posts the arguments to the run endpoint and returns its data', async () => {
    const fetchMock = vi.fn(async () => ({
      status: 200,
      json: async () => ({ success: true, data: { done: 1 } }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await invokeWorkflowForAgentChat(workflow({ id: 'wf 1' }), { in: 1 }, 'http://api/');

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

    await expect(invokeWorkflowForAgentChat(workflow(), {}, 'http://api')).rejects.toThrow('boom');
  });

  it('falls back to the status code when the failure carries no message', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ status: 503, json: async () => ({ success: false }) })),
    );

    await expect(invokeWorkflowForAgentChat(workflow(), {}, 'http://api')).rejects.toThrow('Workflow run failed (503)');
  });
});
