import { describe, expect, it } from 'vitest';
import { http, HttpResponse, installMsw, server } from '@/test/msw';
import {
  countGltfGeometry,
  fetchModel3dGeometryStats,
  formatCount,
  model3dGeometryStats,
  parseGlbJson,
} from './model3dStats';

/** Builds a GLB container around a glTF JSON document, as the spec lays it out. */
function glb(json: unknown, options: { chunkType?: number; chunkLength?: number; padByte?: number } = {}): ArrayBuffer {
  const jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const padded = jsonBytes.length + ((4 - (jsonBytes.length % 4)) % 4);
  const buffer = new ArrayBuffer(20 + padded);
  const view = new DataView(buffer);
  view.setUint32(0, 0x46546c67, true); // 'glTF'
  view.setUint32(4, 2, true);
  view.setUint32(8, buffer.byteLength, true);
  view.setUint32(12, options.chunkLength ?? padded, true);
  view.setUint32(16, options.chunkType ?? 0x4e4f534a, true); // 'JSON'
  const chunk = new Uint8Array(buffer, 20, padded);
  // The spec pads the chunk with spaces (0x20); `padByte` reproduces the NUL
  // padding some exporters write instead.
  chunk.fill(options.padByte ?? 0x20);
  chunk.set(jsonBytes);
  return buffer;
}

function textBuffer(text: string): ArrayBuffer {
  return new TextEncoder().encode(text).buffer as ArrayBuffer;
}

const INDEXED = {
  accessors: [{ count: 24 }, { count: 36 }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
};

describe('parseGlbJson', () => {
  it('reads the JSON chunk of a GLB', () => {
    expect(parseGlbJson(glb(INDEXED))).toMatchObject({ meshes: [{ primitives: [{ indices: 1 }] }] });
  });

  it('rejects bytes that are not a GLB', () => {
    expect(parseGlbJson(textBuffer('not a glb at all, just text'))).toBeNull();
    expect(parseGlbJson(new ArrayBuffer(4))).toBeNull();
  });

  it('rejects a container whose first chunk is not JSON', () => {
    expect(parseGlbJson(glb(INDEXED, { chunkType: 0x004e4942 }))).toBeNull();
  });

  it('rejects a truncated chunk and malformed JSON instead of throwing', () => {
    const truncated = glb(INDEXED, { chunkLength: 4 });
    expect(parseGlbJson(truncated)).toBeNull();

    const buffer = new ArrayBuffer(24);
    const view = new DataView(buffer);
    view.setUint32(0, 0x46546c67, true);
    view.setUint32(12, 4, true);
    view.setUint32(16, 0x4e4f534a, true);
    new Uint8Array(buffer, 20, 4).set([0x7b, 0x7b, 0x7b, 0x7b]); // '{{{{'
    expect(parseGlbJson(buffer)).toBeNull();
  });

  it('tolerates a chunk padded with NULs instead of spaces', () => {
    expect(parseGlbJson(glb(INDEXED, { padByte: 0 }))).toEqual(INDEXED);
  });
});

describe('countGltfGeometry', () => {
  it('counts vertices and index-derived triangles', () => {
    expect(countGltfGeometry(INDEXED)).toEqual({ vertices: 24, triangles: 12 });
  });

  it('derives triangles from POSITION when a primitive is not indexed', () => {
    const gltf = { accessors: [{ count: 30 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }] };
    expect(countGltfGeometry(gltf)).toEqual({ vertices: 30, triangles: 10 });
  });

  it('sums every mesh and primitive', () => {
    const gltf = {
      accessors: [{ count: 12 }, { count: 36 }, { count: 9 }, { count: 3 }],
      meshes: [
        { primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] },
        {
          primitives: [{ attributes: { POSITION: 2 }, indices: 3 }, { attributes: { POSITION: 0 } }],
        },
      ],
    };
    // 12 + 9 + 12 vertices, 12 + 1 + 4 triangles.
    expect(countGltfGeometry(gltf)).toEqual({ vertices: 33, triangles: 17 });
  });

  it('returns null for a document with nothing to count', () => {
    expect(countGltfGeometry({})).toBeNull();
    expect(countGltfGeometry({ meshes: [{ primitives: [{ attributes: {} }] }] })).toBeNull();
    expect(countGltfGeometry(null)).toBeNull();
    expect(countGltfGeometry('a string')).toBeNull();
  });
});

describe('model3dGeometryStats', () => {
  it('reads a GLB and a .gltf JSON document', () => {
    expect(model3dGeometryStats(glb(INDEXED), 'glb')).toEqual({ vertices: 24, triangles: 12 });
    expect(model3dGeometryStats(textBuffer(JSON.stringify(INDEXED)), 'gltf')).toEqual({
      vertices: 24,
      triangles: 12,
    });
  });

  it('reports nothing for a format with no readable index', () => {
    // The chips are omitted rather than guessed for these.
    for (const format of ['obj', 'ply', 'stl', 'splat', undefined]) {
      expect(model3dGeometryStats(textBuffer(JSON.stringify(INDEXED)), format)).toBeNull();
    }
  });

  it('is case-insensitive about the format', () => {
    expect(model3dGeometryStats(glb(INDEXED), 'GLB')).toEqual({ vertices: 24, triangles: 12 });
  });

  it('returns null when a .gltf body is not JSON', () => {
    expect(model3dGeometryStats(textBuffer('<not json>'), 'gltf')).toBeNull();
  });
});

describe('fetchModel3dGeometryStats', () => {
  // MSW, not a stubbed `globalThis.fetch`: the wire contract is the thing being pinned
  // (`docs/context/testing.md`). The mesh URL is a static file, so the handler answers
  // bytes rather than the `/api` envelope.
  installMsw(http.get('/api/files/x/mesh.glb', () => new HttpResponse(glb(INDEXED), { status: 200 })));

  it('reads stats from a fetched mesh', async () => {
    expect(await fetchModel3dGeometryStats('/api/files/x/mesh.glb', 'glb')).toEqual({
      vertices: 24,
      triangles: 12,
    });
  });

  it('swallows a failed read so the chips simply do not appear', async () => {
    server.use(http.get('/api/files/x/mesh.glb', () => new HttpResponse('nope', { status: 404 })));

    expect(await fetchModel3dGeometryStats('/api/files/x/mesh.glb', 'glb')).toBeNull();
  });

  it('swallows a transport failure too', async () => {
    server.use(http.get('/api/files/x/mesh.glb', () => HttpResponse.error()));

    expect(await fetchModel3dGeometryStats('/api/files/x/mesh.glb', 'glb')).toBeNull();
  });
});

describe('formatCount', () => {
  it('adds the thousands separator the chips use', () => {
    expect(formatCount(1024)).toBe('1,024');
    expect(formatCount(12)).toBe('12');
  });
});
