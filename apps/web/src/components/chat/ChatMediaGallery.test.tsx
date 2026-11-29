import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { clearStudioOrigin, setStudioOrigin } from '@/lib/studioOrigin';
import { ChatMediaGallery } from './ChatMediaGallery';

/**
 * Media in a reply is resolved at **render**, not when it was stored.
 *
 * A generated file is saved as `/api/files/...`; the shell has to ask the Studio for it.
 * The gallery is one of the render sites, so it is where the rule is pinned: a Studio path
 * becomes absolute with `crossOrigin`, while an external image keeps its URL and no CORS
 * requirement.
 */
const ORIGIN = 'http://192.168.1.20:3001';

beforeEach(() => {
  installMemoryStorage();
  clearStudioOrigin();
});

describe('ChatMediaGallery', () => {
  it('resolves a Studio path against the configured origin', () => {
    setStudioOrigin(ORIGIN);

    const { container } = render(
      <ChatMediaGallery items={[{ kind: 'image', url: '/api/files/cat.png', alt: 'A cat' }]} />,
    );

    const image = screen.getByAltText('A cat') as HTMLImageElement;
    expect(image.getAttribute('src')).toBe(`${ORIGIN}/api/files/cat.png`);
    expect(image.crossOrigin).toBe('anonymous');

    const link = container.querySelector('a');
    expect(link?.getAttribute('href')).toBe(`${ORIGIN}/api/files/cat.png`);
  });

  it('leaves an external image external, and does not require CORS of it', () => {
    setStudioOrigin(ORIGIN);

    render(<ChatMediaGallery items={[{ kind: 'image', url: 'https://cdn.example/cat.png', alt: 'A cat' }]} />);

    const image = screen.getByAltText('A cat') as HTMLImageElement;
    expect(image.getAttribute('src')).toBe('https://cdn.example/cat.png');
    expect(image.crossOrigin).toBeNull();
  });

  it('resolves video and audio sources as well', () => {
    setStudioOrigin(ORIGIN);

    const { container } = render(
      <ChatMediaGallery
        items={[
          { kind: 'video', url: '/api/files/clip.mp4', alt: 'Clip' },
          { kind: 'audio', url: '/api/files/voice.mp3', alt: 'Voice' },
        ]}
      />,
    );

    const video = container.querySelector('video') as HTMLVideoElement;
    const audio = container.querySelector('audio') as HTMLAudioElement;

    expect(video.getAttribute('src')).toBe(`${ORIGIN}/api/files/clip.mp4`);
    expect(video.crossOrigin).toBe('anonymous');
    expect(audio.getAttribute('src')).toBe(`${ORIGIN}/api/files/voice.mp3`);
    expect(audio.crossOrigin).toBe('anonymous');
  });

  it('is unchanged on the web/PWA, where there is no configured origin', () => {
    render(<ChatMediaGallery items={[{ kind: 'image', url: '/api/files/cat.png', alt: 'A cat' }]} />);

    const image = screen.getByAltText('A cat') as HTMLImageElement;
    expect(image.getAttribute('src')).toBe('/api/files/cat.png');
    expect(image.crossOrigin).toBeNull();
  });
});
