import { useEffect, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { getStudioOrigin } from '@/lib/studioOrigin';
import { studioMediaUrl } from '@/lib/studioUrl';
import { useModel3DStore, type GeneratedModel3D } from '@/stores/model3dStore';
import {
  Model3DViewer,
  formatFor,
  isViewable3DFormat,
  type ModelViewerHandle,
  type ModelViewerMaterial,
} from '../../Model3DViewer';
import { formatLabel } from '../../model3dParamsHelpers';
import { useModel3DThumbnail } from '../../hooks/useModel3DThumbnail';
import { Model3DEmptyState } from './Model3DEmptyState';
import { Model3DGeneratingOverlay } from './Model3DGeneratingOverlay';
import { Model3DStats } from './Model3DStats';
import { DEFAULT_VIEWPORT_FLAGS, Model3DViewportToolbar, type ViewportFlags } from './Model3DViewportToolbar';

interface Model3DViewportProps {
  model: GeneratedModel3D | null;
  /** The empty state's starter buttons fill the prompt box. */
  onPickExample: (prompt: string) => void;
  /** The panel's one download path (`useModel3DActions`). */
  onExport: (model: GeneratedModel3D) => void;
}

/** model-viewer's default framing, so Reset has a definite target. */
const DEFAULT_CAMERA_ORBIT = '0deg 75deg auto';

/** The neutral material the Clay toggle paints on. */
const CLAY_COLOR = '#d9d4cc';
const CLAY_ROUGHNESS = 0.9;

/**
 * The panel's single 3D viewer.
 *
 * There is no lightbox: the generator *is* the full-size view, and a model is
 * opened by pointing this viewport at it (the strip and the history cards do
 * that). That keeps one WebGL context in the panel instead of one per tile.
 *
 * The toolbar flags are viewer state, so they live here next to the element they
 * drive rather than in a store — `docs/panel-refactor-pattern.md` rule 2.
 */
export function Model3DViewport({ model, onPickExample, onExport }: Model3DViewportProps) {
  const viewerRef = useRef<ModelViewerHandle>(null);
  const clayOriginals = useRef(new Map<ModelViewerMaterial, { color?: number[]; roughness?: number }>());
  const [flags, setFlags] = useState<ViewportFlags>(DEFAULT_VIEWPORT_FLAGS);
  const [ready, setReady] = useState(false);
  const isGenerating = useModel3DStore((s) => s.isGenerating);

  const viewable = model ? isViewable3DFormat(formatFor(model)) : false;
  useModel3DThumbnail(viewerRef, model);

  // A new model means a new scene: readiness and the Clay snapshots both reset.
  useEffect(() => {
    setReady(false);
    clayOriginals.current.clear();
  }, [model?.url]);

  useEffect(() => {
    const element = viewerRef.current;
    if (!element) return;
    const handleLoad = () => setReady(true);
    element.addEventListener('load', handleLoad);
    // A cached model may already be loaded before this effect runs.
    if (element.loaded) setReady(true);
    return () => element.removeEventListener('load', handleLoad);
  }, [model?.url]);

  /**
   * Clay, applied through the scene-graph API. `model-viewer` has no clay
   * renderer, but it does expose each material's PBR factors with getters and
   * setters, so the override is real *and* reversible: the originals are captured
   * on the way in and restored on the way out.
   */
  useEffect(() => {
    const element = viewerRef.current;
    if (!element || !ready) return;
    for (const material of element.model?.materials ?? []) {
      const pbr = material.pbrMetallicRoughness;
      if (!pbr?.setBaseColorFactor) continue;
      if (flags.clay) {
        if (!clayOriginals.current.has(material)) {
          clayOriginals.current.set(material, {
            ...(pbr.baseColorFactor ? { color: [...pbr.baseColorFactor] } : {}),
            ...(pbr.roughnessFactor === undefined ? {} : { roughness: pbr.roughnessFactor }),
          });
        }
        pbr.setBaseColorFactor(CLAY_COLOR);
        pbr.setRoughnessFactor?.(CLAY_ROUGHNESS);
      } else {
        const original = clayOriginals.current.get(material);
        if (!original) continue;
        if (original.color) pbr.setBaseColorFactor(original.color);
        if (original.roughness !== undefined) pbr.setRoughnessFactor?.(original.roughness);
        clayOriginals.current.delete(material);
      }
    }
  }, [flags.clay, ready, model?.url]);

  const toggle = (key: keyof ViewportFlags) => setFlags((current) => ({ ...current, [key]: !current[key] }));

  const resetCamera = () => {
    const element = viewerRef.current;
    if (!element) return;
    element.cameraOrbit = DEFAULT_CAMERA_ORBIT;
    element.jumpCameraToGoal?.();
  };

  const origin = getStudioOrigin();

  return (
    <div className="relative min-h-[320px] flex-1 overflow-hidden rounded-2xl border border-[var(--border-c)] bg-[var(--bg-2)]">
      {model && viewable && (
        <Model3DViewer
          ref={viewerRef}
          src={studioMediaUrl(origin, model.url)}
          alt={model.prompt || 'Generated 3D model'}
          autoRotate={flags.spin}
          shadowIntensity={flags.shadows ? 1.2 : 0}
          className="absolute inset-0 h-full w-full"
          style={{ cursor: 'grab' }}
        />
      )}

      {model && !viewable && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-[var(--text-2)]">
          <p className="text-[13.5px]">
            The viewer renders glTF/GLB only, and this model is {formatLabel(model.params.format)}.
          </p>
          <button
            type="button"
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white transition-colors hover:bg-[#8c6cff]"
            onClick={() => onExport(model)}
          >
            <Download size={14} />
            Download the file
          </button>
        </div>
      )}

      {model && viewable && (
        <>
          <Model3DViewportToolbar flags={flags} onToggle={toggle} onReset={resetCamera} />

          <div className="absolute right-2.5 top-2.5 z-[2] flex items-center gap-1.5">
            <span className="rounded-lg border border-[var(--border-c)] bg-[var(--bg-1)] px-2 py-1 text-xs font-semibold text-[var(--text-1)]">
              {formatLabel(model.params.format)}
            </span>
            <button
              type="button"
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
              onClick={() => onExport(model)}
            >
              <Download size={14} />
              Export
            </button>
          </div>

          <Model3DStats model={model} />
        </>
      )}

      {!model && !isGenerating && <Model3DEmptyState onPick={onPickExample} />}
      {isGenerating && <Model3DGeneratingOverlay />}
    </div>
  );
}
