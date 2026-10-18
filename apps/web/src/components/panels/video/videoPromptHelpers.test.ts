import { describe, expect, it } from 'vitest';
import { applyMotion, EXAMPLE_PROMPTS, MOTION_PRESETS, videoFilename } from './videoPromptHelpers';

describe('EXAMPLE_PROMPTS', () => {
  it('offers four starter ideas with a prompt for each', () => {
    expect(EXAMPLE_PROMPTS).toHaveLength(4);
    for (const example of EXAMPLE_PROMPTS) {
      expect(example.title.length).toBeGreaterThan(0);
      expect(example.prompt).toContain(example.title);
    }
  });
});

describe('applyMotion', () => {
  it('appends the motion in lower case', () => {
    expect(applyMotion('A paper boat', 'Orbit')).toBe('A paper boat, orbit');
  });

  it('does not repeat a motion that is already there', () => {
    expect(applyMotion('A paper boat, orbit', 'Orbit')).toBe('A paper boat, orbit');
  });

  it('starts the prompt when it is empty', () => {
    expect(applyMotion('', 'Zoom in')).toBe('zoom in');
  });

  it('trims a trailing comma before appending', () => {
    expect(applyMotion('A paper boat, ', 'Pan left')).toBe('A paper boat, pan left');
  });

  it('covers every chip in MOTION_PRESETS', () => {
    for (const motion of MOTION_PRESETS) {
      expect(applyMotion('scene', motion)).toBe(`scene, ${motion.toLowerCase()}`);
    }
  });
});

describe('videoFilename', () => {
  it('slugifies the prompt and appends the id and extension', () => {
    expect(videoFilename({ id: 'abcdef1234567890', prompt: 'A Paper Boat! At Dusk' })).toBe(
      'a-paper-boat-at-dusk-abcdef12.mp4',
    );
  });

  it('falls back to a generic name when the prompt has no usable characters', () => {
    expect(videoFilename({ id: 'abcdef1234567890', prompt: '***' })).toBe('video-abcdef12.mp4');
  });
});
