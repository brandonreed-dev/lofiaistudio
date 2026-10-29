import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import { StarButton } from './StarButton';
import { useAudioStore } from '@/stores/audioStore';

/**
 * The audio star toggle — the video one's sibling, pinned separately because they read different
 * stores. It toggles the id it was given and stops the click, so starring a take inside its card does
 * not also start playback.
 */
/**
 * A card with a real click listener, wrapped around a render container.
 *
 * The listener goes on the *ancestor* of React's root, because that is what `stopPropagation` has to
 * protect: a handler on the root itself would fire before React could stop it. A listener rather than
 * a JSX `onClick` on a div keeps a non-interactive fixture free of the a11y rules.
 */
function cardWithListener(onClick: () => void): { card: HTMLElement; inner: HTMLElement } {
  const card = document.createElement('div');
  const inner = document.createElement('div');
  card.appendChild(inner);
  document.body.appendChild(card);
  card.addEventListener('click', onClick);
  return { card, inner };
}

beforeEach(() => {
  useAudioStore.setState({ toggleStar: vi.fn(), isStarred: vi.fn(() => false) });
});

describe('StarButton (audio)', () => {
  it('toggles the audio id it was given, without reaching the card', () => {
    const toggleStar = vi.fn();
    const onCardClick = vi.fn();
    useAudioStore.setState({ toggleStar });

    const { inner } = cardWithListener(onCardClick);
    const { container } = render(<StarButton id="a1" />, { container: inner });
    fireEvent.click(container.querySelector('button')!);

    expect(toggleStar).toHaveBeenCalledWith('a1');
    expect(onCardClick).not.toHaveBeenCalled();
  });

  it('fills the star only for a starred take', () => {
    const { container, unmount } = render(<StarButton id="a1" />);
    expect(container.querySelector('svg')?.getAttribute('fill')).toBe('none');
    unmount();

    useAudioStore.setState({ isStarred: vi.fn(() => true) });
    const starred = render(<StarButton id="a1" />);
    expect(starred.container.querySelector('svg')?.getAttribute('fill')).toBe('currentColor');
  });
});
