import { existsSync } from 'fs';
import { join } from 'path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The decoder seam (E-7).
 *
 * `model-viewer` hard-codes Google's decoder CDN, and the served document's CSP refuses it —
 * so a Draco/KTX2-compressed glTF failed to load. `configureModelViewerDecoders` moves both
 * loaders onto the Studio's own origin. What is pinned here is that both paths are set, that
 * the second call cannot overwrite a first, and — the one a unit test can miss — that the
 * files the paths name are actually committed under `public/`, because a path that 404s fails
 * in a browser and nowhere else.
 */

const loader = vi.hoisted(() => ({
  setDRACODecoderLocation: vi.fn(),
  setKTX2TranscoderLocation: vi.fn(),
}));

vi.mock('@google/model-viewer/lib/three-components/CachingGLTFLoader.js', () => ({
  CachingGLTFLoader: loader,
}));

/** The files `DRACOLoader` fetches from its decoder path. */
const DRACO_FILES = ['draco_decoder.js', 'draco_decoder.wasm', 'draco_wasm_wrapper.js'];

/** The files `KTX2Loader` fetches from its transcoder path. */
const KTX2_FILES = ['basis_transcoder.js', 'basis_transcoder.wasm'];

/** `apps/web/public/decoders` — the directory Vite serves at `/decoders/`. Web suites run with
 * the workspace as their cwd, which is also how `vite build` finds `public/`. */
const PUBLIC_DECODERS = join(process.cwd(), 'public', 'decoders');

beforeEach(() => {
  vi.clearAllMocks();
  // The module keeps a "configured" flag, so each test starts from a fresh instance.
  vi.resetModules();
});

describe('configureModelViewerDecoders', () => {
  it('points both loaders at the Studio’s own origin', async () => {
    const { configureModelViewerDecoders, DECODER_PATHS } = await import('./model3dDecoders');

    configureModelViewerDecoders();

    expect(DECODER_PATHS).toEqual({ draco: '/decoders/draco/', ktx2: '/decoders/basis/' });
    expect(loader.setDRACODecoderLocation).toHaveBeenCalledWith(DECODER_PATHS.draco);
    expect(loader.setKTX2TranscoderLocation).toHaveBeenCalledWith(DECODER_PATHS.ktx2);
  });

  it('configures once, however many models are opened', async () => {
    const { configureModelViewerDecoders } = await import('./model3dDecoders');

    configureModelViewerDecoders();
    configureModelViewerDecoders();
    configureModelViewerDecoders();

    expect(loader.setDRACODecoderLocation).toHaveBeenCalledTimes(1);
    expect(loader.setKTX2TranscoderLocation).toHaveBeenCalledTimes(1);
  });

  it('retries rather than half-configuring when a loader setter throws', async () => {
    // The flag is set after both calls, so a throw leaves the KTX2 loader on the CDN path
    // and the next render tries again — instead of silently keeping Google for one format.
    loader.setDRACODecoderLocation.mockImplementationOnce(() => {
      throw new Error('decoder path rejected');
    });
    const { configureModelViewerDecoders } = await import('./model3dDecoders');

    expect(() => configureModelViewerDecoders()).toThrow('decoder path rejected');
    expect(loader.setKTX2TranscoderLocation).not.toHaveBeenCalled();

    configureModelViewerDecoders();

    expect(loader.setDRACODecoderLocation).toHaveBeenCalledTimes(2);
    expect(loader.setKTX2TranscoderLocation).toHaveBeenCalledTimes(1);
  });

  it('ships every file the two paths name', () => {
    for (const file of DRACO_FILES) {
      expect(existsSync(join(PUBLIC_DECODERS, 'draco', file)), `draco/${file}`).toBe(true);
    }
    for (const file of KTX2_FILES) {
      expect(existsSync(join(PUBLIC_DECODERS, 'basis', file)), `basis/${file}`).toBe(true);
    }
  });
});
