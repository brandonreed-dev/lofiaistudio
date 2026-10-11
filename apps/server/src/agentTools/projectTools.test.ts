import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Agent, Project } from '@lofiaistudio/shared';
import { LOFIAISTUDIO_PROJECT_ID } from '../seed/lofiaistudio-project.js';
import {
  MGMT_PROJECT_ADD_NODE,
  MGMT_PROJECT_CONNECT_NODES,
  MGMT_PROJECT_READ,
  MGMT_PROJECT_READ_NODES,
  MGMT_PROJECT_UPDATE_NODE,
} from './constants.js';

/**
 * Tests for the project-graph agent tools.
 *
 * This file was at 0%. It is the only way an agent can change the LoFi AI Studio
 * project graph, and every handler is a mutation of persisted state — so the
 * negative cases (missing project, missing node, duplicate edge) matter as much as
 * the writes.
 *
 * The repositories are stubbed, and `update` merges like the real collection.
 */
const mocks = vi.hoisted(() => ({
  projects: [] as Project[],
  workflows: [] as Array<{ id: string; project?: string }>,
  agents: [] as Array<{ id: string; project?: string }>,
}));

vi.mock('../services/repositories/index.js', () => ({
  projectRepository: {
    list: () => mocks.projects.map((project) => ({ ...project })),
    update: (id: string, patch: Partial<Project>) => {
      const index = mocks.projects.findIndex((project) => project.id === id);
      if (index === -1) return undefined;
      mocks.projects[index] = { ...mocks.projects[index], ...patch, id } as Project;
      return mocks.projects[index];
    },
  },
  workflowRepository: { list: () => mocks.workflows },
  agentRepository: { list: () => mocks.agents },
}));

import { buildProjectTools, safeBuildProjectTools } from './projectTools.js';

/** An agent whose project capabilities default to off, so each test opts in. */
function agent(capabilities: Record<string, boolean> = {}): Agent {
  return { id: 'a1', capabilities: { projectRead: false, projectWrite: false, ...capabilities } } as unknown as Agent;
}

const READ = { projectRead: true };
const WRITE = { projectWrite: true };
const BOTH = { projectRead: true, projectWrite: true };

/** The LoFi AI Studio project, with overridable nodes/edges. */
function lsProject(overrides: Partial<Project> = {}): Project {
  return {
    id: LOFIAISTUDIO_PROJECT_ID,
    name: 'LoFi AI Studio',
    description: 'The studio itself',
    status: 'active',
    environment: 'local',
    nodes: [],
    edges: [],
    ...overrides,
  } as unknown as Project;
}

/** Calls a handler, failing loudly when the capability did not register it. */
async function call(
  handlers: Map<string, (args: Record<string, unknown>) => Promise<unknown>>,
  name: string,
  args: Record<string, unknown> = {},
): Promise<Record<string, unknown>> {
  const handler = handlers.get(name);
  if (!handler) throw new Error(`No handler registered for ${name}`);
  return (await handler(args)) as Record<string, unknown>;
}

beforeEach(() => {
  mocks.projects = [];
  mocks.workflows = [];
  mocks.agents = [];
});

describe('buildProjectTools', () => {
  it('registers only the read tools when the agent can only read', () => {
    const { handlers } = buildProjectTools(agent(READ));

    expect([...handlers.keys()].sort()).toEqual([MGMT_PROJECT_READ, MGMT_PROJECT_READ_NODES].sort());
  });

  it('registers only the write tools when the agent can only write', () => {
    const { handlers } = buildProjectTools(agent(WRITE));

    expect([...handlers.keys()].sort()).toEqual(
      [MGMT_PROJECT_ADD_NODE, MGMT_PROJECT_UPDATE_NODE, MGMT_PROJECT_CONNECT_NODES].sort(),
    );
  });

  it('registers all five when the agent has both capabilities', () => {
    const { tools, handlers } = buildProjectTools(agent(BOTH));

    expect(tools).toHaveLength(5);
    expect(handlers.size).toBe(5);
  });
});

describe('_mgmt_project_read', () => {
  it('summarises the project and counts what belongs to it', async () => {
    mocks.projects = [
      lsProject({ nodes: [{ id: 'n1' } as never], edges: [{ id: 'e1' } as never, { id: 'e2' } as never] }),
      { id: 'other', nodes: [], edges: [] } as unknown as Project,
    ];
    mocks.workflows = [
      { id: 'w1', project: LOFIAISTUDIO_PROJECT_ID },
      { id: 'w2', project: 'other' },
    ];
    mocks.agents = [{ id: 'a1', project: LOFIAISTUDIO_PROJECT_ID }];
    const { handlers } = buildProjectTools(agent(READ));

    const result = await call(handlers, MGMT_PROJECT_READ);

    expect(result).toMatchObject({
      id: LOFIAISTUDIO_PROJECT_ID,
      name: 'LoFi AI Studio',
      nodeCount: 1,
      edgeCount: 2,
      associatedWorkflows: 1,
      associatedAgents: 1,
    });
  });

  it('reports a missing project rather than returning an empty summary', async () => {
    const { handlers } = buildProjectTools(agent(READ));

    await expect(call(handlers, MGMT_PROJECT_READ)).resolves.toEqual({ error: 'LoFi AI Studio project not found.' });
  });
});

