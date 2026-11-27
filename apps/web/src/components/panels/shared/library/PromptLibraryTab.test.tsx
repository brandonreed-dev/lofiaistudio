import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { PromptLibraryTab } from './PromptLibraryTab';

const PROMPTS = [
  { id: 'p1', name: 'Neon alley', prompt: 'rainy neon alley', negativePrompt: 'blurry' },
  { id: 'p2', name: 'Soft portrait', prompt: 'soft studio portrait' },
];

function mount(overrides: Partial<Parameters<typeof PromptLibraryTab>[0]> = {}) {
  const onUse = vi.fn();
  const onDelete = vi.fn();
  const onAdd = vi.fn();
  render(
    <PromptLibraryTab
      prompts={PROMPTS}
      description="Saved prompts"
      emptyHint="Save one"
      withNegative
      onUse={onUse}
      onDelete={onDelete}
      onAdd={onAdd}
      {...overrides}
    />,
  );
  return { onUse, onDelete, onAdd };
}

describe('PromptLibraryTab', () => {
  it('uses and deletes a saved prompt', () => {
    const { onUse, onDelete } = mount();

    fireEvent.click(screen.getAllByRole('button', { name: 'Use prompt' })[0]!);
    expect(onUse).toHaveBeenCalledWith(expect.objectContaining({ id: 'p1', prompt: 'rainy neon alley' }));

    fireEvent.click(screen.getByRole('button', { name: 'Delete prompt Neon alley' }));
    expect(onDelete).toHaveBeenCalledWith('p1');
  });

  it('searches the library', () => {
    mount();
    fireEvent.change(screen.getByLabelText('Search prompts'), { target: { value: 'portrait' } });

    expect(screen.getByText('Soft portrait')).toBeTruthy();
    expect(screen.queryByText('Neon alley')).toBeNull();
  });

  it('saves a new prompt through the dialog', () => {
    const { onAdd } = mount();
    fireEvent.click(screen.getByRole('button', { name: 'Prompt' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'New look' } });
    fireEvent.change(screen.getByLabelText('Prompt'), { target: { value: 'a new look' } });
    fireEvent.change(screen.getByLabelText('Negative prompt'), { target: { value: 'blurry' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save prompt' }));

    expect(onAdd).toHaveBeenCalledWith({ name: 'New look', prompt: 'a new look', negativePrompt: 'blurry' });
  });
});
