import { useEffect, useState } from 'react';
import type { GeneratedModel3D } from '@/stores/model3dStore';
import { fetchModel3dGeometryStats, type GeometryStats } from '../model3dStats';

export interface Model3DGeometry {
  /** Vertices/triangles read from the file, or null when the format has no index. */
  stats: GeometryStats | null;
  /** The file's size in bytes, or null when the server did not report one. */
  bytes: number | null;
}

const EMPTY: Model3DGeometry = { stats: null, bytes: null };

/**
 * One read per model URL, shared by every component that shows its numbers. The
 * viewport's chips and (potentially) a details row ask for the same file, so the
 * cache keeps a second `fetch` off the wire — the same reasoning as
 * `useAudioWaveform`'s module-level decode cache.
 */
const cache = new Map<string, Model3DGeometry>();

/**
 * `Content-Length` from a `HEAD` on the media URL. `express.static` answers HEAD
 * and `/api/files/**` needs no token, so this is the file's real size rather than
 * an estimate; a server that does not report one yields null and the chip is
 * omitted.
 */
async function fetchContentLength(url: string): Promise<number | null> {
  try {
    const response = await fetch(url, { method: 'HEAD' });
    if (!response.ok) return null;
    const header = response.headers.get('content-length');
    const value = header === null ? Number.NaN : Number(header);
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

/**
 * The measured facts about a generated mesh: its geometry counts (parsed out of
 * the glTF JSON) and its file size (a HEAD request). Everything here is read from
 * the file, so a model whose format carries no readable index simply reports
 * nothing instead of a plausible number.
 */
export function useModel3DGeometry(model: GeneratedModel3D | null): Model3DGeometry {
  const [geometry, setGeometry] = useState<Model3DGeometry>(() => (model ? (cache.get(model.url) ?? EMPTY) : EMPTY));

  useEffect(() => {
    if (!model) {
      setGeometry(EMPTY);
      return;
    }
    const cached = cache.get(model.url);
    if (cached) {
      setGeometry(cached);
      return;
    }
    setGeometry(EMPTY);
    let cancelled = false;
    void (async () => {
      const [stats, bytes] = await Promise.all([
        fetchModel3dGeometryStats(model.url, model.params.format),
        fetchContentLength(model.url),
      ]);
      const value: Model3DGeometry = { stats, bytes };
      cache.set(model.url, value);
      if (!cancelled) setGeometry(value);
    })();
    return () => {
      cancelled = true;
    };
  }, [model]);

  return geometry;
}
