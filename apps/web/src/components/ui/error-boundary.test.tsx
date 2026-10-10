import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { ErrorBoundary } from './error-boundary';

function BrokenChild(): JSX.Element {
  throw new Error('Test crash');
}

function GoodChild(): JSX.Element {
  return <div>Working child</div>;
}

// Suppress React's error boundary logging during tests
const originalConsoleError = console.error;
function suppressReactErrors(): void {
  console.error = (...args: unknown[]) => {
    if (typeof args[0] === 'string' && args[0].includes('Error: Uncaught')) return;
    if (typeof args[0] === 'string' && args[0].includes('The above error occurred')) return;
    originalConsoleError(...args);
  };
}

describe('ErrorBoundary', () => {
  afterEach(() => {
    console.error = originalConsoleError;
  });

  it('renders children when no error occurs', () => {
    render(
      <ErrorBoundary>
        <GoodChild />
      </ErrorBoundary>,
    );
    expect(screen.getByText('Working child')).toBeDefined();
  });

  it('renders fallback when provided and child throws', () => {
    suppressReactErrors();
    render(
      <ErrorBoundary fallback={<div>Custom fallback</div>}>
        <BrokenChild />
      </ErrorBoundary>,
    );

    expect(screen.getByText('Custom fallback')).toBeDefined();
  });

  it('renders default error UI when child throws without fallback', () => {
    suppressReactErrors();
    render(
      <ErrorBoundary>
        <BrokenChild />
      </ErrorBoundary>,
    );

    expect(screen.getByText('Something went wrong')).toBeDefined();
    expect(screen.getByText('Test crash')).toBeDefined();
  });

  it('calls onError callback when child throws', () => {
    suppressReactErrors();
    const onError = vi.fn();

    render(
      <ErrorBoundary onError={onError}>
        <BrokenChild />
      </ErrorBoundary>,
    );

    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0][0].message).toBe('Test crash');
  });
});
