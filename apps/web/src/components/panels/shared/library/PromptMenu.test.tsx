import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { PromptMenu, type PromptMenuEntry } from './PromptMenu';

const PROMPTS: PromptMenuEntry[] = [
  { id: 'p1', name: 'Red fox', prompt: 'a red fox in snow', negativePrompt: 'blurry' },
  { id: 'p2', name: 'Paper boat', prompt: 'a paper boat on a river' },
];

function mount(overrides: Partial<Parameters<typeof PromptMenu>[0]> = {}) {
  const onUse = vi.fn();
  const onSave = vi.fn();
  const onDelete = vi.fn();
  const onManage = vi.fn();
  render(
    <PromptMenu
      prompts={PROMPTS}
      value="a red fox"
      negativeValue="blurry"
      withNegative
      onUse={onUse}
      onSave={onSave}
      onDelete={onDelete}
      onManage={onManage}
      {...overrides}
    />,
  );
  return { onUse, onSave, onDelete, onManage };
}

function openMenu() {
  fireEvent.click(screen.getByRole('button', { name: 'Prompts' }));
  return screen.getByRole('dialog', { name: 'Prompts' });
}

describe('PromptMenu', () => {
  it('fills the composer from a saved prompt and closes', () => {
    const { onUse } = mount();

    const menu = openMenu();
    fireEvent.click(within(menu).getByRole('button', { name: /^Red fox/ }));

    expect(onUse).toHaveBeenCalledWith(PROMPTS[0]);
    expect(screen.queryByRole('dialog', { name: 'Prompts' })).toBeNull();
  });

  it('shows the empty state and keeps the save action available', () => {
    mount({ prompts: [] });

    const menu = openMenu();

    expect(within(menu).getByText('No saved prompts yet.')).toBeTruthy();
    expect(within(menu).getByRole('button', { name: 'Save current prompt' })).toBeTruthy();
  });

  it('saves the current prompt and negative prompt under a name', () => {
    const { onSave } = mount();

    openMenu();
    fireEvent.click(screen.getByRole('button', { name: 'Save current prompt' }));

    const nameInput = screen.getByLabelText('Prompt name') as HTMLInputElement;
    expect(nameInput.value).toBe('a red fox');
    expect(screen.getByText('Saves the current prompt and negative prompt.')).toBeTruthy();

    fireEvent.change(nameInput, { target: { value: 'Fox study' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onSave).toHaveBeenCalledWith({
      name: 'Fox study',
      prompt: 'a red fox',
      negativePrompt: 'blurry',
    });
    expect(screen.queryByRole('dialog', { name: 'Prompts' })).toBeNull();
  });

  it('omits the negative prompt when the panel has none', () => {
    const { onSave } = mount({ withNegative: false, negativeValue: 'blurry' });

    openMenu();
    fireEvent.click(screen.getByRole('button', { name: 'Save current prompt' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onSave).toHaveBeenCalledWith({ name: 'a red fox', prompt: 'a red fox' });
  });

  it('disables saving when the composer is empty', () => {
    mount({ value: '' });

    openMenu();

    const save = screen.getByRole('button', { name: 'Save current prompt' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
  });

  it('deletes a saved prompt', () => {
    const { onDelete } = mount();

    const menu = openMenu();
    fireEvent.click(within(menu).getByRole('button', { name: 'Delete prompt Red fox' }));

    expect(onDelete).toHaveBeenCalledWith('p1');
  });

  it('opens the panel prompt library from Manage prompts', () => {
    const { onManage } = mount();

    openMenu();
    fireEvent.click(screen.getByRole('button', { name: 'Manage prompts' }));

    expect(onManage).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog', { name: 'Prompts' })).toBeNull();
  });

  it('closes the naming form on Escape, then the menu on the next Escape', () => {
    mount();

    openMenu();
    fireEvent.click(screen.getByRole('button', { name: 'Save current prompt' }));

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByLabelText('Prompt name')).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Prompts' })).toBeTruthy();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Prompts' })).toBeNull();
  });

  it('closes when clicking outside the menu', () => {
    mount();

    openMenu();
    fireEvent.mouseDown(document.body);

    expect(screen.queryByRole('dialog', { name: 'Prompts' })).toBeNull();
  });
});
