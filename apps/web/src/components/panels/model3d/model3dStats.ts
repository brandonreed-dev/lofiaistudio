/**
 * Geometry statistics for a generated mesh, read from the file itself.
 *
 * The mock's viewport shows `verts` and `faces` chips. `@google/model-viewer`
 * exposes no geometry counts (its scene-graph API covers materials and variants,
 * not accessors), so the only honest source is the asset: a glTF/GLB carries its
 * accessors in the JSON chunk, and the position/index accessor counts are exactly
 * what the viewer draws.
 *
 * Anything this cannot read — an OBJ, a PLY, a splat, a truncated download —
 * returns `null`, and the panel omits the chips rather than showing a plausible
 * number. Pure and unit-tested (`docs/panel-refactor-pattern.md` rule 5).
 */

export interface GeometryStats {
  /** Vertices across every mesh primitive (as drawn, not deduplicated). */
  vertices: number;
  triangles: number;
}

/** `glTF` — the GLB container magic, little-endian. */
const GLB_MAGIC = 0x46546c67;
/** `JSON` — the first chunk type in every GLB. */
const GLB_JSON_CHUNK = 0x4e4f534a;
/** 12-byte header + 8-byte chunk header. */
const GLB_MIN_BYTES = 20;

interface GltfAccessor {
  count?: number;
}

interface GltfPrimitive {
  attributes?: Record<string, number>;
  indices?: number;
}

interface GltfMesh {
  primitives?: GltfPrimitive[];
}

/**
 * The JSON chunk of a GLB container, or `null` when the bytes are not a GLB with
 * a JSON chunk first (which is what the spec mandates).
 *
 * Trailing padding bytes are trimmed before parsing: the spec pads the chunk to a
 * 4-byte boundary with spaces, but exporters that pad with NULs are common enough
 * that rejecting them would be a bug report rather than a safeguard.
 */
export function parseGlbJson(buffer: ArrayBuffer): unknown | null {
  if (buffer.byteLength < GLB_MIN_BYTES) return null;
  const view = new DataView(buffer);
  if (view.getUint32(0, true) !== GLB_MAGIC) return null;
  if (view.getUint32(16, true) !== GLB_JSON_CHUNK) return null;
  const chunkLength = view.getUint32(12, true);
  const end = Math.min(GLB_MIN_BYTES + chunkLength, buffer.byteLength);
  if (end <= GLB_MIN_BYTES) return null;
  try {
    const text = new TextDecoder().decode(new Uint8Array(buffer, GLB_MIN_BYTES, end - GLB_MIN_BYTES));
    // Raw NUL padding is not valid JSON (and cannot appear inside a JSON string
    // unescaped), so dropping it before parsing is safe.
    return JSON.parse(text.split('\u0000').join('').trimEnd());
  } catch {
    return null;
  }
}

/**
 * Counts vertices and triangles in a parsed glTF document.
 *
 * Vertices come from each primitive's `POSITION` accessor and triangles from its
 * `indices` accessor (or from `POSITION / 3` for a non-indexed primitive), summed
 * over every mesh — the "as drawn" total, which is what a viewer reports.
 */
export function countGltfGeometry(gltf: unknown): GeometryStats | null {
  if (!gltf || typeof gltf !== 'object') return null;
  const { accessors = [], meshes = [] } = gltf as { accessors?: GltfAccessor[]; meshes?: GltfMesh[] };
  if (!Array.isArray(accessors) || !Array.isArray(meshes)) return null;

  let vertices = 0;
  let triangles = 0;
  for (const mesh of meshes) {
    for (const primitive of mesh?.primitives ?? []) {
      const positionIndex = primitive?.attributes?.POSITION;
      const positionCount = positionIndex === undefined ? 0 : (accessors[positionIndex]?.count ?? 0);
      if (!Number.isFinite(positionCount) || positionCount <= 0) continue;
      vertices += positionCount;
      const indexCount = primitive.indices === undefined ? 0 : (accessors[primitive.indices]?.count ?? 0);
      triangles +=
        Number.isFinite(indexCount) && indexCount > 0 ? Math.floor(indexCount / 3) : Math.floor(positionCount / 3);
    }
  }

  return vertices > 0 || triangles > 0 ? { vertices, triangles } : null;
}

/**
 * Geometry stats for a fetched mesh file, or `null` when the format has no
 * readable index (or the bytes are not a glTF document after all).
 */
export function model3dGeometryStats(buffer: ArrayBuffer, format: string | undefined): GeometryStats | null {
  const normalized = (format ?? 'glb').toLowerCase();
  if (normalized === 'glb') return countGltfGeometry(parseGlbJson(buffer));
  if (normalized === 'gltf') {
    try {
      return countGltfGeometry(JSON.parse(new TextDecoder().decode(buffer)));
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Fetches the mesh and reads its geometry stats. Failures are swallowed on
 * purpose: the chips are a nicety, and a file the browser cannot re-read must not
 * surface an error over a model that rendered fine.
 */
export async function fetchModel3dGeometryStats(
  url: string,
  format: string | undefined,
): Promise<GeometryStats | null> {
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    return model3dGeometryStats(await response.arrayBuffer(), format);
  } catch {
    return null;
  }
}

/** `1,024` — the thousands separator the mock's chips use. */
export function formatCount(value: number): string {
  return value.toLocaleString();
}
