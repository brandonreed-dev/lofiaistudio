import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { Spinner } from '@/components/ui/spinner';
import { axeViolations, describeViolations } from '@/test/axe';

describe('Spinner', () => {
  it('should render with default size', () => {
    render(<Spinner />);
    const spinner = screen.getByRole('status');
    expect(spinner).toBeDefined();
  });

  it('has no accessibility violations', async () => {
    render(<Spinner />);

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
