import { describe, expect, it } from 'vitest';
import {
  activeSizePreset,
  clampVideoSize,
  clipDuration,
  describeClip,
  formatClipDuration,
  formatVideoSize,
  MAX_VIDEO_SIZE,
  MIN_VIDEO_SIZE,
  randomSeed,
  SIZE_PRESETS,
  swapSize,
  variationSeed,
  VIDEO_SIZE_STEP,
} from './videoParamsHelpers';

describe('clampVideoSize', () => {
  it('snaps to the 16-px grid', () => {
    expect(clampVideoSize(1000)).toBe(1008);
    expect(clampVideoSize(513)).toBe(512);
  });

  it('clamps to the runtime window', () => {
    expect(clampVideoSize(1)).toBe(MIN_VIDEO_SIZE);
    expect(clampVideoSize(99_999)).toBe(MAX_VIDEO_SIZE);
  });

  it('falls back to the minimum for a non-finite value', () => {
    expect(clampVideoSize(Number.NaN)).toBe(MIN_VIDEO_SIZE);
  });
});

describe('SIZE_PRESETS', () => {
  it('only offers sizes the runtime accepts', () => {
    for (const preset of SIZE_PRESETS) {
      for (const value of [preset.width, preset.height]) {
        expect(value % VIDEO_SIZE_STEP).toBe(0);
        expect(value).toBeGreaterThanOrEqual(MIN_VIDEO_SIZE);
        expect(value).toBeLessThanOrEqual(MAX_VIDEO_SIZE);
      }
    }
  });

  it('leads with the panel default of 768×512', () => {
    expect(SIZE_PRESETS[0]).toMatchObject({ width: 768, height: 512 });
  });
});

describe('activeSizePreset', () => {
  it('matches the preset a frame size came from', () => {
    expect(activeSizePreset({ width: 1024, height: 576 })).toBe('1024x576');
  });

  it('reports a custom size as no preset', () => {
    expect(activeSizePreset({ width: 800, height: 800 })).toBeUndefined();
  });
});

describe('swapSize', () => {
  it('exchanges the axes', () => {
    expect(swapSize({ width: 1024, height: 576 })).toEqual({ width: 576, height: 1024 });
  });

  it('falls back to the panel default for a missing dimension', () => {
    expect(swapSize({})).toEqual({ width: 512, height: 768 });
  });
});

describe('seeds', () => {
  it('randomSeed stays inside the 32-bit range', () => {
    for (let i = 0; i < 25; i += 1) {
      const seed = randomSeed();
      expect(Number.isInteger(seed)).toBe(true);
      expect(seed).toBeGreaterThanOrEqual(0);
      expect(seed).toBeLessThan(2147483647);
    }
  });

  it('variationSeed steps the original seed forward', () => {
    expect(variationSeed(41)).toBe(42);
  });

  it('variationSeed rolls a random one when the clip recorded none', () => {
    expect(variationSeed(undefined)).toBeGreaterThanOrEqual(0);
  });
});

describe('clipDuration', () => {
  it('divides frames by fps', () => {
    expect(clipDuration(64, 20)).toBe(3.2);
  });

  it('is 0 rather than Infinity when fps is missing or zero', () => {
    expect(clipDuration(64, undefined)).toBe(0);
    expect(clipDuration(64, 0)).toBe(0);
    expect(clipDuration(undefined, 20)).toBe(0);
  });
});

describe('formatClipDuration', () => {
  it('reads as one decimal of seconds', () => {
    expect(formatClipDuration(3.2)).toBe('3.2s');
  });

  it('says so when there is no length', () => {
    expect(formatClipDuration(0)).toBe('—');
  });
});

describe('formatVideoSize', () => {
  it('reads as width × height', () => {
    expect(formatVideoSize({ width: 768, height: 512 })).toBe('768 × 512');
  });

  it('says so when the params carry no frame size', () => {
    expect(formatVideoSize({})).toBe('default size');
  });
});

describe('describeClip', () => {
  it('labels the length, the frame count and the rate', () => {
    expect(describeClip(16, 20)).toBe('0.8 s · 16 frames @ 20 fps');
  });
});