describe('_mgmt_project_read_nodes', () => {
  const withNodes = () =>
    lsProject({
      nodes: [
        { id: 'n1', type: 'service', label: 'API', x: 10, y: 20, config: { port: 3001 } },
        { id: 'n2', type: 'database', label: 'DB', x: 30, y: 40, config: {} },
      ] as never,
      edges: [{ id: 'e1', from: 'n1', to: 'n2' }] as never,
    });

  it('returns nodes with their position, config keys and the edges', async () => {
    mocks.projects = [withNodes()];
    const { handlers } = buildProjectTools(agent(READ));

    const result = await call(handlers, MGMT_PROJECT_READ_NODES);

    expect(result.nodes).toEqual([
      { id: 'n1', type: 'service', label: 'API', position: { x: 10, y: 20 }, configKeys: ['port'] },
      { id: 'n2', type: 'database', label: 'DB', position: { x: 30, y: 40 }, configKeys: [] },
    ]);
    expect(result.edges).toEqual([{ id: 'e1', from: 'n1', to: 'n2' }]);
  });

  it('filters by a type prefix', async () => {
    mocks.projects = [withNodes()];
    const { handlers } = buildProjectTools(agent(READ));

    const result = await call(handlers, MGMT_PROJECT_READ_NODES, { filterType: 'data' });

    expect((result.nodes as Array<{ id: string }>).map((node) => node.id)).toEqual(['n2']);
  });

  it('reports a missing project', async () => {
    const { handlers } = buildProjectTools(agent(READ));

    await expect(call(handlers, MGMT_PROJECT_READ_NODES)).resolves.toEqual({
      error: 'LoFi AI Studio project not found.',
    });
  });
});

describe('_mgmt_project_add_node', () => {
  /** The nodes the repository ended up holding. */
  const storedNodes = () => (mocks.projects[0]?.nodes ?? []) as Array<Record<string, unknown>>;

  it('adds a node with the given type, label and config', async () => {
    mocks.projects = [lsProject()];
    const { handlers } = buildProjectTools(agent(WRITE));

    const result = await call(handlers, MGMT_PROJECT_ADD_NODE, {
      type: 'database',
      label: 'Cache',
      config: { size: 5 },
    });

    expect(result.success).toBe(true);
    expect(storedNodes()).toHaveLength(1);
    expect(storedNodes()[0]).toMatchObject({ type: 'database', label: 'Cache', config: { size: 5 } });
    expect(String(storedNodes()[0]?.id)).toMatch(/^node-/);
  });

  it('defaults the type and label when they are missing', async () => {
    mocks.projects = [lsProject()];
    const { handlers } = buildProjectTools(agent(WRITE));

    await call(handlers, MGMT_PROJECT_ADD_NODE, {});

    expect(storedNodes()[0]).toMatchObject({ type: 'service', label: 'New Node', config: {} });
  });

  it('places the first node at the default origin', async () => {
    mocks.projects = [lsProject()];
    const { handlers } = buildProjectTools(agent(WRITE));

    await call(handlers, MGMT_PROJECT_ADD_NODE, { type: 'service', label: 'First' });

    expect(storedNodes()[0]).toMatchObject({ x: 100, y: 100 });
  });

  it('offsets each further node from the last one', async () => {
    mocks.projects = [lsProject({ nodes: [{ id: 'n1', x: 100, y: 100 }] as never })];
    const { handlers } = buildProjectTools(agent(WRITE));

    await call(handlers, MGMT_PROJECT_ADD_NODE, { type: 'service', label: 'Second' });

    expect(storedNodes()[1]).toMatchObject({ x: 320, y: 100 });
  });

  it('starts a new row once a node would run off the right edge', async () => {
    // The auto-layout wraps rather than marching off the canvas.
    mocks.projects = [lsProject({ nodes: [{ id: 'n1', x: 900, y: 200 }] as never })];
    const { handlers } = buildProjectTools(agent(WRITE));

    await call(handlers, MGMT_PROJECT_ADD_NODE, { type: 'service', label: 'Wrapped' });

    expect(storedNodes()[1]).toMatchObject({ x: 60, y: 320 });
  });

  it('honours an explicit position', async () => {
    mocks.projects = [lsProject({ nodes: [{ id: 'n1', x: 100, y: 100 }] as never })];
    const { handlers } = buildProjectTools(agent(WRITE));

    await call(handlers, MGMT_PROJECT_ADD_NODE, { type: 'service', label: 'Placed', x: 700, y: 40 });

    expect(storedNodes()[1]).toMatchObject({ x: 700, y: 40 });
  });

  it('reports a missing project', async () => {
    const { handlers } = buildProjectTools(agent(WRITE));

    await expect(call(handlers, MGMT_PROJECT_ADD_NODE, { type: 'service', label: 'x' })).resolves.toEqual({
      error: 'LoFi AI Studio project not found.',
    });
  });
});

