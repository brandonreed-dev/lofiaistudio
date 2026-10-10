import { existsSync } from 'fs';
import { dirname, join } from 'path';
import { homedir } from 'os';

/**
 * Locates the local Unsloth Desktop (Unsloth Studio) data root.
 *
 * The Studio talks to Unsloth over HTTP for generation, but the Storage panel
 * needs the filesystem directly: Unsloth persists generated media under
 * `<studio root>/images`, `<studio root>/videos` and `<studio root>/audio`
 * (PNG/MP4/WAV, plus JSON sidecars). The studio root defaults to
 * `~/.unsloth/studio`; portable/custom installs can be pointed elsewhere with
 * `UNSLOTH_STUDIO_ROOT` (or the legacy-compatible `UNSLOTH_ROOT`).
 */

/** Common Unsloth studio-root directories, most-likely first. */
const UNSLOTH_ROOT_CANDIDATES = [join(homedir(), '.unsloth', 'studio')] as const;

/** An env override wins (portable/custom installs keep the app elsewhere). */
function rootFromEnv(): string | null {
  const override = process.env.UNSLOTH_STUDIO_ROOT ?? process.env.UNSLOTH_ROOT;
  return override && existsSync(override) ? override : null;
}

/** True when the directory looks like an Unsloth studio root. */
function looksLikeStudioRoot(path: string): boolean {
  return ['images', 'videos', 'audio'].some((folder) => existsSync(join(path, folder)));
}

/**
 * The Unsloth studio root (the directory that contains `images/`, `videos/`,
 * `audio/`, its databases, …), or the first candidate when none exists yet.
 */
export function resolveUnslothStudioRoot(): string {
  const override = rootFromEnv();
  if (override) return override;
  const found = UNSLOTH_ROOT_CANDIDATES.find(looksLikeStudioRoot);
  return found ?? UNSLOTH_ROOT_CANDIDATES[0];
}

/** Re-exported so callers can build sibling paths (mirrors `comfyuiPaths`). */
export { dirname };
