import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { McpServerConfig } from '@lofiaistudio/shared';
import {
  agentServerReport,
  agentServers,
  callTool,
  connectServer,
  disconnectServer,
  disposeAll,
  listTools,
  readOnlyMcpServers,
  serverInfo,
  serverInfos,
} from './mcpHost.js';

const { craft, transport, repository } = vi.hoisted(() => ({
  craft: {
    initialize: vi.fn(async () => ({ name: 'unity' })),
    listTools: vi.fn(async () => [{ name: 'search', description: 'Search' }]),
    tools: vi.fn(() => [{ name: 'search', description: 'Search' }]),
    callTool: vi.fn(async () => ({ text: 'found', isError: false, truncated: false })),
    dispose: vi.fn(),
  },
  transport: { stderrTail: vi.fn(() => []), close: vi.fn() },
  repository: { rows: [] as McpServerConfig[] },
}));

vi.mock('../craft/craftClient.js', () => ({
  createCraftClient: () => craft,
}));
vi.mock('../craft/craftTransport.js', () => ({
  spawnCraftTransport: () => transport,
}));
vi.mock('../repositories/index.js', () => ({
  mcpServerRepository: { list: () => repository.rows },
}));

function config(overrides: Partial<McpServerConfig> = {}): McpServerConfig {
  return {
    id: 'unity',
    name: 'Unity MCP',
    command: 'unity-mcp',
    args: ['serve'],
    enabled: true,
    createdAt: '',
    updatedAt: '',
    ...overrides,
  };
}

beforeEach(() => {
  disposeAll();
  vi.clearAllMocks();
  repository.rows = [config()];
  disconnectServer('unity');
});

describe('mcpHost', () => {
  it('connects a server, lists its tools and reports the state', async () => {
    await expect(connectServer('unity')).resolves.toMatchObject({ id: 'unity', status: 'ready', toolCount: 1 });

    expect(craft.initialize).toHaveBeenCalledTimes(1);
    expect(await listTools('unity')).toEqual([{ name: 'search', description: 'Search' }]);
    expect(serverInfo('unity')).toMatchObject({ status: 'ready', toolCount: 1 });
  });

  it('calls a tool through the ready session', async () => {
    await connectServer('unity');
    await expect(callTool('unity', 'search', { q: 'x' })).resolves.toEqual({
      text: 'found',
      isError: false,
      truncated: false,
    });
  });

  it('exposes enabled servers to agents and skips one that cannot start', async () => {
    repository.rows = [config(), config({ id: 'broken', name: 'Broken', enabled: true })];
    craft.initialize.mockImplementationOnce(async () => ({ name: 'unity' }));
    craft.initialize.mockImplementationOnce(async () => {
      throw new Error('no binary');
    });
    craft.listTools.mockResolvedValue([{ name: 'search' }]);

    const servers = await agentServers();

    expect(servers).toEqual([{ id: 'unity', name: 'Unity MCP', tools: [{ name: 'search', description: 'Search' }] }]);
  });

  it('keeps a failed start visible as error with its reason', async () => {
    craft.initialize.mockRejectedValueOnce(new Error('no binary'));

    await expect(connectServer('unity')).rejects.toThrow('no binary');

    expect(serverInfo('unity')).toMatchObject({ status: 'error', lastError: 'no binary' });
  });

  it('carries a failure back as a reason instead of only logging it', async () => {
    craft.initialize.mockRejectedValueOnce(new Error('no binary'));

    const report = await agentServerReport();

    expect(report.servers).toEqual([]);
    expect(report.unavailable[0]).toMatchObject({ id: 'unity', name: 'Unity MCP', reason: 'no binary' });
  });

  it('filters to the agent grant and reports a disabled one', async () => {
    repository.rows = [
      config(),
      config({ id: 'blender', name: 'Blender MCP' }),
      config({ id: 'off', name: 'Off MCP', enabled: false }),
    ];

    const report = await agentServerReport(['blender', 'off', 'missing']);

    expect(report.servers.map((server) => server.id)).toEqual(['blender']);
    expect(report.unavailable.map((server) => server.id).sort()).toEqual(['missing', 'off']);
    expect(report.unavailable.find((server) => server.id === 'off')?.reason).toContain('disabled');
  });

  it('preserves nested read-only annotations, so a read tool is not treated as a write', async () => {
    craft.tools.mockReturnValueOnce([{ name: 'search', annotations: { readOnlyHint: true } }]);

    const [server] = await agentServers();

    expect(server?.tools[0]).toMatchObject({ name: 'search', annotations: { readOnlyHint: true } });
  });

  it('normalises top-level hints into annotations for the approval policy', async () => {
    craft.tools.mockReturnValueOnce([{ name: 'search', readOnlyHint: true }]);

    const [server] = await agentServers();

    expect(server?.tools[0]).toMatchObject({
      name: 'search',
      readOnlyHint: true,
      annotations: { readOnlyHint: true },
    });
  });

  it('narrows a no-approver surface to annotated read tools only', async () => {
    craft.tools.mockReturnValueOnce([
      { name: 'inspect', annotations: { readOnlyHint: true } },
      { name: 'create', annotations: { readOnlyHint: false } },
      { name: 'unannotated' },
    ]);

    const [server] = await agentServers();
    const narrowed = readOnlyMcpServers(server ? [server] : []);

    expect(narrowed).toHaveLength(1);
    expect(narrowed[0]?.tools.map((tool) => tool.name)).toEqual(['inspect']);
  });

  it('lists every configured server for the editor status read', async () => {
    repository.rows = [config(), config({ id: 'blender', name: 'Blender MCP', enabled: false })];

    expect(serverInfos().map((info) => info.id)).toEqual(['unity', 'blender']);
    expect(serverInfos()[1]).toMatchObject({ status: 'off', toolCount: 0 });
  });
});
