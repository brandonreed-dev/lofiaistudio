import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { CraftAppState } from '@lofiaistudio/shared';
import { emptyAgentDraft } from '../../agentEditorHelpers';
import { IntegrationsSection } from './AgentEditorSections';

const { craft } = vi.hoisted(() => ({
  craft: {
    data: undefined as { enabled: boolean; apps: CraftAppState[] } | undefined,
    isLoading: false,
  },
}));

vi.mock('@/lib/queries/craft', () => ({
  useCraftApps: () => craft,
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

  it('says when the ArtCraft integration is off', () => {
    craft.data = { enabled: false, apps: [app()] };
    render(<IntegrationsSection draft={emptyAgentDraft()} patch={() => {}} />);

    expect(screen.getByText(/ArtCraft integration is off/)).toBeTruthy();
  });
});
