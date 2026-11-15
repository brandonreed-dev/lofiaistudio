# Credits & third-party notices

LoFi AI Studio is MIT-licensed (see [`LICENSE`](../LICENSE)). It is built on the work of many
others; this page names the direct dependencies so attribution does not depend on reading four
`package.json` files.

**The authoritative licence text for every package is the one shipped inside that package**
(`node_modules/<name>/LICENSE`, or the `license` field in its manifest). Nothing here restates a
licence in place of the original.

## Bundled with the web app

| Package | Used for |
| --- | --- |
| `react`, `react-dom` | the UI |
| `react-router-dom` | the URL-as-source-of-truth router |
| `@tanstack/react-query` | server state / cache |
| `zustand` | client state |
| `@radix-ui/react-{dialog,dropdown-menu,select,slider,switch,tabs,tooltip}` | the accessible primitives every control is built on |
| `tailwindcss`, `clsx`, `tailwind-merge`, `class-variance-authority` | styling |
| `lucide-react` | icons |
| `@xyflow/react` | the workflow and project graph editors |
| `@codemirror/*`, `@lezer/highlight`, `shiki` | the Code panel's editor and syntax highlighting |
| `@google/model-viewer` | the 3D viewport |
| Draco, Basis Universal (`apps/web/public/decoders/`) | decompression for Draco-compressed geometry and KTX2 textures — vendored from `three`, Apache-2.0, because model-viewer's default decoder paths point at Google's CDN and the app's CSP refuses them |

## Bundled with the server

| Package | Used for |
| --- | --- |
| `express`, `cors`, `helmet`, `express-rate-limit`, `multer` | HTTP surface |
| `ws` | streaming chat over `/ws` |
| `drizzle-orm` + `node:sqlite` | the store |
| `zod` | boundary validation |
| `pino`, `pino-http` | structured logging |
| `env-paths` | per-platform data directories |
| `cron-parser` | the one cron implementation |
| `imapflow`, `mailparser`, `nodemailer` | Inbox: IMAP IDLE, parsing, sending |
| `node-llama-cpp` | the built-in text engine |
| `@huggingface/transformers` | the built-in audio engine and embeddings |
| `@napi-rs/keyring` | OS keychain for the encryption key |

## Development & CI

`vitest` (+ `@vitest/coverage-v8`), `@testing-library/react`, `@testing-library/jest-dom`,
`msw`, `jsdom`, `axe-core`, `eslint` + `typescript-eslint` + `eslint-plugin-jsx-a11y` +
`eslint-plugin-react-hooks`, `prettier`, `husky`, `lint-staged`, `supertest`, `tsx`,
`typescript`, `vite`, `@vitejs/plugin-react`, `playwright-core`, `concurrently`.

## Services the app talks to (not bundled)

Ollama, ComfyUI, Unsloth Desktop, Qwen3 ASR/TTS and any OpenAI-compatible server are separate
programs with their own licences. Cloud providers (OpenAI, Anthropic, DeepSeek, OpenRouter) are
opt-in and are never contacted unless you configure a key and choose cloud execution.

## Design

The panel layouts were built from the mocks in [`docs/redesign/`](../docs/redesign/), which are
original to this project.

## Adding a dependency

Add it to the matching table above in the same change. A dependency whose licence is not
permissive enough to redistribute needs a decision before it lands, not after.

