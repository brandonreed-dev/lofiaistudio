import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useIsDark } from './useIsDark';
import { useAppStore } from '@/stores/appStore';

/**
 * The editor's effective dark flag.
 *
 * It has to agree with `Layout.tsx`, which toggles the `.dark` class: an explicit theme wins, and
 * `system` follows the OS — including *while the app is running*, because somebody flipping their
 * OS theme expects the editor to follow without a reload.
 */
type Listener = (event: { matches: boolean }) => void;

let listeners: Listener[];
let matches: boolean;

beforeEach(() => {
  listeners = [];
  matches = true;
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({
      get matches() {
        return matches;
      },
      addEventListener: (_event: string, listener: Listener) => void listeners.push(listener),
      removeEventListener: (_event: string, listener: Listener) =>
        void listeners.splice(listeners.indexOf(listener), 1),
    })),
  );
  useAppStore.setState({ theme: 'system' });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('useIsDark', () => {
  it('follows an explicit theme, whatever the OS says', () => {
    matches = false;
    useAppStore.setState({ theme: 'dark' });
    expect(renderHook(() => useIsDark()).result.current).toBe(true);

    matches = true;
    useAppStore.setState({ theme: 'light' });
    expect(renderHook(() => useIsDark()).result.current).toBe(false);
  });

  it('defers to the OS under `system`', () => {
    matches = true;
    expect(renderHook(() => useIsDark()).result.current).toBe(true);

    matches = false;
    expect(renderHook(() => useIsDark()).result.current).toBe(false);
  });

  it('re-evaluates when the OS preference changes at runtime', () => {
    matches = false;
    const { result } = renderHook(() => useIsDark());
    expect(result.current).toBe(false);

    matches = true;
    act(() => listeners.forEach((listener) => listener({ matches: true })));

    expect(result.current).toBe(true);
  });

  it('re-evaluates when the stored theme changes', () => {
    matches = false;
    const { result } = renderHook(() => useIsDark());
    expect(result.current).toBe(false);

    act(() => useAppStore.setState({ theme: 'dark' }));

    expect(result.current).toBe(true);
  });

  it('stops listening once the editor unmounts', () => {
    const { unmount } = renderHook(() => useIsDark());
    unmount();

    expect(listeners).toHaveLength(0);
  });

  it('assumes dark when the browser has no matchMedia at all', () => {
    // The editor is a dark surface; rendering it light on an unknown platform would be worse.
    vi.stubGlobal('matchMedia', undefined);
    useAppStore.setState({ theme: 'system' });

    expect(renderHook(() => useIsDark()).result.current).toBe(true);
  });
});
