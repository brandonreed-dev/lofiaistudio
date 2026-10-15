import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { useModelStore } from '@/stores/modelStore';
import { ModelParamsChip } from './ModelParamsChip';

installMemoryStorage();

/**
 * The shared model pill. All three panels (Chat, Inbox, Calendar) render this,
 * so the label and the open callback are the contract between them.
 */
describe('ModelParamsChip', () => {
  beforeEach(() => {
    useModelStore.setState({
      selectedModel: { text: 'gemma4:e4b', image: null, audio: null, video: null, '3d': null },
      selectedProvider: { text: 'ollama', image: null, audio: null, video: null, '3d': null },
    });
  });

  it('shows the selected model and provider', () => {
    render(<ModelParamsChip onOpen={vi.fn()} />);

    const chip = screen.getByRole('button', { name: /Model and parameters/ });
    expect(chip.textContent).toContain('gemma4:e4b');
    expect(chip.textContent).toContain('ollama');
  });

  it('calls onOpen when clicked', () => {
    const onOpen = vi.fn();
    render(<ModelParamsChip onOpen={onOpen} />);

    fireEvent.click(screen.getByRole('button', { name: /Model and parameters/ }));

    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('says "No model" when nothing is selected', () => {
    useModelStore.setState({
      selectedModel: { text: null, image: null, audio: null, video: null, '3d': null },
      selectedProvider: { text: null, image: null, audio: null, video: null, '3d': null },
    });

    render(<ModelParamsChip onOpen={vi.fn()} />);

    expect(screen.getByRole('button', { name: /no model selected/ }).textContent).toContain('No model');
  });
});
