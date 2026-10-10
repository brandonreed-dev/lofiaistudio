import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { GROUP_CHAT_MODE_LABELS, LimitSlider, RoomModeToggle } from './RoomModeToggle';
import { axeViolations, describeViolations } from '@/test/axe';

describe('RoomModeToggle', () => {
  it('renders both modes with their labels', () => {
    render(<RoomModeToggle mode="round-robin" onChange={() => {}} />);

    expect(screen.getByRole('button', { name: GROUP_CHAT_MODE_LABELS['round-robin'] })).toBeTruthy();
    expect(screen.getByRole('button', { name: GROUP_CHAT_MODE_LABELS['judge-jury'] })).toBeTruthy();
  });

  it('explains round-robin while round-robin is active', () => {
    render(<RoomModeToggle mode="round-robin" onChange={() => {}} />);

    expect(screen.getByText('Every agent in the room speaks each round, in order.')).toBeTruthy();
  });

  it('explains the judge while judge-jury is active', () => {
    render(<RoomModeToggle mode="judge-jury" onChange={() => {}} />);

    expect(
      screen.getByText('A Judge orchestrates the jury: it plans, delegates, reviews and decides when to stop.'),
    ).toBeTruthy();
  });

  it('reports the mode that was clicked', () => {
    const onChange = vi.fn();
    render(<RoomModeToggle mode="round-robin" onChange={onChange} />);

    fireEvent.click(screen.getByRole('button', { name: GROUP_CHAT_MODE_LABELS['judge-jury'] }));

    expect(onChange).toHaveBeenCalledWith('judge-jury');
  });

  it('reports the current mode when it is re-clicked', () => {
    const onChange = vi.fn();
    render(<RoomModeToggle mode="judge-jury" onChange={onChange} />);

    fireEvent.click(screen.getByRole('button', { name: GROUP_CHAT_MODE_LABELS['judge-jury'] }));

    expect(onChange).toHaveBeenCalledWith('judge-jury');
  });
});

describe('LimitSlider', () => {
  function slider(): HTMLInputElement {
    return screen.getByRole('slider') as HTMLInputElement;
  }

  it('renders the label and the current value', () => {
    render(<LimitSlider label="Max Rounds" min={1} max={10} value={4} onChange={() => {}} />);

    expect(screen.getByText('Max Rounds')).toBeTruthy();
    expect(screen.getByText('4')).toBeTruthy();
  });

  it('applies the range bounds to the input', () => {
    render(<LimitSlider label="Max Rounds" min={2} max={7} value={5} onChange={() => {}} />);

    expect(slider().min).toBe('2');
    expect(slider().max).toBe('7');
    expect(slider().step).toBe('1');
    expect(slider().value).toBe('5');
  });

  it('reports the new value as a number', () => {
    const onChange = vi.fn();
    render(<LimitSlider label="Max Rounds" min={1} max={10} value={1} onChange={onChange} />);

    fireEvent.change(slider(), { target: { value: '6' } });

    expect(onChange).toHaveBeenCalledWith(6);
  });

  it('shows the hint only when one is supplied', () => {
    const { rerender } = render(<LimitSlider label="Max Rounds" min={1} max={10} value={1} onChange={() => {}} />);
    expect(screen.queryByText('How many rounds to allow.')).toBeNull();

    rerender(
      <LimitSlider
        label="Max Rounds"
        min={1}
        max={10}
        value={1}
        onChange={() => {}}
        hint="How many rounds to allow."
      />,
    );
    expect(screen.getByText('How many rounds to allow.')).toBeTruthy();
  });

  it('has no accessibility violations', async () => {
    render(
      <>
        <RoomModeToggle mode="judge-jury" onChange={() => {}} />
        <LimitSlider
          label="Max Rounds"
          min={1}
          max={10}
          value={4}
          onChange={() => {}}
          hint="How many rounds to allow."
        />
      </>,
    );

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
