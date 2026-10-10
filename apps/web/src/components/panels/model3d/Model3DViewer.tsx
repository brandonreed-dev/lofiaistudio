import '@google/model-viewer';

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
        exposure?: string | number;
        'camera-orbit'?: string;
        'disable-zoom'?: boolean | string;
      };
    }
  }
}

interface Model3DViewerProps {
  src: string;
  alt?: string;
  style?: React.CSSProperties;
  className?: string;
}

/**
 * Interactive embedded 3D viewer backed by @google/model-viewer.
 * Supports glTF/GLB sources; fall back to a preview/download card for formats
 * the viewer cannot render (obj/ply/splat).
 */
export function Model3DViewer({ src, alt, style, className }: Model3DViewerProps) {
  return (
    <model-viewer
      className={className}
      style={style}
      src={src}
      alt={alt ?? 'Generated 3D model'}
      auto-rotate
      camera-controls
      interaction-prompt="-1"
      shadow-intensity="1.2"
      exposure="1"
    />
  );
}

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
