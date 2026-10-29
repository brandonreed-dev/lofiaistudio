import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import { StarButton } from './StarButton';
import { useVideoStore } from '@/stores/videoStore';

/**
 * The star toggle.
 *
 * Two rules: it toggles the id it was given (not the selection), and it stops the click, because the
 * button sits inside a card whose own click opens the video — starring a clip should not also start
 * playing it.
 */
beforeEach(() => {
  useVideoStore.setState({ toggleStar: vi.fn(), isStarred: vi.fn(() => false) });
});

describe('StarButton', () => {
  it('toggles the id it was given', () => {
    const toggleStar = vi.fn();
    useVideoStore.setState({ toggleStar });

    const { container } = render(<StarButton id="v1" />);
    fireEvent.click(container.querySelector('button')!);

    expect(toggleStar).toHaveBeenCalledWith('v1');
  });

  it('does not let the click reach the card behind it', () => {
    const onCardClick = vi.fn();
    // The listener goes on the ancestor of React's root, which is what stopPropagation protects; a
    // handler on the root itself would fire before React could stop it. A listener rather than a JSX
    // onClick on a div keeps a non-interactive fixture free of the a11y rules.
    const card = document.createElement('div');
    const inner = document.createElement('div');
    card.appendChild(inner);
    document.body.appendChild(card);
    card.addEventListener('click', onCardClick);
    render(<StarButton id="v1" />, { container: inner });

    fireEvent.click(inner.querySelector('button')!);

    expect(onCardClick).not.toHaveBeenCalled();
    card.remove();
  });

  it('fills the star only for a starred video', () => {
    const { container, unmount } = render(<StarButton id="v1" />);
    expect(container.querySelector('svg')?.getAttribute('fill')).toBe('none');
    unmount();

    useVideoStore.setState({ isStarred: vi.fn(() => true) });
    const starred = render(<StarButton id="v1" />);
    expect(starred.container.querySelector('svg')?.getAttribute('fill')).toBe('currentColor');
  });
});
