import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { CraftAppState } from '@lofiaistudio/shared';
import { emptyAgentDraft } from '../../agentEditorHelpers';
import { IntegrationsSection } from './AgentEditorSections';

const { craft, agents } = vi.hoisted(() => ({
  craft: {
    data: undefined as { enabled: boolean; apps: CraftAppState[] } | undefined,
    isLoading: false,
  },
  agents: [] as Array<{ id: string; name: string; role: string; status: string }>,
}));

const mcpServers = [] as Array<{ id: string; name: string; enabled: boolean }>;
const mcpStatuses = [] as Array<{ id: string; name: string; status: string; toolCount: number }>;

const mcpMutations = vi.hoisted(() => ({
  connect: vi.fn(),
  disconnect: vi.fn(),
  create: vi.fn(),
}));

vi.mock('@/lib/queries/craft', () => ({
  useCraftApps: () => craft,
  useConnectCraftApp: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock('@/lib/queries/collections', () => ({
  useCollection: () => ({ data: agents }),
}));
vi.mock('@/lib/queries/settings', () => ({
  useStoragePaths: () => ({ data: { outputsDir: '/studio/outputs' } }),
}));
vi.mock('@/lib/queries/mcp', () => ({
  useMcpServers: () => ({ data: mcpServers, isLoading: false }),
  useMcpStatuses: () => ({ data: mcpStatuses }),
  useConnectMcpServer: () => ({ mutateAsync: mcpMutations.connect, isPending: false }),
  useDisconnectMcpServer: () => ({ mutateAsync: mcpMutations.disconnect, isPending: false }),
  useCreateMcpServer: () => ({ mutateAsync: mcpMutations.create, isPending: false }),
}));

function app(overrides: Partial<CraftAppState> = {}): CraftAppState {
  return {
    id: 'photocraft',
    installed: true,
    config: { enabled: true } as CraftAppState['config'],
    session: { state: 'ready', toolCount: 4 },
    bridgeAvailable: true,
    ...overrides,
  };
}

describe('IntegrationsSection', () => {
  beforeEach(() => {
    craft.data = { enabled: true, apps: [] };
    craft.isLoading = false;
    agents.length = 0;
    mcpServers.length = 0;
    mcpStatuses.length = 0;
    mcpMutations.connect
      .mockReset()
      .mockResolvedValue({ id: 'unity', name: 'Unity MCP', status: 'ready', toolCount: 4 });
    mcpMutations.disconnect.mockReset().mockResolvedValue(true);
    mcpMutations.create.mockReset().mockResolvedValue({});
  });

  it('grants an enabled app and leaves a disabled one unavailable', () => {
    craft.data = {
      enabled: true,
      apps: [app(), app({ id: 'lightcraft', config: { enabled: false } as CraftAppState['config'] })],
    };
    const patch = vi.fn();
    render(<IntegrationsSection draft={emptyAgentDraft()} patch={patch} />);

    fireEvent.click(screen.getByRole('checkbox', { name: 'Allow PhotoCraft' }));

    expect(patch).toHaveBeenCalledWith({ craftAppIds: ['photocraft'], craftAppIdsUnset: false });
    expect((screen.getByRole('checkbox', { name: 'Allow LightCraft' }) as HTMLInputElement).disabled).toBe(true);
  });

  it('grants another agent as a subagent', () => {
    agents.push({ id: 'a2', name: 'Scout', role: 'Researcher', status: 'active' });
    const patch = vi.fn();
    render(<IntegrationsSection draft={emptyAgentDraft()} patch={patch} agentId="a1" />);

    fireEvent.click(screen.getByRole('checkbox', { name: 'Allow Scout as a subagent' }));

    expect(patch).toHaveBeenCalledWith({ subagentIds: ['a2'] });
  });

  it('shows an MCP server with its live status and grants it to the agent', () => {
    mcpServers.push({ id: 'unity', name: 'Unity MCP', enabled: true });
    mcpStatuses.push({ id: 'unity', name: 'Unity MCP', status: 'ready', toolCount: 4 });
    const patch = vi.fn();
    render(<IntegrationsSection draft={emptyAgentDraft()} patch={patch} agentId="a1" />);

    expect(screen.getByText('Unity MCP')).toBeTruthy();
    expect(screen.getByText('ready · 4 tools')).toBeTruthy();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Allow Unity MCP' }));

    expect(patch).toHaveBeenCalledWith({ mcpServerIds: ['unity'], mcpServerIdsUnset: false });
  });

  it('connects a configured MCP server from its row', async () => {
    mcpServers.push({ id: 'unity', name: 'Unity MCP', enabled: true });
    render(<IntegrationsSection draft={emptyAgentDraft()} patch={() => {}} agentId="a1" />);

    fireEvent.click(screen.getByRole('button', { name: 'Connect Unity MCP' }));

    await waitFor(() => expect(mcpMutations.connect).toHaveBeenCalledWith('unity'));
  });

  it('adds a server from the Unity preset', async () => {
    render(<IntegrationsSection draft={emptyAgentDraft()} patch={() => {}} agentId="a1" />);

    fireEvent.click(screen.getByRole('button', { name: 'Add MCP server' }));
    fireEvent.click(screen.getByRole('button', { name: 'Unity preset' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add server' }));

    await waitFor(() =>
      expect(mcpMutations.create).toHaveBeenCalledWith({
        name: 'Unity MCP',
        command: 'uvx.exe',
        args: ['--from', 'mcpforunityserver==9.4.6', 'mcp-for-unity'],
        cwd: '/studio/outputs',
        enabled: true,
      }),
    );
  });

  it('starts a legacy MCP grant from every enabled server, so unchecking one leaves the rest', () => {
    mcpServers.push(
      { id: 'unity', name: 'Unity MCP', enabled: true },
      { id: 'blender', name: 'Blender MCP', enabled: true },
    );
    const patch = vi.fn();
    const draft = { ...emptyAgentDraft(), mcpServerIdsUnset: true, mcpServerIds: [] };
    render(<IntegrationsSection draft={draft} patch={patch} agentId="a1" />);

    fireEvent.click(screen.getByRole('checkbox', { name: 'Allow Unity MCP' }));

    // The legacy default was "every enabled server"; removing one leaves the other, rather than
    // replacing the whole grant with a single id.
    expect(patch).toHaveBeenCalledWith({ mcpServerIds: ['blender'], mcpServerIdsUnset: false });
  });

  it('says when the ArtCraft integration is off', () => {
    craft.data = { enabled: false, apps: [app()] };
    render(<IntegrationsSection draft={emptyAgentDraft()} patch={() => {}} />);

    expect(screen.getByText(/ArtCraft integration is off/)).toBeTruthy();
  });
});
