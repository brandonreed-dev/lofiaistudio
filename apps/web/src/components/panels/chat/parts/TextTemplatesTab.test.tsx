import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { TextTemplatesTab } from './TextTemplatesTab';
import type { TextTemplate } from '../types';
import { axeViolations, describeViolations } from '@/test/axe';

const stores = vi.hoisted(() => ({
  templates: [] as TextTemplate[],
  applyTemplate: vi.fn(),
  deleteTemplate: vi.fn(),
  pushToast: vi.fn(),
}));

vi.mock('@/stores/chatStore', () => ({
  useChatStore: (selector: (state: typeof stores) => unknown) => selector(stores),
}));

vi.mock('@/stores/orchestrationStore', () => ({
  useOrchestrationStore: (selector: (state: typeof stores) => unknown) => selector(stores),
}));

function template(overrides: Partial<TextTemplate> = {}): TextTemplate {
  return {
    id: 't1',
    name: 'Coding',
    createdAt: '2026-01-01T00:00:00.000Z',
    provider: null,
    model: null,
    parameters: {},
    systemPrompt: '',
    sttModel: null,
    ttsModel: null,
    sessionSummaryFormat: 'none',
    memory: { enabled: false, mode: 'none', windowSize: 10, summaryFrequency: 5 },
    ...overrides,
  };
}

describe('TextTemplatesTab', () => {
  beforeEach(() => {
    stores.templates = [];
    stores.applyTemplate.mockReset();
    stores.deleteTemplate.mockReset();
    stores.pushToast.mockReset();
  });

  it('counts the saved templates', () => {
    stores.templates = [template()];
    const { unmount } = render(<TextTemplatesTab onOpenChat={() => {}} />);
    expect(screen.getByText('1 template')).toBeTruthy();
    unmount();

    stores.templates = [template(), template({ id: 't2', name: 'Writing' })];
    render(<TextTemplatesTab onOpenChat={() => {}} />);
    expect(screen.getByText('2 templates')).toBeTruthy();
  });

  it('shows the empty state when nothing is saved', () => {
    render(<TextTemplatesTab onOpenChat={() => {}} />);

    expect(screen.getByText('No saved templates')).toBeTruthy();
    expect(screen.getByText(/Configure the Parameters panel/)).toBeTruthy();
  });

  it('falls back to "Default settings" when a template captures nothing', () => {
    stores.templates = [template()];
    render(<TextTemplatesTab onOpenChat={() => {}} />);

    expect(screen.getByText('Default settings')).toBeTruthy();
  });

  it('summarises provider, model, temperature and memory', () => {
    stores.templates = [
      template({
        provider: 'unsloth',
        model: 'gemma3',
        parameters: { temperature: 0.7 },
        memory: { enabled: true, mode: 'window', windowSize: 10, summaryFrequency: 5 },
      }),
    ];
    render(<TextTemplatesTab onOpenChat={() => {}} />);

    expect(screen.getByText('unsloth · gemma3 · temp 0.7 · memory:window')).toBeTruthy();
  });

  it('omits the temperature when it was not captured', () => {
    stores.templates = [template({ provider: 'ollama', model: 'llama3' })];
    render(<TextTemplatesTab onOpenChat={() => {}} />);

    expect(screen.getByText('ollama · llama3')).toBeTruthy();
  });

  it('shows the description only when there is one', () => {
    stores.templates = [template({ description: 'for refactors' })];
    render(<TextTemplatesTab onOpenChat={() => {}} />);

    expect(screen.getByText('for refactors')).toBeTruthy();
  });

  it('applies a template, toasts and returns to chat', () => {
    const onOpenChat = vi.fn();
    const saved = template();
    stores.templates = [saved];
    render(<TextTemplatesTab onOpenChat={onOpenChat} />);

    fireEvent.click(screen.getByText('Coding'));

    expect(stores.applyTemplate).toHaveBeenCalledWith(saved);
    expect(stores.pushToast).toHaveBeenCalledWith('Applied template "Coding"');
    expect(onOpenChat).toHaveBeenCalledTimes(1);
  });

  it('deletes a template without applying it or leaving the tab', () => {
    const onOpenChat = vi.fn();
    stores.templates = [template()];
    render(<TextTemplatesTab onOpenChat={onOpenChat} />);

    fireEvent.click(screen.getByRole('button', { name: 'Delete this template' }));

    expect(stores.deleteTemplate).toHaveBeenCalledWith('t1');
    // stopPropagation must keep the row's apply handler from firing.
    expect(stores.applyTemplate).not.toHaveBeenCalled();
    expect(onOpenChat).not.toHaveBeenCalled();
    expect(stores.pushToast).not.toHaveBeenCalled();
  });

  it('has no accessibility violations', async () => {
    render(<TextTemplatesTab onOpenChat={() => {}} />);

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
