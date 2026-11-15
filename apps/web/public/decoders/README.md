# Bundled 3D decoders

These files are **not** authored here. They are the decompression runtimes
`@google/model-viewer` needs for Draco-compressed geometry and KTX2/Basis textures, copied
verbatim from the `three` release this app resolves model-viewer against
(`three/examples/jsm/libs/{draco,basis}`, three 0.163.0) so that the JS wrapper and the
`.wasm` binary are one build.

They ship in the repository rather than being fetched at build time because they are the
Studio's answer to a privacy rule: model-viewer's default decoder paths point at
`www.gstatic.com`, and the served document's CSP (`script-src 'self'`) refuses those
requests, which made every compressed model fail to load (E-7 in
`docs/refactor/04-issues.md`). Committing them keeps first paint — and every model load —
entirely same-origin with no build step to forget.

`apps/web/src/components/panels/model3d/model3dDecoders.ts` points both loaders here, and
`model3dDecoders.test.ts` asserts these filenames exist so a clean clone cannot lose them.

| Directory | Files | Fetched by |
| --- | --- | --- |
| `draco/` | `draco_decoder.js`, `draco_decoder.wasm`, `draco_wasm_wrapper.js` | `THREE.DRACOLoader` |
| `basis/` | `basis_transcoder.js`, `basis_transcoder.wasm` | `THREE.KTX2Loader` |

## Licences

- Draco — [Apache License 2.0](https://github.com/google/draco/blob/master/LICENSE)
- Basis Universal — [Apache License 2.0](https://github.com/BinomialLLC/basis_universal/blob/master/LICENSE)
