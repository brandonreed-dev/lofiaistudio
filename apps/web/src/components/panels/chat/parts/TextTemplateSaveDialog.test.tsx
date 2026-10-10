import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { TextTemplateSaveDialog } from './TextTemplateSaveDialog';
import { axeViolations, describeViolations } from '@/test/axe';

const { saveTemplate } = vi.hoisted(() => ({ saveTemplate: vi.fn() }));

vi.mock('@/stores/chatStore', () => ({
  useChatStore: (selector: (state: { saveTemplate: typeof saveTemplate }) => unknown) => selector({ saveTemplate }),
}));

function nameInput(): HTMLInputElement {
  return screen.getByLabelText('Template name') as HTMLInputElement;
}

function descriptionInput(): HTMLTextAreaElement {
  return screen.getByLabelText('Template description') as HTMLTextAreaElement;
}

function saveButton(): HTMLButtonElement {
  return screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
}

describe('TextTemplateSaveDialog', () => {
  beforeEach(() => {
    saveTemplate.mockReset();
  });

  it('renders nothing when closed', () => {
    const { container } = render(<TextTemplateSaveDialog open={false} onClose={() => {}} />);
    expect(container.innerHTML).toBe('');
  });

  it('renders an accessible, labelled dialog when open', () => {
    render(<TextTemplateSaveDialog open onClose={() => {}} />);

    expect(screen.getByRole('dialog', { name: 'Save Template' })).toBeTruthy();
    expect(screen.getByText('Name the template and optionally describe it.')).toBeTruthy();
  });

  it('keeps Save disabled until a non-blank name is entered', () => {
    render(<TextTemplateSaveDialog open onClose={() => {}} />);
    expect(saveButton().disabled).toBe(true);

    fireEvent.change(nameInput(), { target: { value: '   ' } });
    expect(saveButton().disabled).toBe(true);

    fireEvent.change(nameInput(), { target: { value: 'My Template' } });
    expect(saveButton().disabled).toBe(false);
  });

  it('saves a trimmed name with the description and closes', () => {
    const onClose = vi.fn();
    render(<TextTemplateSaveDialog open onClose={onClose} />);

    fireEvent.change(nameInput(), { target: { value: '  My Template  ' } });
    fireEvent.change(descriptionInput(), { target: { value: 'for coding' } });
    fireEvent.click(saveButton());

    expect(saveTemplate).toHaveBeenCalledWith('My Template', 'for coding');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('treats the description as optional', () => {
    render(<TextTemplateSaveDialog open onClose={() => {}} />);

    fireEvent.change(nameInput(), { target: { value: 'No description' } });
    fireEvent.click(saveButton());

    expect(saveTemplate).toHaveBeenCalledWith('No description', '');
  });

  it('saves on Enter in the name field', () => {
    render(<TextTemplateSaveDialog open onClose={() => {}} />);

    fireEvent.change(nameInput(), { target: { value: 'Entered' } });
    fireEvent.keyDown(nameInput(), { key: 'Enter' });

    expect(saveTemplate).toHaveBeenCalledWith('Entered', '');
  });

  it('ignores Enter while the name is blank', () => {
    render(<TextTemplateSaveDialog open onClose={() => {}} />);

    fireEvent.keyDown(nameInput(), { key: 'Enter' });

    expect(saveTemplate).not.toHaveBeenCalled();
  });

  it('clears both fields after saving', () => {
    const { rerender } = render(<TextTemplateSaveDialog open onClose={() => {}} />);
    fireEvent.change(nameInput(), { target: { value: 'Once' } });
    fireEvent.change(descriptionInput(), { target: { value: 'desc' } });
    fireEvent.click(saveButton());

    rerender(<TextTemplateSaveDialog open={false} onClose={() => {}} />);
    rerender(<TextTemplateSaveDialog open onClose={() => {}} />);

    expect(nameInput().value).toBe('');
    expect(descriptionInput().value).toBe('');
  });

  it('closes without saving when Cancel is pressed', () => {
    const onClose = vi.fn();
    render(<TextTemplateSaveDialog open onClose={onClose} />);

    fireEvent.change(nameInput(), { target: { value: 'Discarded' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(saveTemplate).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('has no accessibility violations', async () => {
    render(<TextTemplateSaveDialog open onClose={() => {}} />);

    // `document.body`, not the render container: the dialog portals, so a scoped
    // check would silently report clean (see `test/axe.ts`).
    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
