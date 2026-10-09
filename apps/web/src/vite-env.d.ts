/// <reference types="vite/client" />

/**
 * Client-visible environment.
 *
 * `VITE_LOFI_TRANSPORT_TOKEN` is the launcher's per-launch API token, inlined by
 * Vite (see `lib/transportToken.ts`). It is set by `scripts/dev.mjs` alongside the
 * server's `LOFIAISTUDIO_LAUNCH_TOKEN`, so the two always match.
 */
interface ImportMetaEnv {
  readonly VITE_LOFI_TRANSPORT_TOKEN?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
