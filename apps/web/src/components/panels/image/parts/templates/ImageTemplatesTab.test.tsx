import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ImageTemplatesTab } from './ImageTemplatesTab';
import { useImageStore } from '@/stores/imageStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';

/**
 * Saved image templates.
 *
 * The summary line is what a person scans to choose one, so it is pinned down to the denoise note —
 * which only appears when a strength was actually saved, because `0` is a real value and `undefined`
 * is not the same thing.
 */
const saveDialog = vi.hoisted(() => vi.fn(() => null));
vi.mock('./ImageTemplateSaveDialog', () => ({ ImageTemplateSaveDialog: saveDialog }));

function config(overrides: Record<string, unknown> = {}) {
  return {
    id: 'c1',
    name: 'Night portrait',
    prompt: 'a portrait at night',
    params: { width: 768, height: 1024, steps: 28, cfgScale: 6, strength: 0.65 },
    createdAt: '2026-10-01T00:00:00.000Z',
    ...overrides,
  };
}

function setup(state: Record<string, unknown> = {}) {
  const deleteConfig = vi.fn();
  const loadConfigIntoGenerator = vi.fn();
  useImageStore.setState({ savedConfigs: [config()], deleteConfig, loadConfigIntoGenerator, ...state });
  const pushToast = vi.fn();
  useOrchestrationStore.setState({ pushToast });
  const onLoadConfig = vi.fn();
  render(<ImageTemplatesTab onLoadConfig={onLoadConfig} />);
  return { deleteConfig, loadConfigIntoGenerator, pushToast, onLoadConfig };
}

describe('ImageTemplatesTab', () => {
  it('points an empty list at the place templates are saved from', () => {
    setup({ savedConfigs: [] });

    expect(screen.getByText('No saved templates')).toBeTruthy();
    expect(screen.getByText(/save it from Parameters → Save as template/)).toBeTruthy();
  });

  it('summarises size, sampling, CFG and denoise', () => {
    setup();

    expect(screen.getByText('768×1024 · 28 steps · CFG 6 · denoise 0.65')).toBeTruthy();
  });

  it('omits the parts the template did not save', () => {
    setup({ savedConfigs: [config({ params: { width: 512, height: 512 } })] });

    expect(screen.getByText('512×512')).toBeTruthy();
  });

  it('falls back to Default settings when nothing is set', () => {
    setup({ savedConfigs: [config({ params: {} })] });

    expect(screen.getByText('Default settings')).toBeTruthy();
  });

  it('loads a template into the generator, says so, and switches tab', () => {
    const { loadConfigIntoGenerator, pushToast, onLoadConfig } = setup();

    fireEvent.click(screen.getByText('Use'));

    expect(loadConfigIntoGenerator).toHaveBeenCalledWith(expect.objectContaining({ id: 'c1' }));
    expect(pushToast).toHaveBeenCalledWith('Loaded template "Night portrait" into generator');
    expect(onLoadConfig).toHaveBeenCalledTimes(1);
  });

  it('deletes by id', () => {
    const { deleteConfig } = setup();

    fireEvent.click(screen.getByLabelText('Delete template Night portrait'));

    expect(deleteConfig).toHaveBeenCalledWith('c1');
  });

  it('opens the one save dialog the parameters rail also uses', () => {
    setup();

    expect(saveDialog).toHaveBeenLastCalledWith(expect.objectContaining({ open: false }), expect.anything());
    fireEvent.click(screen.getByText('From current settings'));

    expect(saveDialog).toHaveBeenLastCalledWith(expect.objectContaining({ open: true }), expect.anything());
  });
});
