import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { VideoTemplatesTab } from './VideoTemplatesTab';
import { useVideoStore } from '@/stores/videoStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';

/**
 * Saved video templates.
 *
 * The card's summary line is the whole reason a person picks one, so it is pinned: size, frames, FPS,
 * steps and CFG, with the mode in front only when the template recorded one. Loading goes through
 * `applyVideoTemplate` (prompt *and* model), which is why the tab does not touch the store directly.
 */
const applyVideoTemplate = vi.hoisted(() => vi.fn());
vi.mock('./applyVideoTemplate', () => ({ applyVideoTemplate }));

function config(overrides: Record<string, unknown> = {}) {
  return {
    id: 'c1',
    name: 'Slow pan',
    prompt: 'a slow pan',
    params: { width: 832, height: 480, frames: 81, fps: 16, steps: 20, cfgScale: 3.5 },
    modelId: 'm-wan',
    createdAt: '2026-10-01T00:00:00.000Z',
    ...overrides,
  };
}

function setup(
  state: Record<string, unknown> = {},
  props: { onLoadConfig?: () => void; onSaveTemplate?: () => void } = {},
) {
  const deleteConfig = vi.fn();
  useVideoStore.setState({ savedConfigs: [config()], deleteConfig, ...state });
  const pushToast = vi.fn();
  useOrchestrationStore.setState({ pushToast });
  const onLoadConfig = props.onLoadConfig ?? vi.fn();
  const onSaveTemplate = props.onSaveTemplate ?? vi.fn();
  render(<VideoTemplatesTab onLoadConfig={onLoadConfig} onSaveTemplate={onSaveTemplate} />);
  return { deleteConfig, pushToast, onLoadConfig, onSaveTemplate };
}

beforeEach(() => {
  applyVideoTemplate.mockClear();
});

describe('VideoTemplatesTab', () => {
  it('points an empty list at the place templates are saved from', () => {
    setup({ savedConfigs: [] });

    expect(screen.getByText('No saved templates')).toBeTruthy();
    expect(screen.getByText(/save it from Parameters → Save as template/)).toBeTruthy();
  });

  it('summarises a template as a person would scan it', () => {
    setup();

    expect(screen.getByText('832×480 · 81 frames · 16 fps · 20 steps · CFG 3.5')).toBeTruthy();
  });

  it('falls back to Default settings when nothing is set', () => {
    setup({ savedConfigs: [config({ params: {} })] });

    expect(screen.getByText('Default settings')).toBeTruthy();
  });

  it('puts the recorded mode in front of the summary', () => {
    setup({ savedConfigs: [config({ mode: 'image-to-video' })] });

    expect(screen.getByText(/^image-to-video · 832×480/)).toBeTruthy();
  });

  it('shows the template\u2019s own description when it has one', () => {
    setup({ savedConfigs: [config({ description: 'Overcast city at dusk' })] });

    expect(screen.getByText('Overcast city at dusk')).toBeTruthy();
  });

  it('applies the template, says so, and returns to the generator', () => {
    const { pushToast, onLoadConfig } = setup();

    fireEvent.click(screen.getByText('Use'));

    expect(applyVideoTemplate).toHaveBeenCalledWith(expect.objectContaining({ id: 'c1' }));
    expect(pushToast).toHaveBeenCalledWith('Loaded template "Slow pan" into generator');
    expect(onLoadConfig).toHaveBeenCalledTimes(1);
  });

  it('deletes by id without asking the panel anything', () => {
    const { deleteConfig } = setup();

    fireEvent.click(screen.getByLabelText('Delete template Slow pan'));

    expect(deleteConfig).toHaveBeenCalledWith('c1');
  });

  it('opens the save dialog through the panel', () => {
    const { onSaveTemplate } = setup();

    fireEvent.click(screen.getByText('From current settings'));

    expect(onSaveTemplate).toHaveBeenCalledTimes(1);
  });
});
