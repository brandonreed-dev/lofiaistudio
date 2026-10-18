import { describe, expect, it } from 'vitest';
import { peaksFromSamples } from './useAudioWaveform';

describe('peaksFromSamples', () => {
  it('returns one peak per bucket, taken from the loudest sample in it', () => {
    // 8 samples into 4 buckets of 2: the loudest of each pair wins. Float32
    // storage means the values are compared with a tolerance.
    const peaks = peaksFromSamples(new Float32Array([0.1, 0.9, 0.2, 0.3, -0.8, 0.1, 0.05, 0.4]), 4);
    expect(peaks).toHaveLength(4);
    expect(peaks[0]).toBeCloseTo(0.9);
    expect(peaks[1]).toBeCloseTo(0.3);
    expect(peaks[2]).toBeCloseTo(0.8);
    expect(peaks[3]).toBeCloseTo(0.4);
  });

  it('reads silence as flat and a negative peak by magnitude', () => {
    expect(peaksFromSamples(new Float32Array(4), 2)).toEqual([0, 0]);
    expect(peaksFromSamples(new Float32Array([-1, 0]), 1)).toEqual([1]);
  });

  it('always returns the requested number of buckets, even for a tiny clip', () => {
    // A stride of at least one, so a clip shorter than the bucket count still
    // fills every bar rather than collapsing the waveform.
    const peaks = peaksFromSamples(new Float32Array([0.5]), 3);
    expect(peaks).toHaveLength(3);
    expect(peaks[0]).toBe(0.5);
  });
});
