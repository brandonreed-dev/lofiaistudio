import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ChatEmptyState } from './ChatEmptyState';
import { SUGGESTED_PROMPTS } from '../chatPromptHelpers';

describe('ChatEmptyState', () => {
  it('renders the hero copy and four suggested prompts', () => {
    render(<ChatEmptyState onPick={vi.fn()} />);

    expect(screen.getByText('What are we working on?')).toBeTruthy();
    expect(screen.getByText('Everything stays on this machine.')).toBeTruthy();
    expect(screen.getByText('Suggested prompts')).toBeTruthy();
    expect(screen.getAllByTestId('suggested-prompt')).toHaveLength(4);
  });

  it('fills the composer with the chosen prompt', () => {
    const onPick = vi.fn();
    render(<ChatEmptyState onPick={onPick} />);

    fireEvent.click(screen.getByRole('button', { name: /Plan a project/ }));

    expect(onPick).toHaveBeenCalledWith(SUGGESTED_PROMPTS[1]!.prompt);
  });
});
