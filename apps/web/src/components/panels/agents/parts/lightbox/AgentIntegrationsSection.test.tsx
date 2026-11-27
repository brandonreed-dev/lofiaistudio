import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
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

vi.mock('@/lib/queries/craft', () => ({
  useCraftApps: () => craft,
}));
vi.mock('@/lib/queries/collections', () => ({
  useCollection: () => ({ data: agents }),
}));
vi.mock('@/lib/queries/mcp', () => ({
  useMcpServers: () => ({ data: mcpServers }),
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
  });

  it('grants an enabled app and leaves a disabled one unavailable', () => {
    craft.data = {
      enabled: true,
      apps: [app(), app({ id: 'lightcraft', config: { enabled: false } as CraftAppState['config'] })],
    };
    const patch = vi.fn();
    render(<IntegrationsSection draft={emptyAgentDraft()} patch={patch} />);

    fireEvent.click(screen.getByRole('checkbox', { name: 'Allow PhotoCraft' }));

    expect(patch).toHaveBeenCalledWith({ craftAppIds: ['photocraft'] });
    expect((screen.getByRole('checkbox', { name: 'Allow LightCraft' }) as HTMLInputElement).disabled).toBe(true);
  });

  it('grants another agent as a subagent', () => {
    agents.push({ id: 'a2', name: 'Scout', role: 'Researcher', status: 'active' });
    const patch = vi.fn();
    render(<IntegrationsSection draft={emptyAgentDraft()} patch={patch} agentId="a1" />);

    fireEvent.click(screen.getByRole('checkbox', { name: 'Allow Scout as a subagent' }));

    expect(patch).toHaveBeenCalledWith({ subagentIds: ['a2'] });
  });

  it('lists the configured MCP servers the agent may use', () => {
    mcpServers.push({ id: 'unity', name: 'Unity MCP', enabled: true });
    render(<IntegrationsSection draft={emptyAgentDraft()} patch={() => {}} agentId="a1" />);

    expect(screen.getByText('Unity MCP')).toBeTruthy();
    expect(screen.getByText('enabled')).toBeTruthy();
  });

  it('says when the ArtCraft integration is off', () => {
    craft.data = { enabled: false, apps: [app()] };
    render(<IntegrationsSection draft={emptyAgentDraft()} patch={() => {}} />);

    expect(screen.getByText(/ArtCraft integration is off/)).toBeTruthy();
  });
});
