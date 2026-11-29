import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { ChatPromptMenu } from './ChatPromptMenu';
import type { ChatPromptTemplate } from '../types';

const { chat, pushToast } = vi.hoisted(() => ({
  chat: {
    promptTemplates: [] as ChatPromptTemplate[],
    addTemplate: vi.fn(),
    deletePromptTemplate: vi.fn(),
  },
  pushToast: vi.fn(),
}));

vi.mock('@/stores/chatStore', () => ({
  useChatStore: (selector: (state: typeof chat) => unknown) => selector(chat),
}));
vi.mock('@/stores/orchestrationStore', () => ({
  useOrchestrationStore: (selector: (state: { pushToast: typeof pushToast }) => unknown) => selector({ pushToast }),
}));

function prompt(overrides: Partial<ChatPromptTemplate> = {}): ChatPromptTemplate {
  return {
    id: 'p1',
    name: 'Summarize',
    prompt: 'Summarize the following text.',
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

function mount(overrides: Partial<Parameters<typeof ChatPromptMenu>[0]> = {}) {
  const onUse = vi.fn();
  const onManage = vi.fn();
  render(<ChatPromptMenu value="Draft a launch email" onUse={onUse} onManage={onManage} {...overrides} />);
  return { onUse, onManage };
}

function openMenu() {
  fireEvent.click(screen.getByRole('button', { name: 'Prompts' }));
  return screen.getByRole('dialog', { name: 'Prompts' });
}

describe('ChatPromptMenu', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chat.promptTemplates = [];
  });

  it('lists saved prompts and fills the composer with the chosen one', () => {
    chat.promptTemplates = [prompt()];
    const { onUse } = mount();

    const menu = openMenu();
    fireEvent.click(within(menu).getByRole('button', { name: /^Summarize/ }));

    expect(onUse).toHaveBeenCalledWith('Summarize the following text.');
    expect(screen.queryByRole('dialog', { name: 'Prompts' })).toBeNull();
  });

  it('explains when no prompts have been saved', () => {
    mount();

    const menu = openMenu();

    expect(within(menu).getByText('No saved prompts yet.')).toBeTruthy();
    expect(within(menu).getByRole('button', { name: /Save current text as prompt/ })).toBeTruthy();
  });

  it('saves the composer text under a name', () => {
    mount();

    openMenu();
    fireEvent.click(screen.getByRole('button', { name: /Save current text as prompt/ }));

    const nameInput = screen.getByLabelText('Prompt name') as HTMLInputElement;
    expect(nameInput.value).toBe('Draft a launch email');

    fireEvent.change(nameInput, { target: { value: 'Launch email' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(chat.addTemplate).toHaveBeenCalledWith({
      name: 'Launch email',
      prompt: 'Draft a launch email',
    });
    expect(pushToast).toHaveBeenCalledWith('Saved prompt "Launch email"');
    expect(screen.queryByRole('dialog', { name: 'Prompts' })).toBeNull();
  });

  it('disables saving when the composer is empty', () => {
    mount({ value: '' });

    openMenu();

    const save = screen.getByRole('button', { name: /Save current text as prompt/ }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
  });

  it('deletes a saved prompt from the menu', () => {
    chat.promptTemplates = [prompt()];
    mount();

    const menu = openMenu();
    fireEvent.click(within(menu).getByRole('button', { name: 'Delete prompt Summarize' }));

    expect(chat.deletePromptTemplate).toHaveBeenCalledWith('p1');
  });

  it('opens the Prompts tab from Manage prompts', () => {
    const { onManage } = mount();

    openMenu();
    fireEvent.click(screen.getByRole('button', { name: /Manage prompts/ }));

    expect(onManage).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog', { name: 'Prompts' })).toBeNull();
  });

  it('closes the naming form on Escape, then the menu on the next Escape', () => {
    mount();

    openMenu();
    fireEvent.click(screen.getByRole('button', { name: /Save current text as prompt/ }));
    expect(screen.getByLabelText('Prompt name')).toBeTruthy();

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
