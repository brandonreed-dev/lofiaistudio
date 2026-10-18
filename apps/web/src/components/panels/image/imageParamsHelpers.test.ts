import { describe, expect, it } from 'vitest';
import {
  ASPECT_RATIOS,
  clampSize,
  dimensionsForAspect,
  formatSize,
  IMAGE_SIZE_STEP,
  MAX_IMAGE_SIZE,
  MIN_IMAGE_SIZE,
  randomSeed,
  swapSize,
  variationSeed,
} from './imageParamsHelpers';

describe('clampSize', () => {
  it('snaps to the 16-px grid', () => {
    expect(clampSize(1000)).toBe(1008);
    expect(clampSize(513)).toBe(512);
  });

  it('clamps to the runtime window', () => {
    expect(clampSize(1)).toBe(MIN_IMAGE_SIZE);
    expect(clampSize(99_999)).toBe(MAX_IMAGE_SIZE);
  });

  it('falls back to the minimum for a non-finite value', () => {
    expect(clampSize(Number.NaN)).toBe(MIN_IMAGE_SIZE);
  });
});

describe('dimensionsForAspect', () => {
  const byId = (id: string) => ASPECT_RATIOS.find((ratio) => ratio.id === id)!;

  it('keeps the panel default for 1:1', () => {
    expect(dimensionsForAspect(byId('1:1'))).toEqual({ width: 512, height: 512 });
  });

  it('gives the long edge to the wide side', () => {
    expect(dimensionsForAspect(byId('16:9'))).toEqual({ width: 768, height: 432 });
    expect(dimensionsForAspect(byId('3:2'))).toEqual({ width: 768, height: 512 });
  });

  it('gives the long edge to the tall side', () => {
    expect(dimensionsForAspect(byId('9:16'))).toEqual({ width: 432, height: 768 });
    expect(dimensionsForAspect(byId('2:3'))).toEqual({ width: 512, height: 768 });
  });

  it('only ever produces sizes the runtime accepts', () => {
    for (const ratio of ASPECT_RATIOS) {
      const { width, height } = dimensionsForAspect(ratio);
      for (const value of [width, height]) {
        expect(value % IMAGE_SIZE_STEP).toBe(0);
        expect(value).toBeGreaterThanOrEqual(MIN_IMAGE_SIZE);
        expect(value).toBeLessThanOrEqual(MAX_IMAGE_SIZE);
      }
    }
  });
});

describe('swapSize', () => {
  it('exchanges the axes', () => {
    expect(swapSize({ width: 768, height: 432 })).toEqual({ width: 432, height: 768 });
  });

  it('falls back to 512 for a missing dimension', () => {
    expect(swapSize({})).toEqual({ width: 512, height: 512 });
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

  it('variationSeed rolls a random one when the image recorded none', () => {
    expect(variationSeed(undefined)).toBeGreaterThanOrEqual(0);
  });
});

describe('formatSize', () => {
  it('reads as width × height', () => {
    expect(formatSize({ width: 512, height: 768 })).toBe('512 × 768');
  });

  it('says so when the params carry no size', () => {
    expect(formatSize({})).toBe('default size');
  });
});
