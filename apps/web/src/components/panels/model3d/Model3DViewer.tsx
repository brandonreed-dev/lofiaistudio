import '@google/model-viewer';
import { forwardRef } from 'react';
import { configureModelViewerDecoders } from './model3dDecoders';

// model-viewer registers a global <model-viewer> custom element. Provide JSX
// typing since it isn't part of the default React HTML intrinsic set.
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace -- JSX intrinsic elements can only be augmented through the JSX namespace.
  namespace JSX {
    interface IntrinsicElements {
      'model-viewer': React.DetailedHTMLProps<React.HTMLAttributes<HTMLElement>, HTMLElement> & {
        src?: string;
        alt?: string;
        'auto-rotate'?: boolean | string;
        'camera-controls'?: boolean | string;
        'interaction-prompt'?: string;
        'shadow-intensity'?: string | number;
      };
    }
  }
}

/** The subset of the scene-graph PBR facade the Clay toggle reads and writes. */
export interface ModelViewerPbrMaterial {
  baseColorFactor?: number[];
  roughnessFactor?: number;
  setBaseColorFactor?: (value: string | number[]) => void;
  setRoughnessFactor?: (value: number) => void;
}

export interface ModelViewerMaterial {
  pbrMetallicRoughness?: ModelViewerPbrMaterial;
}

/**
 * The imperative surface of `<model-viewer>` this panel uses.
 *
 * Declared structurally rather than imported from the package so the component
 * and its hooks stay testable (jsdom has no WebGL) and so a version bump cannot
 * silently change what the panel depends on. Every member is optional: the
 * element only provides them once its module has loaded.
 */
export interface ModelViewerHandle extends HTMLElement {
  /** model-viewer's own readiness flag — the only safe gate before a snapshot. */
  loaded?: boolean;
  model?: { materials?: ModelViewerMaterial[] } | null;
  /** Snapshot of the current frame (see the thumbnail hook). */
  toDataURL?: (type?: string, encoderOptions?: number) => string;
  /** Re-frames the camera on its default orbit — the toolbar's Reset. */
  jumpCameraToGoal?: () => void;
  cameraOrbit?: string;
}

interface Model3DViewerProps {
  src: string;
  alt?: string;
  style?: React.CSSProperties;
  className?: string;
  /** `↻ Spin`. Off omits the attribute entirely — see the note below. */
  autoRotate?: boolean;
  interactionPrompt?: string;
  shadowIntensity?: string | number;
}

/**
 * Interactive embedded 3D viewer backed by @google/model-viewer.
 * Supports glTF/GLB sources; fall back to a preview/download card for formats
 * the viewer cannot render (obj/ply/splat).
 *
 * **Boolean attributes are spread conditionally, never passed as `false`.** Lit's
 * boolean converter (which model-viewer uses) reads an attribute by *presence*,
 * so `auto-rotate="false"` would mean `true` — turning Spin off has to remove the
 * attribute rather than write a falsy value to it.
 */
export const Model3DViewer = forwardRef<ModelViewerHandle, Model3DViewerProps>(function Model3DViewer(
  { src, alt, style, className, autoRotate = true, interactionPrompt = '-1', shadowIntensity = 1.2 },
  ref,
) {
  // Before the element is given a `src`: model-viewer starts fetching as soon as it has one,
  // and a Draco/KTX2-compressed model would otherwise reach for Google's decoder CDN, which
  // the document's CSP refuses (E-7). Idempotent — see `model3dDecoders.ts`.
  configureModelViewerDecoders();

  return (
    <model-viewer
      ref={ref}
      className={className}
      style={style}
      src={src}
      alt={alt ?? 'Generated 3D model'}
      {...(autoRotate ? { 'auto-rotate': true } : {})}
      camera-controls
      interaction-prompt={interactionPrompt}
      shadow-intensity={shadowIntensity}
    />
  );
});

/**
 * True when a generated model URL can be previewed with model-viewer.
 * @google/model-viewer 3.x renders glTF (glb/gltf) only.
 */
export function isViewable3DFormat(format?: string): boolean {
  return format === 'glb' || format === 'gltf';
}

/** Output format of a generated model, defaulting to glb. */
export function formatFor(model: { params?: { format?: string } }): string {
  return model.params?.format ?? 'glb';
}

/** True when the model's format can be previewed with model-viewer. */
export function isViewable(model: { params?: { format?: string } }): boolean {
  return isViewable3DFormat(formatFor(model));
}