describe('_mgmt_project_update_node', () => {
  const storedNodes = () => (mocks.projects[0]?.nodes ?? []) as Array<Record<string, unknown>>;

  function projectWithNode() {
    return lsProject({
      nodes: [{ id: 'n1', type: 'service', label: 'Old', x: 1, y: 2, config: { keep: true } }] as never,
    });
  }

  it('updates the fields it was given', async () => {
    mocks.projects = [projectWithNode()];
    const { handlers } = buildProjectTools(agent(WRITE));

    const result = await call(handlers, MGMT_PROJECT_UPDATE_NODE, {
      nodeId: 'n1',
      label: 'New',
      x: 50,
      y: 60,
      config: { replaced: true },
    });

    expect(result).toMatchObject({ success: true, node: { id: 'n1', label: 'New' } });
    expect(storedNodes()[0]).toMatchObject({ label: 'New', x: 50, y: 60, config: { replaced: true } });
  });

  it('leaves omitted fields alone', async () => {
    mocks.projects = [projectWithNode()];
    const { handlers } = buildProjectTools(agent(WRITE));

    await call(handlers, MGMT_PROJECT_UPDATE_NODE, { nodeId: 'n1', label: 'Only label' });

    expect(storedNodes()[0]).toMatchObject({ label: 'Only label', x: 1, y: 2, config: { keep: true } });
  });

  it('reports an unknown node rather than writing a new one', async () => {
    mocks.projects = [projectWithNode()];
    const { handlers } = buildProjectTools(agent(WRITE));

    await expect(call(handlers, MGMT_PROJECT_UPDATE_NODE, { nodeId: 'ghost', label: 'x' })).resolves.toEqual({
      error: 'Node "ghost" not found.',
    });
    expect(storedNodes()[0]).toMatchObject({ label: 'Old' });
  });

  it('reports a missing project', async () => {
    const { handlers } = buildProjectTools(agent(WRITE));

    await expect(call(handlers, MGMT_PROJECT_UPDATE_NODE, { nodeId: 'n1' })).resolves.toEqual({
      error: 'LoFi AI Studio project not found.',
    });
  });
});

describe('_mgmt_project_connect_nodes', () => {
  const storedEdges = () => (mocks.projects[0]?.edges ?? []) as Array<Record<string, unknown>>;

  it('adds an edge between two nodes', async () => {
    mocks.projects = [lsProject()];
    const { handlers } = buildProjectTools(agent(WRITE));

    const result = await call(handlers, MGMT_PROJECT_CONNECT_NODES, { from: 'n1', to: 'n2' });

    expect(result).toMatchObject({ success: true, action: 'added' });
    expect(storedEdges()).toHaveLength(1);
    expect(storedEdges()[0]).toMatchObject({ from: 'n1', to: 'n2' });
    expect(String(storedEdges()[0]?.id)).toMatch(/^edge-/);
  });

  it('refuses a connection that already exists', async () => {
    mocks.projects = [lsProject({ edges: [{ id: 'e1', from: 'n1', to: 'n2' }] as never })];
    const { handlers } = buildProjectTools(agent(WRITE));

    await expect(call(handlers, MGMT_PROJECT_CONNECT_NODES, { from: 'n1', to: 'n2' })).resolves.toEqual({
      error: 'Connection already exists between these nodes.',
      from: 'n1',
      to: 'n2',
    });
    expect(storedEdges()).toHaveLength(1);
  });

  it('removes an edge when delete is set', async () => {
    mocks.projects = [
      lsProject({
        edges: [
          { id: 'e1', from: 'n1', to: 'n2' },
          { id: 'e2', from: 'n2', to: 'n3' },
        ] as never,
      }),
    ];
    const { handlers } = buildProjectTools(agent(WRITE));

    const result = await call(handlers, MGMT_PROJECT_CONNECT_NODES, { from: 'n1', to: 'n2', delete: true });

    expect(result).toMatchObject({ success: true, action: 'removed' });
    expect(storedEdges().map((edge) => edge.id)).toEqual(['e2']);
  });

  it('reports a missing project', async () => {
    const { handlers } = buildProjectTools(agent(WRITE));

    await expect(call(handlers, MGMT_PROJECT_CONNECT_NODES, { from: 'n1', to: 'n2' })).resolves.toEqual({
      error: 'LoFi AI Studio project not found.',
    });
  });
});

describe('safeBuildProjectTools', () => {
  it('returns nothing for an undefined agent', () => {
    expect(safeBuildProjectTools(undefined)).toEqual({ tools: [], handlers: new Map() });
  });

  it('returns nothing for an agent without capabilities', () => {
    expect(safeBuildProjectTools({ id: 'a1' } as Agent)).toEqual({ tools: [], handlers: new Map() });
  });

  it('delegates once there are capabilities to read', () => {
    expect(safeBuildProjectTools(agent(READ)).tools).toHaveLength(2);
  });
});
