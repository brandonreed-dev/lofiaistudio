import { useEffect, type RefObject } from 'react';
import { useModel3DStore, type GeneratedModel3D } from '@/stores/model3dStore';
import type { ModelViewerHandle } from '../Model3DViewer';

/**
 * Captures a snapshot of the model currently in the viewport and keeps it in the
 * store, so the strip and the history cards can show what a model actually looks
 * like instead of a synthetic placeholder.
 *
 * `@google/model-viewer`'s `toDataURL()` is the only snapshot API available, and
 * it only returns a real frame once the model is loaded — hence the `loaded`
 * check and the `load` listener. Both the method and the WebGL context are absent
 * under jsdom, so every path here is guarded and a failure is silent: a missing
 * thumbnail falls back to a neutral tile, which is not worth an error.
 */
export function useModel3DThumbnail(
  elementRef: RefObject<ModelViewerHandle | null>,
  model: GeneratedModel3D | null,
): void {
  const setThumbnail = useModel3DStore((s) => s.setThumbnail);
  const hasThumbnail = useModel3DStore((s) => (model ? Boolean(s.thumbnails[model.id]) : false));

  useEffect(() => {
    const element = elementRef.current;
    if (!element || !model || hasThumbnail) return;

    const capture = () => {
      if (!element.loaded || typeof element.toDataURL !== 'function') return;
      try {
        const dataUrl = element.toDataURL('image/jpeg', 0.7);
        if (dataUrl) setThumbnail(model.id, dataUrl);
      } catch {
        // A snapshot the browser refuses (tainted canvas, no WebGL) is not fatal.
      }
    };

    // A model already in the cache fires no second `load`, so capture immediately
    // when the viewer says it is ready.
    if (element.loaded) {
      capture();
      return;
    }
    element.addEventListener('load', capture);
    return () => element.removeEventListener('load', capture);
  }, [elementRef, model, hasThumbnail, setThumbnail]);
}
