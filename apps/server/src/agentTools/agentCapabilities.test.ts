import { describe, expect, it } from 'vitest';
import type { Agent, Skill } from '@lofiaistudio/shared';
import { agentCapabilitiesContext, type AgentIntegrations } from './agentCapabilities.js';

function agent(overrides: Partial<Agent> = {}): Agent {
  return {
    id: 'a1',
    name: 'Scout',
    role: 'Researcher',
    model: 'qwen3:4b',
    systemPrompt: '',
    status: 'active',
    project: 'Internal',
    avatar: 'S',
    colorA: '#000',
    colorB: '#111',
    skillIds: [],
    workflowIds: [],
    runCount: 0,
    capabilities: {
      skillRead: true,
      skillCreate: false,
      skillUpdate: false,
      skillDelete: false,
      projectRead: true,
      projectWrite: false,
    },
    createdAt: '',
    updatedAt: '',
    ...overrides,
  };
}

function skill(name: string, description: string): Skill {
  return { id: name, name, category: 'Test', description, enabled: true } as Skill;
}

const integrations: AgentIntegrations = {
  craft: {
    ready: [
      {
        id: 'wordcraft',
        name: 'WordCraft',
        allowedTools: 'read-only',
        tools: [
          { name: 'doc_inspect', title: 'Inspect', annotations: { readOnlyHint: true } },
          { name: 'doc_new', title: 'New document', annotations: { readOnlyHint: false } },
        ],
      },
    ],
    unavailable: [{ id: 'figcraft', name: 'FigCraft', reason: 'not enabled in Integrations → Craft Suite.' }],
  },
  mcp: {
    ready: [{ id: 'unity', name: 'Unity MCP', tools: [{ name: 'search', title: 'Search' }] }],
    unavailable: [{ id: 'broken', name: 'Broken MCP', reason: 'no binary' }],
  },
};

describe('agentCapabilitiesContext', () => {
  it('names ready integrations with only the tools the loop will offer', () => {
    const text = agentCapabilitiesContext(agent(), [], [], integrations, []);

    expect(text).toContain('WordCraft — available (1 tools)');
    expect(text).toContain('ArtCraft apps available now:');
    expect(text).toContain('WordCraft: Inspect');
    // The read-only scope hides the writing tool from the prompt, not just from the tool list.
    expect(text).not.toContain('New document');
  });

  it('names unavailable integrations with the reason to relay', () => {
    const text = agentCapabilitiesContext(agent(), [], [], integrations, []);

    expect(text).toContain('FigCraft — not enabled in Integrations → Craft Suite.');
    expect(text).toContain('Broken MCP — no binary');
    expect(text).toContain('tell the user the reason rather than saying you have no such tool');
  });

  it('lists MCP tools when a server is ready', () => {
    const text = agentCapabilitiesContext(agent(), [], [], integrations, []);

    expect(text).toContain('Unity MCP — available (1 tools)');
    expect(text).toContain('MCP servers available now:');
    expect(text).toContain('Unity MCP: Search');
  });

  it('omits the integration section when there is nothing to report', () => {
    const text = agentCapabilitiesContext(
      agent(),
      [],
      [],
      { craft: { ready: [], unavailable: [] }, mcp: { ready: [], unavailable: [] } },
      [],
    );

    expect(text).not.toContain('Integration status');
  });

  it('keeps the integration status when a long skill list truncates the rest', () => {
    const many = Array.from({ length: 40 }, (_, index) =>
      skill(
        `skill.${index}`,
        'A long description that exists only to make the capability list exceed its cap. '.repeat(3),
      ),
    );

    const text = agentCapabilitiesContext(agent(), many, [], integrations, []);

    expect(text.length).toBeLessThanOrEqual(2_400);
    expect(text.indexOf('Integration status')).toBeLessThan(150);
    expect(text).toContain('WordCraft');
    expect(text).toContain('truncated');
  });

  it('keeps the permissions line the runner reads', () => {
    const text = agentCapabilitiesContext(agent(), [], [], integrations, []);

    expect(text).toContain('Studio permissions: read skills, read project nodes.');
  });
});
