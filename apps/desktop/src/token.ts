import { randomBytes } from 'node:crypto';

/**
 * The per-launch transport token, minted by the desktop main process and handed
 * to both the server (`LOFIAISTUDIO_LAUNCH_TOKEN`) and the renderer (via the
 * preload). It is the same 32-byte base64url shape `scripts/dev.mjs` and
 * `services/transportSecurity.ts` use, so a desktop launch and a `npm run dev`
 * launch are indistinguishable to the server.
 */
export function mintToken(): string {
  return randomBytes(32).toString('base64url');
}
