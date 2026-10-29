import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { CheckMark } from './CheckMark';

/** A badge, tested so a refactor cannot quietly render an empty span. */
describe('CheckMark', () => {
  it('renders a tick inside its badge', () => {
    const { container } = render(<CheckMark />);

    expect(container.querySelector('span')).toBeTruthy();
    expect(container.querySelector('path')?.getAttribute('d')).toBe('M20 6 9 17l-5-5');
  });
});
