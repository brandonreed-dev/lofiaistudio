import { useEffect, useState } from 'react';

/**
 * Peak amplitudes for a finished clip, so a waveform can be drawn from the real
 * signal rather than from decorative bars.
 *
 * Decoding is not cheap and the same clip is on screen in more than one place at
 * once (a generator result card and its history row), so results are memoised at
 * module level: one decode per source per session.
 *
 * Anything undecodable — jsdom has no `AudioContext`, a blob URL that was
 * revoked, a container the browser cannot read — yields `null`, and the waveform
 * falls back to a flat row. It never invents a shape.
 */

/** Bars drawn per waveform. */
const PEAK_BUCKETS = 72;

const cache = new Map<string, number[]>();

/**
 * One peak per bucket: the loudest sample in the bucket's window.
 *
 * A stride is used rather than a per-sample loop so a long recording costs a
 * fixed number of reads instead of one pass per bar.
 */
export function peaksFromSamples(samples: Float32Array, buckets = PEAK_BUCKETS): number[] {
  const stride = Math.max(1, Math.floor(samples.length / buckets));
  const peaks: number[] = [];
  for (let bucket = 0; bucket < buckets; bucket += 1) {
    const start = bucket * stride;
    let peak = 0;
    for (let index = start; index < start + stride && index < samples.length; index += 1) {
      const value = Math.abs(samples[index] ?? 0);
      if (value > peak) peak = value;
    }
    peaks.push(peak);
  }
  return peaks;
}

/** Peak amplitudes for `source`, or `null` while unknown / undecodable. */
export function useAudioWaveform(source: string | null | undefined): number[] | null {
  const [peaks, setPeaks] = useState<number[] | null>(() => (source ? (cache.get(source) ?? null) : null));

  useEffect(() => {
    if (!source) {
      setPeaks(null);
      return;
    }
    const cached = cache.get(source);
    if (cached) {
      setPeaks(cached);
      return;
    }
    // No Web Audio (jsdom, or a browser with it disabled) — the flat fallback.
    if (typeof AudioContext === 'undefined') return;

    let context: AudioContext;
    try {
      context = new AudioContext();
    } catch {
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch(source);
        const bytes = await response.arrayBuffer();
        const decoded = await context.decodeAudioData(bytes);
        const computed = peaksFromSamples(decoded.getChannelData(0));
        cache.set(source, computed);
        if (!cancelled) setPeaks(computed);
      } catch {
        // Undecodable: keep the flat fallback rather than showing a guess.
      } finally {
        void context.close().catch(() => undefined);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [source]);

  return peaks;
}
