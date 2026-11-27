import { describe, expect, it } from 'vitest';
import { extractChatMedia } from './chatMedia';

describe('extractChatMedia', () => {
  it('extracts markdown images and media links with their labels', () => {
    const items = extractChatMedia(
      [
        'Here is the render:',
        '![A cat](/api/files/lofiaistudio/cat.png)',
        '[Clip](/api/files/lofiaistudio/clip.mp4)',
        '[Voice](/api/files/lofiaistudio/voice.mp3)',
        '[Model](/api/files/lofiaistudio/chair.glb)',
      ].join('\n'),
    );

    expect(items).toEqual([
      { kind: 'image', url: '/api/files/lofiaistudio/cat.png', alt: 'A cat' },
      { kind: 'video', url: '/api/files/lofiaistudio/clip.mp4', alt: 'Clip' },
      { kind: 'audio', url: '/api/files/lofiaistudio/voice.mp3', alt: 'Voice' },
      { kind: 'model3d', url: '/api/files/lofiaistudio/chair.glb', alt: 'Model' },
    ]);
  });

  it('ignores bare filenames and unsafe schemes, and dedupes URLs', () => {
    const items = extractChatMedia(
      [
        'The file is called render.png but it is not a link.',
        '![bad](javascript:alert(1))',
        '![good](https://example.test/a.png)',
        '![again](https://example.test/a.png)',
      ].join('\n'),
    );

    expect(items).toEqual([{ kind: 'image', url: 'https://example.test/a.png', alt: 'good' }]);
  });
});
