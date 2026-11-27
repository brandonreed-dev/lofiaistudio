import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { McpServerConfig } from '@lofiaistudio/shared';
import { agentServers, callTool, connectServer, disconnectServer, listTools, serverInfo } from './mcpHost.js';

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
});
