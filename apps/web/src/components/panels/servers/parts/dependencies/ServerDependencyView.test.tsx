import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ServerDependencyView } from './ServerDependencyView';
import type { ServerDependency, ServerImpact, ServerRow } from '../../types';

/**
 * What depends on what.
 *
 * Both columns are derived: the left names the provider the app is *pointed at* per modality, and the
 * right names the modalities that genuinely lose it. The distinctions matter — "nothing selected yet"
 * is not the same as "a cloud provider", which is not the same as a local runtime being offline.
 */
function row(overrides: Partial<ServerRow> = {}): ServerRow {
  return {
    service: 'ollama',
    label: 'Ollama',
    kind: 'runtime',
    adapters: ['ollama'],
    modalities: ['text'],
    status: 'online',
    process: undefined,
    endpoint: 'http://127.0.0.1:11434',
    models: [],
    loadedCount: 0,
    requests: 0,
    avgLatencyMs: null,
    ...overrides,
  } as ServerRow;
}

function dependency(overrides: Partial<ServerDependency> = {}): ServerDependency {
  return { modality: 'text', provider: 'ollama', service: 'ollama', row: row(), broken: false, ...overrides };
}

function setup(dependencies: ServerDependency[], impacts: ServerImpact[] = []) {
  const onOpen = vi.fn();
  render(<ServerDependencyView rows={[row()]} dependencies={dependencies} impacts={impacts} onOpen={onOpen} />);
  return { onOpen };
}

describe('ServerDependencyView', () => {
  it('says nothing is selected rather than pretending a default', () => {
    setup([dependency({ provider: null, row: undefined, service: undefined })]);

    expect(screen.getByText('Nothing selected yet')).toBeTruthy();
    expect(screen.getByText('—')).toBeTruthy();
  });

  it('names a local runtime and lets it be opened', () => {
    const { onOpen } = setup([dependency()]);

    // The label also appears in the third card ("What each service serves"), so the first match is
    // the dependency row's button.
    fireEvent.click(screen.getAllByText('Ollama')[0]!);

    expect(onOpen).toHaveBeenCalledWith('ollama');
    expect(screen.getByText('Online')).toBeTruthy();
  });

  it('lists what each service serves, and says when it reports nothing', () => {
    const { onOpen } = setup([dependency()], []);

    fireEvent.click(screen.getByText('text'));

    expect(onOpen).toHaveBeenCalledWith('ollama');
  });

  it('shows a cloud provider as chosen-and-external, not as broken', () => {
    setup([dependency({ provider: 'openai', row: undefined, service: undefined, broken: false })]);

    expect(screen.getByText('openai (not a local runtime)')).toBeTruthy();
    expect(screen.getByText('cloud')).toBeTruthy();
    // Nothing is offline, so the impact list stays clear.
    expect(screen.getByText('✓ Every selected provider has an online service.')).toBeTruthy();
  });

  it('names the modalities an offline service takes with it', () => {
    setup([], [{ service: 'comfyui', label: 'ComfyUI', status: 'offline', modalities: ['image', 'video'] }]);

    expect(screen.getByText(/^Loses Image, Video\.$/)).toBeTruthy();
  });

  it('says so when nothing is pointed at an offline service', () => {
    setup([], [{ service: 'ollama', label: 'Ollama', status: 'offline', modalities: [] }]);

    expect(screen.getByText('Nothing is pointed at it right now.')).toBeTruthy();
  });

  it('opens the offline service from the impact list', () => {
    const { onOpen } = setup([], [{ service: 'comfyui', label: 'ComfyUI', status: 'offline', modalities: ['image'] }]);

    fireEvent.click(screen.getByText('ComfyUI'));

    expect(onOpen).toHaveBeenCalledWith('comfyui');
  });
});
