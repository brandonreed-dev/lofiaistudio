import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { fireEvent } from '@testing-library/react';
import { useChatHotkeys } from './useChatHotkeys';

function setup(overrides: Partial<Parameters<typeof useChatHotkeys>[0]> = {}) {
  const onSearch = vi.fn();
  const onEscape = vi.fn();
  renderHook(() => useChatHotkeys({ onSearch, onEscape, ...overrides }));
  return { onSearch, onEscape };
}

describe('useChatHotkeys', () => {
  it('toggles search on Cmd+K and Ctrl+K', () => {
    const { onSearch } = setup();

    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });

    expect(onSearch).toHaveBeenCalledTimes(2);
  });

  it('calls the escape handler', () => {
    const { onEscape } = setup();

    fireEvent.keyDown(window, { key: 'Escape' });

    expect(onEscape).toHaveBeenCalledTimes(1);
  });

  it('ignores a bare k and unrelated keys', () => {
    const { onSearch, onEscape } = setup();

    fireEvent.keyDown(window, { key: 'k' });
    fireEvent.keyDown(window, { key: 'j', metaKey: true });

    expect(onSearch).not.toHaveBeenCalled();
    expect(onEscape).not.toHaveBeenCalled();
  });

  it('stops listening once unmounted', () => {
    const onSearch = vi.fn();
    const onEscape = vi.fn();
    const { unmount } = renderHook(() => useChatHotkeys({ onSearch, onEscape }));
    unmount();

    fireEvent.keyDown(window, { key: 'k', metaKey: true });

    expect(onSearch).not.toHaveBeenCalled();
  });
});
