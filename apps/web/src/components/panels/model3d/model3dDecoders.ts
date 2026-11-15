import { CachingGLTFLoader } from '@google/model-viewer/lib/three-components/CachingGLTFLoader.js';

/**
 * Point model-viewer's compressed-geometry decoders at the Studio's own origin.
 *
 * `@google/model-viewer` 3.x hard-codes `https://www.gstatic.com/draco/versioned/decoders/1.5.6/`
 * and `https://www.gstatic.com/basis-universal/versioned/2021-04-15-ba1c3e4/` as its decoder
 * paths, so the first Draco- or KTX2-compressed glTF the 3D panel opens would also be the
 * first outbound request the Studio makes. The served document's CSP (`script-src 'self'`)
 * refuses that request, so a compressed model failed to load — failed closed rather than
 * leaked, but still broken (E-7 in `docs/refactor/04-issues.md`).
 *
 * The decoders now ship in `apps/web/public/decoders/`, copied from the `three` release this
 * model-viewer resolves against so the JS wrapper and the `.wasm` are one build, and this
 * function points both loaders at them. **No CSP relaxation is needed:** the loader fetches
 * the decoder from its own origin (`connect-src 'self'`), assembles a blob worker
 * (`worker-src 'self' blob:`), and compiles the wasm inside it (`'wasm-unsafe-eval'`) —
 * every directive the document already carries.
 *
 * `CachingGLTFLoader`'s static setters are the only public seam; the element exposes no
 * attribute for either path. The deep import is deliberate and safe: it is the module the
 * package's `module` entry itself imports, so the loader singletons the element uses are the
 * ones configured here rather than a second copy.
 */

/** Where `public/decoders/draco/` is served from. Trailing slash is required by the loader. */
const DRACO_DECODER_PATH = '/decoders/draco/';

/** Where `public/decoders/basis/` is served from. Trailing slash is required by the loader. */
const KTX2_TRANSCODER_PATH = '/decoders/basis/';

/** The two paths, exported so the shipped-file test can assert they name what exists. */
export const DECODER_PATHS = { draco: DRACO_DECODER_PATH, ktx2: KTX2_TRANSCODER_PATH } as const;

let configured = false;

/**
 * Configure the decoders once per page.
 *
 * Called from `Model3DViewer`'s render body rather than an effect: the element starts
 * fetching as soon as it has a `src`, so the paths have to be set before that attribute is
 * written. The flag makes the cost of calling it on every render a boolean check, and it is
 * set *after* both calls so a throw cannot leave the second loader pointed at Google.
 */
export function configureModelViewerDecoders(): void {
  if (configured) return;
  CachingGLTFLoader.setDRACODecoderLocation(DRACO_DECODER_PATH);
  CachingGLTFLoader.setKTX2TranscoderLocation(KTX2_TRANSCODER_PATH);
  configured = true;
}
