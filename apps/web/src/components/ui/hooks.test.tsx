import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useLocalStorageState } from './hooks';

function TestComponent({ keyName, fallback }: { keyName: string; fallback: unknown }) {
  const [value, setValue] = useLocalStorageState(keyName, fallback);
  return (
    <div>
      <span data-testid="value">{JSON.stringify(value)}</span>
      <button onClick={() => setValue('updated')}>Update</button>
    </div>
  );
}

describe('useLocalStorageState', () => {
  const mockStorage = new Map<string, string>();

  beforeEach(() => {
    mockStorage.clear();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => mockStorage.get(key) ?? null,
      setItem: (key: string, value: string) => mockStorage.set(key, value),
      removeItem: (key: string) => mockStorage.delete(key),
      clear: () => mockStorage.clear(),
      get length() { return mockStorage.size; },
      key: (index: number) => Array.from(mockStorage.keys())[index] ?? null,
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('returns the fallback value when localStorage is empty', () => {
    render(<TestComponent keyName="test-key-1" fallback="default" />);
    expect(screen.getByTestId('value').textContent).toBe('"default"');
  });

  it('reads existing value from localStorage', () => {
    mockStorage.set('test-key-2', '"existing"');
    render(<TestComponent keyName="test-key-2" fallback="default" />);
    expect(screen.getByTestId('value').textContent).toBe('"existing"');
  });

  it('writes updated value to localStorage', () => {
    render(<TestComponent keyName="test-key-3" fallback="initial" />);
    act(() => {
      fireEvent.click(screen.getByText('Update'));
    });
    expect(screen.getByTestId('value').textContent).toBe('"updated"');
    expect(mockStorage.get('test-key-3')).toBe('"updated"');
  });

  it('handles object fallback values', () => {
    render(<TestComponent keyName="test-key-4" fallback={{ count: 0 }} />);
    expect(screen.getByTestId('value').textContent).toBe('{"count":0}');
  });

  it('handles corrupt localStorage gracefully', () => {
    mockStorage.set('test-key-5', 'not-valid-json{{{');
    render(<TestComponent keyName="test-key-5" fallback="fallback-val" />);
    expect(screen.getByTestId('value').textContent).toBe('"fallback-val"');
  });
});
