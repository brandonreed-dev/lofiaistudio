import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { HistoryToolbar } from './HistoryToolbar';
import { useImageStore } from '@/stores/imageStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';

/**
 * The history toolbar.
 *
 * Its rules are about not offering what cannot work: the starred filter only appears once something is
 * starred, and Batch / Clear All only appear once there is a history to act on. Batch downloads the
 * *filtered* set, so "starred only" plus Batch is a real export of the favourites.
 */
const batchDownloadImages = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('@/components/panels/image/hooks/useImageDownloads', () => ({ batchDownloadImages }));

function image(id: string, overrides: Record<string, unknown> = {}) {
  return { id, url: `blob:${id}`, prompt: `prompt ${id}`, params: { width: 512, height: 512 }, ...overrides };
}

function setup(state: Record<string, unknown> = {}) {
  const onClearAll = vi.fn();
  useImageStore.setState({
    images: [image('a'), image('b')],
    isStarred: (id: string) => id === 'a',
    showStarsOnly: false,
    setShowStarsOnly: vi.fn(),
    searchQuery: '',
    setSearchQuery: vi.fn(),
    sortBy: 'newest',
    setSortBy: vi.fn(),
    ...state,
  });
  useOrchestrationStore.setState({ pushToast: vi.fn() });
  render(<HistoryToolbar onClearAll={onClearAll} />);
  return { onClearAll };
}

beforeEach(() => {
  batchDownloadImages.mockClear();
});

describe('HistoryToolbar', () => {
  it('always shows its own title', () => {
    setup();

    expect(screen.getByText('Image History')).toBeTruthy();
  });

  it('offers the starred filter only once something is starred', () => {
    setup({ isStarred: () => false });

    expect(screen.queryByText('Starred')).toBeNull();
  });

  it('toggles the starred filter', () => {
    const setShowStarsOnly = vi.fn();
    setup({ setShowStarsOnly, showStarsOnly: false });

    fireEvent.click(screen.getByText('Starred'));

    expect(setShowStarsOnly).toHaveBeenCalledWith(true);
  });

  it('hides the bulk actions and the filter row when there is no history', () => {
    setup({ images: [] });

    expect(screen.queryByText('Batch')).toBeNull();
    expect(screen.queryByText('Clear All')).toBeNull();
    expect(screen.queryByPlaceholderText('Search by prompt or tag...')).toBeNull();
  });

  it('batches the whole history when no filter is on', () => {
    setup();

    fireEvent.click(screen.getByText('Batch'));

    expect(batchDownloadImages).toHaveBeenCalledTimes(1);
    expect((batchDownloadImages.mock.calls[0]![0] as unknown[]).length).toBe(2);
  });

  it('batches only the starred images when the filter is on', () => {
    setup({ showStarsOnly: true });

    fireEvent.click(screen.getByText('Batch'));

    const targets = batchDownloadImages.mock.calls[0]![0] as { id: string }[];
    expect(targets.map((img) => img.id)).toEqual(['a']);
  });

  it('hands Clear All to the panel, which owns the confirmation', () => {
    const { onClearAll } = setup();

    fireEvent.click(screen.getByText('Clear All'));

    expect(onClearAll).toHaveBeenCalledTimes(1);
  });

  it('drives the search box and the sort order through the store', () => {
    const setSearchQuery = vi.fn();
    const setSortBy = vi.fn();
    setup({ setSearchQuery, setSortBy });

    fireEvent.change(screen.getByPlaceholderText('Search by prompt or tag...'), { target: { value: 'fox' } });
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'seed-desc' } });

    expect(setSearchQuery).toHaveBeenCalledWith('fox');
    expect(setSortBy).toHaveBeenCalledWith('seed-desc');
  });
});
