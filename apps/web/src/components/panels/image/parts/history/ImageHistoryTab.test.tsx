import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ImageHistoryTab } from './ImageHistoryTab';
import { useImageStore } from '@/stores/imageStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import type { ImageActions } from '../../hooks/useImageActions';

/**
 * The history tab.
 *
 * The three empty states are the point: "nothing matches your search", "nothing matches the starred
 * filter" and "nothing has been generated" send a person to three different actions, and a single
 * generic message sends them to none.
 */
function image(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    url: `blob:${id}`,
    prompt: `prompt ${id}`,
    params: { width: 512, height: 512 },
    timestamp: '2026-10-15T09:00:00.000Z',
    ...overrides,
  };
}

function actions(): ImageActions {
  return {
    reuseSettings: vi.fn(),
    useAsReference: vi.fn(),
    makeVariation: vi.fn(),
    download: vi.fn(),
    saveToStorage: vi.fn(),
    remove: vi.fn(),
    savingToStorage: false,
    canSaveToStorage: true,
  };
}

function setup(state: Record<string, unknown> = {}) {
  const clearImages = vi.fn();
  const setSelectedImage = vi.fn();
  useImageStore.setState({
    images: [image('a'), image('b')],
    isStarred: () => false,
    getTags: () => [],
    showStarsOnly: false,
    searchQuery: '',
    sortBy: 'newest',
    clearImages,
    setSelectedImage,
    toggleStar: vi.fn(),
    ...state,
  });
  const pushToast = vi.fn();
  useOrchestrationStore.setState({ pushToast });
  render(<ImageHistoryTab actions={actions()} />);
  return { clearImages, setSelectedImage, pushToast };
}

beforeEach(() => {
  useImageStore.setState({ images: [], showStarsOnly: false, searchQuery: '', sortBy: 'newest' });
});

describe('ImageHistoryTab', () => {
  it('renders one card per image, captioned with its prompt', () => {
    setup();

    expect(screen.getByText(/prompt a/)).toBeTruthy();
    expect(screen.getByText(/prompt b/)).toBeTruthy();
  });

  it('points an empty history at the generator', () => {
    setup({ images: [] });

    expect(screen.getByText('No images yet — generate one in the Generator tab.')).toBeTruthy();
  });

  it('distinguishes an empty search from an empty history', () => {
    setup({ searchQuery: 'nothing matches this' });

    expect(screen.getByText('No images match your search.')).toBeTruthy();
  });

  it('explains the starred filter when it hides everything', () => {
    setup({ showStarsOnly: true });

    expect(screen.getByText('No images match the starred filter.')).toBeTruthy();
  });

  it('clears the history, the lightbox target and says so', () => {
    const { clearImages, setSelectedImage, pushToast } = setup();

    fireEvent.click(screen.getByText('Clear All'));

    expect(clearImages).toHaveBeenCalledTimes(1);
    // The lightbox may be open on an image that no longer exists.
    expect(setSelectedImage).toHaveBeenCalledWith(null);
    expect(pushToast).toHaveBeenCalledWith('Image history cleared');
  });
});
