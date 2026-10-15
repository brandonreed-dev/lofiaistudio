import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { axeViolations, describeViolations } from '@/test/axe';
import { EditorToolbar } from './EditorToolbar';

function renderToolbar(overrides: Partial<Parameters<typeof EditorToolbar>[0]> = {}) {
  const props = {
    name: 'Runtime Health Check',
    enabled: true,
    dirty: false,
    saving: false,
    onRename: vi.fn(),
    onToggleEnabled: vi.fn(),
    onSave: vi.fn(),
    ...overrides,
  };
  render(<EditorToolbar {...props} />);
  return props;
}

describe('EditorToolbar', () => {
  it('shows the workflow name and the Active switch', () => {
    renderToolbar();

    expect((screen.getByLabelText('Workflow name') as HTMLInputElement).value).toBe('Runtime Health Check');
    expect(screen.getByRole('switch', { name: 'Workflow active' }).getAttribute('aria-checked')).toBe('true');
  });

  it('marks the canvas as unsaved only when it is dirty', () => {
    const { unmount } = render(
      <EditorToolbar
        name="W"
        enabled
        dirty
        saving={false}
        onRename={vi.fn()}
        onToggleEnabled={vi.fn()}
        onSave={vi.fn()}
      />,
    );
    expect(screen.getByText('● Unsaved')).toBeTruthy();
    unmount();

    renderToolbar({ dirty: false });
    expect(screen.queryByText('● Unsaved')).toBeNull();
  });

  it('commits a renamed workflow on blur', () => {
    const props = renderToolbar();

    const input = screen.getByLabelText('Workflow name');
    fireEvent.change(input, { target: { value: '  Health check  ' } });
    fireEvent.blur(input);

    expect(props.onRename).toHaveBeenCalledWith('Health check');
  });

  it('does not write an unchanged or empty name', () => {
    const props = renderToolbar();

    const input = screen.getByLabelText('Workflow name');
    fireEvent.blur(input);
    expect(props.onRename).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: '   ' } });
    fireEvent.blur(input);
    expect(props.onRename).not.toHaveBeenCalled();
    expect((input as HTMLInputElement).value).toBe('Runtime Health Check');
  });

  it('abandons an edit on Escape', () => {
    const props = renderToolbar();

    const input = screen.getByLabelText('Workflow name');
    fireEvent.change(input, { target: { value: 'Typed but not wanted' } });
    fireEvent.keyDown(input, { key: 'Escape' });

    expect((input as HTMLInputElement).value).toBe('Runtime Health Check');
    expect(props.onRename).not.toHaveBeenCalled();
  });

  it('toggles the workflow on and off', () => {
    const props = renderToolbar({ enabled: false });

    fireEvent.click(screen.getByRole('switch', { name: 'Workflow active' }));

    expect(props.onToggleEnabled).toHaveBeenCalledWith(true);
  });

  it('saves, and blocks a second save while one is in flight', () => {
    const props = renderToolbar();

    fireEvent.click(screen.getByRole('button', { name: /Save/ }));
    expect(props.onSave).toHaveBeenCalledTimes(1);

    renderToolbar({ saving: true });
    const buttons = screen.getAllByRole('button', { name: /Saving/ });
    expect(buttons[0].hasAttribute('disabled')).toBe(true);
  });

  it('has no accessibility violations', async () => {
    renderToolbar();

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
